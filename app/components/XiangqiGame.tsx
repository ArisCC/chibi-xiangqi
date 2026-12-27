"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AI_DIFFICULTY_LABELS, AI_WORKER_PROFILES, chooseAction } from "../domain/xiangqiAi.js";
import {
  applyAction,
  deserializePosition,
  getGameStatus,
  getLegalActions,
  newGame,
} from "../domain/xiangqiEngine.js";
import { getTerminalPresentation } from "../domain/xiangqiTerminalPresentation.js";
import {
  createModeResetState,
  getModePolicy,
  terminalContextForMode,
} from "../domain/xiangqiModeController.js";
import { OnlineRoomClient, OnlineRoomRequestError } from "../onlineRoom/client";
import {
  buildRoomInviteUrl,
  createRoomSessionStore,
  roomCodeFromUrl,
} from "../onlineRoom/browserSession.js";
import { planOnlineSnapshotTransition } from "../onlineRoom/snapshotController.js";
import { XiangqiGameShell } from "./XiangqiGameShell";
import type { BoardAction, BoardAnimation, BoardPiece } from "./XiangqiBoardRenderer";
import { formatXiangqiStatus } from "./xiangqiStatusText.js";
import { getCheckPresentation } from "../domain/xiangqiCheckPresentation.js";
import { XiangqiOpeningRoll } from "./XiangqiOpeningRoll";
import type { AiWorkerRequest, AiWorkerResponse } from "../workers/xiangqiAiWorker";
import {
  DEFAULT_XIANGQI_AUDIO_PREFERENCES,
  cueForBoardInteraction,
  createCommittedAudioTracker,
  createProgrammaticAudioEngine,
  getUnseenOnlineAudioCommits,
  loadXiangqiAudioPreferences,
  normalizeXiangqiAudioVolume,
  saveXiangqiAudioPreferences,
} from "../domain/xiangqiAudio.js";

type Mode = "computer" | "hotseat" | "online";
type AiDifficulty = "beginner" | "easy" | "normal" | "hard" | "expert";
type Position = ReturnType<typeof newGame>;
type EngineAction = ReturnType<typeof getLegalActions>[number];
type AnimationCommand = { type: string; actorId: string; from: { x: number; y: number }; to: { x: number; y: number }; capture: { targetId: string; targetType: string } | null };
type XiangqiGameProps = { initialPosition?: Position; initialMode?: Mode; initialSelectedPieceId?: string | null; animationDurationMs?: number };
type RoomSnapshot = {
  code: string;
  version: number;
  status: "waiting" | "rolling" | "active" | "finished";
  currentTurn: "red" | "black";
  state: string;
  you: { side: "red" | "black" | null } | null;
  openingRoll: { round: number; yourRoll: number | null; opponentRoll: number | null; tied: boolean; red: number | null; black: number | null } | null;
  rematch: { red: boolean; black: boolean };
  actions: Array<{ version: number; type: "move" | "rematch"; action: EngineAction | { type: "rematch" } }>;
};
type RoomResponse = { room: RoomSnapshot; player?: { reconnectToken: string } };

const SIDE_NAME = { red: "紅方", black: "黑方" } as const;
const TYPE_NAME: Record<string, string> = { general: "帥／將", advisor: "仕／士", elephant: "相／象", horse: "傌／馬", rook: "俥／車", cannon: "炮／砲", soldier: "兵／卒" };
const ROOM_STATUS_RANK: Record<RoomSnapshot["status"], number> = { waiting: 0, rolling: 1, active: 2, finished: 3 };

function rollProgressScore(roll: RoomSnapshot["openingRoll"]) {
  if (!roll) return 0;
  const count = (roll.yourRoll !== null ? 1 : 0) + (roll.opponentRoll !== null ? 1 : 0);
  return roll.round * 10 + count;
}

function pointKey(point: { x: number; y: number }) {
  return `${point.x},${point.y}`;
}

function pieceAt(position: Position, point: { x: number; y: number }) {
  return position.pieces.find((piece) => piece.position.x === point.x && piece.position.y === point.y) ?? null;
}

function actionLabel(action: EngineAction, position: Position) {
  const actor = position.pieces.find((piece) => piece.id === action.actorId);
  const target = action.type === "capture" ? position.pieces.find((piece) => piece.id === action.targetId) : null;
  const destination = `(${action.to.x + 1},${action.to.y + 1})`;
  return `${actor ? TYPE_NAME[actor.type] : "棋子"} → ${destination}${target ? ` 吃 ${target.side === "red" ? "紅" : "黑"}${TYPE_NAME[target.type]}` : ""}`;
}

function roomErrorText(error: unknown, fallback: string) {
  if (!(error instanceof OnlineRoomRequestError)) return fallback;
  const messages: Record<string, string> = {
    ROOM_NOT_FOUND: "找不到這個房間",
    ROOM_FULL: "房間已滿",
    ROOM_FINISHED: "這一局已結束",
    ROOM_WAITING: "請等另一位玩家加入",
    ROOM_AUTH_REQUIRED: "請重新加入房間",
    ROOM_AUTH_FAILED: "房間連線已失效",
    STALE_VERSION: "棋盤已更新，請再試一次",
  };
  return messages[error.code] ?? fallback;
}

export function XiangqiGame({ initialPosition = newGame(), initialMode = "computer", initialSelectedPieceId = null, animationDurationMs = 1100 }: XiangqiGameProps = {}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [position, setPosition] = useState<Position>(() => initialPosition);
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(initialSelectedPieceId);
  const [animation, setAnimation] = useState<BoardAnimation | null>(null);
  const [difficulty, setDifficulty] = useState<AiDifficulty>("normal");
  const [roomCode, setRoomCode] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [roomSide, setRoomSide] = useState<"red" | "black" | null>(null);
  const [roomStatus, setRoomStatus] = useState<"waiting" | "rolling" | "active" | "finished" | null>(null);
  const [roomVersion, setRoomVersion] = useState(-1);
  const [roomRematch, setRoomRematch] = useState({ red: false, black: false });
  const [roomMessage, setRoomMessage] = useState("");
  const [viewedTerminalKey, setViewedTerminalKey] = useState<string | null>(null);
  const [rematchPending, setRematchPending] = useState(false);
  const [openingRoll, setOpeningRoll] = useState<RoomSnapshot["openingRoll"]>(null);
  const [diceAnimating, setDiceAnimating] = useState(false);
  const [checkNotice, setCheckNotice] = useState<ReturnType<typeof getCheckPresentation>>(null);
  const [audioEnabled, setAudioEnabled] = useState(DEFAULT_XIANGQI_AUDIO_PREFERENCES.enabled);
  const [audioVolume, setAudioVolume] = useState(DEFAULT_XIANGQI_AUDIO_PREFERENCES.volume);
  const [audioPreferencesReady, setAudioPreferencesReady] = useState(false);
  const animationRef = useRef<BoardAnimation | null>(null);
  const roomClientRef = useRef<OnlineRoomClient<string, EngineAction> | null>(null);
  const roomSessionStoreRef = useRef<ReturnType<typeof createRoomSessionStore> | null>(null);
  const positionRef = useRef(position);
  const roomVersionRef = useRef(-1);
  const roomStatusRef = useRef<RoomSnapshot["status"] | null>(null);
  const openingRollRef = useRef<RoomSnapshot["openingRoll"]>(null);
  const pendingRoomPositionRef = useRef<Position | null>(null);
  const checkNoticeTimerRef = useRef<number | null>(null);
  const audioEngineRef = useRef<ReturnType<typeof createProgrammaticAudioEngine> | null>(null);
  const audioEnabledRef = useRef(audioEnabled);
  const audioVolumeRef = useRef(audioVolume);
  const audioUnlockedRef = useRef(false);
  const committedAudioRef = useRef(createCommittedAudioTracker());
  const localGameEpochRef = useRef(0);
  const aiWorkerRef = useRef<Worker | null>(null);
  const aiRequestIdRef = useRef(0);

  useEffect(() => () => {
    localGameEpochRef.current += 1;
    animationRef.current = null;
    aiWorkerRef.current?.terminate();
    aiWorkerRef.current = null;
  }, []);

  useEffect(() => {
    const preferences = loadXiangqiAudioPreferences(window.localStorage);
    audioEnabledRef.current = preferences.enabled;
    audioVolumeRef.current = preferences.volume;
    const initializePreferences = window.setTimeout(() => {
      setAudioEnabled(preferences.enabled);
      setAudioVolume(preferences.volume);
      setAudioPreferencesReady(true);
    }, 0);

    const engine = createProgrammaticAudioEngine();
    audioEngineRef.current = engine;
    const unlockFromGesture = () => {
      audioUnlockedRef.current = true;
      document.removeEventListener("pointerdown", unlockFromGesture, true);
      document.removeEventListener("keydown", unlockFromGesture, true);
      void engine.unlock();
    };
    document.addEventListener("pointerdown", unlockFromGesture, true);
    document.addEventListener("keydown", unlockFromGesture, true);
    return () => {
      window.clearTimeout(initializePreferences);
      document.removeEventListener("pointerdown", unlockFromGesture, true);
      document.removeEventListener("keydown", unlockFromGesture, true);
      audioEngineRef.current = null;
      void engine.close();
    };
  }, []);

  useEffect(() => {
    if (!audioPreferencesReady) return;
    saveXiangqiAudioPreferences(window.localStorage, { enabled: audioEnabled, volume: audioVolume });
  }, [audioEnabled, audioPreferencesReady, audioVolume]);

  const playAudio = useCallback((cues: string[]) => {
    const engine = audioEngineRef.current;
    if (!audioEnabledRef.current || !audioUnlockedRef.current || !engine || cues.length === 0) return;
    void engine.unlock().then((unlocked) => {
      if (unlocked && audioEnabledRef.current) engine.play(cues, audioVolumeRef.current);
    });
  }, []);

  const emitCommittedAudio = useCallback((commitId: string, action: EngineAction, nextPosition: Position, playerSide: "red" | "black" | null) => {
    const cues = committedAudioRef.current.accept({
      commitId,
      action,
      status: getGameStatus(nextPosition),
      playerSide,
    });
    playAudio(cues);
  }, [playAudio]);

  const gameStatus = useMemo(() => getGameStatus(position), [position]);
  const terminalPresentation = gameStatus.isTerminal
    ? getTerminalPresentation(gameStatus, terminalContextForMode(mode, roomSide))
    : null;
  const terminalKey = gameStatus.isTerminal
    ? `${position.ply}:${gameStatus.kind}:${gameStatus.winner ?? "draw"}`
    : null;
  const terminalDialogOpen = terminalKey !== null && viewedTerminalKey !== terminalKey && !animation;

  const announceCheck = useCallback((nextPosition: Position) => {
    const presentation = getCheckPresentation(getGameStatus(nextPosition));
    if (!presentation) return;
    if (checkNoticeTimerRef.current !== null) window.clearTimeout(checkNoticeTimerRef.current);
    setCheckNotice(presentation);
    checkNoticeTimerRef.current = window.setTimeout(() => {
      setCheckNotice(null);
      checkNoticeTimerRef.current = null;
    }, 1650);
  }, []);

  const modePolicy = getModePolicy({
    mode,
    sideToMove: position.sideToMove,
    playerSide: roomSide,
    roomStatus,
    animationActive: Boolean(animation),
    isTerminal: gameStatus.isTerminal,
  });
  const canSelect = modePolicy.canSelect;
  const legalActions = useMemo(() => selectedPieceId && canSelect ? getLegalActions(position, selectedPieceId) : [], [canSelect, position, selectedPieceId]);
  const pieces = useMemo<BoardPiece[]>(
    () => position.pieces.map((piece) => ({ id: piece.id, side: piece.side, type: piece.type, position: piece.position })),
    [position.pieces],
  );

  const finishAnimation = useCallback((next: Position) => {
    const settled = pendingRoomPositionRef.current ?? next;
    pendingRoomPositionRef.current = null;
    positionRef.current = settled;
    setPosition(settled);
    setAnimation(null);
    animationRef.current = null;
    announceCheck(settled);
  }, [announceCheck]);

  const animateApplied = useCallback((before: Position, applied: { position: Position; animationCommand: AnimationCommand }) => {
    const command = applied.animationCommand;
    const durationMs = command.capture ? Math.round(animationDurationMs * 1.45) : animationDurationMs;
    const epoch = localGameEpochRef.current;
    const boardAnimation: BoardAnimation = { actorId: command.actorId, from: command.from, to: command.to, type: command.type, capture: command.capture ? { targetId: command.capture.targetId } : null, durationMs };
    animationRef.current = boardAnimation;
    setAnimation(boardAnimation);
    window.setTimeout(() => {
      if (localGameEpochRef.current === epoch && animationRef.current === boardAnimation) finishAnimation(applied.position);
    }, durationMs + 40);
    return before;
  }, [animationDurationMs, finishAnimation]);

  const applyLocalAction = useCallback((action: EngineAction) => {
    if (animation || gameStatus.isTerminal) return;
    const before = position;
    try {
      const applied = applyAction(before, action);
      emitCommittedAudio(
        `local:${localGameEpochRef.current}:${applied.position.ply}`,
        action,
        applied.position,
        mode === "computer" ? "red" : null,
      );
      animateApplied(before, applied);
      setSelectedPieceId(null);
    } catch {
      setRoomMessage("這裡不能走");
      playAudio(["invalid"]);
    }
  }, [animateApplied, animation, emitCommittedAudio, gameStatus.isTerminal, mode, playAudio, position]);

  // Off-main-thread Web Worker AI with epoch + requestId race protection and full listener cleanup
  useEffect(() => {
    if (!modePolicy.shouldTriggerAi) return undefined;
    const positionAtSearch = position;
    const epoch = localGameEpochRef.current;
    const requestId = ++aiRequestIdRef.current;
    let cancelled = false;
    let detachWorkerListeners: (() => void) | null = null;

    const commitAiAction = (action: EngineAction | null) => {
      if (cancelled || localGameEpochRef.current !== epoch || aiRequestIdRef.current !== requestId) return;
      if (!action) return;
      try {
        const applied = applyAction(positionAtSearch, action);
        emitCommittedAudio(`local:${epoch}:${applied.position.ply}`, action, applied.position, "red");
        animateApplied(positionAtSearch, applied);
      } catch {
        // Position changed concurrently; safely ignore stale AI move
      }
    };

    const runSyncFallback = () => {
      const profile = AI_WORKER_PROFILES[difficulty] ?? AI_WORKER_PROFILES.normal;
      const action = chooseAction(positionAtSearch, {
        difficulty,
        depth: profile.depth,
        maxNodes: profile.maxNodes,
        timeBudgetMs: profile.timeBudgetMs,
        useQuiescence: profile.useQuiescence,
      });
      commitAiAction(action);
    };

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (typeof Worker === "undefined") {
        runSyncFallback();
        return;
      }
      try {
        if (!aiWorkerRef.current) {
          aiWorkerRef.current = new Worker(new URL("../workers/xiangqiAiWorker.ts", import.meta.url), { type: "module" });
        }
        const worker = aiWorkerRef.current;
        const cleanup = () => {
          worker.removeEventListener("message", onMessage);
          worker.removeEventListener("error", onError);
          if (detachWorkerListeners === cleanup) detachWorkerListeners = null;
        };
        const onMessage = (event: MessageEvent<AiWorkerResponse>) => {
          if (event.data.requestId !== requestId) return;
          cleanup();
          if (event.data.error) {
            runSyncFallback();
            return;
          }
          commitAiAction(event.data.action as EngineAction | null);
        };
        const onError = () => {
          cleanup();
          if (aiWorkerRef.current === worker) {
            worker.terminate();
            aiWorkerRef.current = null;
          }
          if (!cancelled) runSyncFallback();
        };
        detachWorkerListeners = cleanup;
        worker.addEventListener("message", onMessage);
        worker.addEventListener("error", onError);
        const req: AiWorkerRequest = { requestId, epoch, position: positionAtSearch, difficulty };
        worker.postMessage(req);
      } catch {
        runSyncFallback();
      }
    }, 30);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      detachWorkerListeners?.();
    };
  }, [difficulty, modePolicy.shouldTriggerAi, position, animateApplied, emitCommittedAudio]);

  const acceptRoom = useCallback((response: RoomResponse) => {
    const snapshot = response.room;
    const previousVersion = roomVersionRef.current;
    const transition = planOnlineSnapshotTransition({
      currentVersion: previousVersion,
      snapshotVersion: snapshot.version,
      actions: snapshot.actions,
      animationActive: Boolean(animationRef.current),
    });
    if (transition.kind === "stale") return false;

    // Prevent same-version metadata rollback (e.g. delayed HTTP roll response arriving after WS active push)
    if (snapshot.version === previousVersion && roomStatusRef.current !== null) {
      const prevRank = ROOM_STATUS_RANK[roomStatusRef.current];
      const nextRank = ROOM_STATUS_RANK[snapshot.status];
      if (nextRank < prevRank) return false;
      if (snapshot.status === "rolling" && roomStatusRef.current === "rolling") {
        if (rollProgressScore(snapshot.openingRoll) < rollProgressScore(openingRollRef.current)) {
          return false;
        }
      }
    }

    roomStatusRef.current = snapshot.status;
    openingRollRef.current = snapshot.openingRoll ?? null;
    setRoomCode(snapshot.code);
    setRoomStatus(snapshot.status);
    setRoomSide(snapshot.you?.side ?? null);
    setRoomRematch(snapshot.rematch ?? { red: false, black: false });
    setOpeningRoll(snapshot.openingRoll ?? null);
    if (snapshot.status === "active") setRoomMessage("");
    else if (snapshot.status === "rolling" && snapshot.openingRoll) {
      setRoomMessage(snapshot.openingRoll.tied ? "平手，雙方再擲一次" : snapshot.openingRoll.yourRoll ? "已擲出，等待對手" : "請擲骰決定紅方");
    }
    if (transition.kind === "metadata") return true;

    const nextPosition = deserializePosition(snapshot.state);
    const nextStatus = getGameStatus(nextPosition);
    const onlineCommits = getUnseenOnlineAudioCommits({
      currentVersion: previousVersion,
      snapshotVersion: snapshot.version,
      actions: snapshot.actions,
      status: nextStatus,
      roomCode: snapshot.code,
    });
    for (const commit of onlineCommits) {
      const cues = committedAudioRef.current.accept({
        ...commit,
        playerSide: snapshot.you?.side ?? null,
      });
      playAudio(cues);
    }
    roomVersionRef.current = snapshot.version;
    setRoomVersion(snapshot.version);
    setSelectedPieceId(null);
    if (transition.kind === "animate") {
      const action = transition.action as EngineAction;
      animateApplied(positionRef.current, {
        position: nextPosition,
        animationCommand: {
          type: action.type,
          actorId: action.actorId,
          from: action.from,
          to: action.to,
          capture: action.type === "capture" ? { targetId: action.targetId, targetType: "piece" } : null,
        },
      });
    } else if (transition.kind === "queue") {
      pendingRoomPositionRef.current = nextPosition;
    } else {
      positionRef.current = nextPosition;
      setPosition(nextPosition);
      announceCheck(nextPosition);
    }
    if (transition.resetTerminal) {
      setViewedTerminalKey(null);
      setSelectedPieceId(null);
      setRoomMessage("新局開始");
    } else {
      setRoomMessage("");
    }
    return true;
  }, [animateApplied, announceCheck, playAudio]);

  const rememberRoomSession = useCallback((response: RoomResponse, client: OnlineRoomClient<string, EngineAction>) => {
    const reconnectToken = response.player?.reconnectToken ?? client.getReconnectToken();
    if (reconnectToken) roomSessionStoreRef.current?.save({ code: response.room.code, reconnectToken });
  }, []);

  useEffect(() => {
    const store = createRoomSessionStore(window.sessionStorage);
    roomSessionStoreRef.current = store;
    const invitedCode = roomCodeFromUrl(window.location.href);
    const savedSession = invitedCode ? store.load(invitedCode) : store.loadActive();
    const client = new OnlineRoomClient<string, EngineAction>({ reconnectToken: savedSession?.reconnectToken ?? null });
    roomClientRef.current = client;
    let alive = true;
    const initializeUi = window.setTimeout(() => {
      if (!alive) return;
      if (invitedCode || savedSession) setMode("online");
      if (invitedCode) setJoinCode(invitedCode);
      else if (savedSession) setJoinCode(savedSession.code);
    }, 0);
    if (!savedSession) return () => { alive = false; window.clearTimeout(initializeUi); };

    void client.joinRoom(savedSession.code).then((response) => {
      if (!alive) return;
      rememberRoomSession(response as RoomResponse, client);
      acceptRoom(response as RoomResponse);
      setRoomMessage("已重新連上房間");
    }).catch((error) => {
      if (!alive) return;
      if (error instanceof OnlineRoomRequestError && (error.code === "ROOM_AUTH_REQUIRED" || error.code === "ROOM_AUTH_FAILED")) {
        store.clear(savedSession.code);
      }
      setRoomMessage(roomErrorText(error, "重新連線失敗，請再試一次"));
    });
    return () => { alive = false; window.clearTimeout(initializeUi); };
  }, [acceptRoom, rememberRoomSession]);

  // Real-time WebSocket push (0 polling requests while connected; low-frequency fallback only if WS disconnected)
  useEffect(() => {
    if (mode !== "online" || !roomCode || !roomClientRef.current) return undefined;
    const client = roomClientRef.current;
    let alive = true;
    let wsConnected = false;
    let fallbackTimer: number | null = null;

    const pollOnce = async () => {
      try {
        const response = await client.poll(roomCode, roomVersionRef.current);
        if (alive && response) acceptRoom(response as never);
      } catch (error) {
        if (alive) setRoomMessage(roomErrorText(error, "連線暫時中斷"));
      }
    };

    const startFallbackPolling = () => {
      if (fallbackTimer !== null || !alive) return;
      fallbackTimer = window.setInterval(() => {
        if (!wsConnected) void pollOnce();
      }, 4000);
    };

    const stopFallbackPolling = () => {
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const disconnectSocket = client.connectSocket(
      roomCode,
      () => roomVersionRef.current,
      {
        onOpen: () => {
          wsConnected = true;
          stopFallbackPolling();
        },
        onMessage: (payload) => {
          if (alive) acceptRoom(payload as RoomResponse);
        },
        onClose: (permanent) => {
          wsConnected = false;
          if (permanent) {
            stopFallbackPolling();
            if (alive) setRoomMessage("房間連線已失效，請重新加入");
          } else {
            startFallbackPolling();
          }
        },
      },
    );

    if (!disconnectSocket) {
      void pollOnce();
      startFallbackPolling();
    }

    return () => {
      alive = false;
      stopFallbackPolling();
      disconnectSocket?.();
    };
  }, [acceptRoom, mode, roomCode]);

  const createRoom = async () => {
    try {
      const client = roomClientRef.current ?? (roomClientRef.current = new OnlineRoomClient<string, EngineAction>());
      const response = await client.createRoom();
      if (response) {
        rememberRoomSession(response as RoomResponse, client);
        acceptRoom(response as RoomResponse);
        setRoomMessage("房間已建立，等待對手加入");
      }
    } catch (error) { setRoomMessage(roomErrorText(error, "房間建立失敗")); }
  };

  const joinRoom = async () => {
    try {
      const client = roomClientRef.current ?? (roomClientRef.current = new OnlineRoomClient<string, EngineAction>());
      const code = joinCode.trim().toUpperCase();
      client.setReconnectToken(roomSessionStoreRef.current?.load(code)?.reconnectToken ?? null);
      const response = await client.joinRoom(code);
      if (response) {
        rememberRoomSession(response as RoomResponse, client);
        acceptRoom(response as RoomResponse);
        setRoomMessage(response.room.status === "rolling" ? "雙方請擲骰決定紅方" : response.room.status === "active" ? "已加入房間" : "等待對手加入");
      }
    } catch (error) { setRoomMessage(roomErrorText(error, "加入房間失敗")); }
  };

  const copyInviteLink = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(buildRoomInviteUrl(window.location.href, roomCode));
      setRoomMessage("邀請連結已複製");
    } catch {
      setRoomMessage("無法複製，請手動分享房間碼");
    }
  };

  const requestRematch = async () => {
    if (mode !== "online") {
      reset();
      return;
    }
    if (!roomCode || roomStatus !== "finished") {
      setRoomMessage("目前還不能再來一局");
      return;
    }
    setRematchPending(true);
    try {
      const client = roomClientRef.current ?? (roomClientRef.current = new OnlineRoomClient<string, EngineAction>());
      const response = await client.requestRematch(roomCode);
      const accepted = acceptRoom(response as RoomResponse);
      if (accepted) {
        setSelectedPieceId(null);
        setRoomMessage(response.room.status === "active" ? "新局開始" : "已送出，等對手確認");
        if (response.room.status === "active") setViewedTerminalKey(null);
      }
    } catch (error) {
      setRoomMessage(roomErrorText(error, "目前還不能再來一局"));
    } finally {
      setRematchPending(false);
    }
  };

  const rollOpeningDie = async () => {
    if (!roomCode || roomStatus !== "rolling" || diceAnimating) return;
    setDiceAnimating(true);
    try {
      const client = roomClientRef.current ?? (roomClientRef.current = new OnlineRoomClient<string, EngineAction>());
      const [response] = await Promise.all([
        client.rollOpeningDie(roomCode),
        new Promise((resolve) => window.setTimeout(resolve, 850)),
      ]);
      const accepted = acceptRoom(response as RoomResponse);
      if (accepted) {
        setRoomMessage(response.room.status === "active" ? `擲骰完成，你是${SIDE_NAME[response.room.you?.side ?? "red"]}` : response.room.openingRoll?.tied ? "平手，雙方再擲一次" : "已擲出，等待對手");
      }
    } catch (error) {
      setRoomMessage(roomErrorText(error, "擲骰失敗，請再試一次"));
    } finally {
      setDiceAnimating(false);
    }
  };

  const sendOnlineAction = async (action: EngineAction) => {
    const client = roomClientRef.current ?? (roomClientRef.current = new OnlineRoomClient<string, EngineAction>());
    if (!roomCode || !roomSide || animation) return;
    try {
      const expectedVersion = roomVersionRef.current;
      const actionId = `${roomCode}_${expectedVersion}_${action.actorId}_${pointKey(action.to).replace(",", "_")}`;
      const response = await client.move(roomCode, expectedVersion, actionId, action);
      // Unified through acceptRoom so HTTP response and DO WebSocket push never double-animate or regress version
      acceptRoom(response as RoomResponse);
    } catch (error) { setRoomMessage(roomErrorText(error, "這一步沒有完成")); }
  };

  const selectPoint = (point: { x: number; y: number }) => {
    const occupant = pieceAt(position, point);
    const action = legalActions.find((candidate) => pointKey(candidate.to) === pointKey(point));
    const interactionCue = cueForBoardInteraction({
      canSelect,
      isOwnTurnPiece: Boolean(occupant && occupant.side === position.sideToMove),
      hasLegalAction: Boolean(action),
    });
    if (!canSelect) {
      setRoomMessage("目前不能操作棋盤");
      if (interactionCue) playAudio([interactionCue]);
      return;
    }
    if (occupant && occupant.side === position.sideToMove) {
      setSelectedPieceId(occupant.id);
      setRoomMessage("");
      if (interactionCue) playAudio([interactionCue]);
      return;
    }
    if (!action) {
      setRoomMessage(selectedPieceId ? "這裡不能走" : "請先選擇目前回合的棋子");
      if (interactionCue) playAudio([interactionCue]);
      return;
    }
    if (mode === "online") void sendOnlineAction(action); else applyLocalAction(action);
  };

  const thinking = modePolicy.shouldTriggerAi;
  const applyResetState = (nextMode: Mode) => {
    const resetState = createModeResetState(nextMode, newGame()) as ReturnType<typeof createModeResetState> & { position: Position };
    positionRef.current = resetState.position;
    localGameEpochRef.current += 1;
    aiRequestIdRef.current += 1;
    roomVersionRef.current = resetState.roomVersion;
    roomStatusRef.current = null;
    openingRollRef.current = null;
    pendingRoomPositionRef.current = null;
    animationRef.current = null;
    setMode(resetState.mode);
    setPosition(resetState.position);
    setSelectedPieceId(resetState.selectedPieceId);
    setAnimation(resetState.animation);
    setViewedTerminalKey(resetState.viewedTerminalKey);
    setRematchPending(resetState.rematchPending);
    setRoomCode(resetState.roomCode);
    setRoomSide(resetState.roomSide);
    setRoomStatus(resetState.roomStatus);
    setRoomVersion(resetState.roomVersion);
    setRoomRematch({ red: false, black: false });
    setOpeningRoll(null);
    setDiceAnimating(false);
    setCheckNotice(null);
    if (checkNoticeTimerRef.current !== null) window.clearTimeout(checkNoticeTimerRef.current);
    checkNoticeTimerRef.current = null;
    setRoomMessage(resetState.roomMessage);
  };
  const reset = () => applyResetState(mode);
  const changeMode = (nextMode: Mode) => applyResetState(nextMode);
  const leaveRoom = () => {
    roomSessionStoreRef.current?.clear(roomCode);
    roomClientRef.current?.setReconnectToken(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    applyResetState("computer");
  };
  const selectedPiece = selectedPieceId ? position.pieces.find((piece) => piece.id === selectedPieceId) : null;
  const selectedName = selectedPiece ? `${selectedPiece.side === "red" ? "紅" : "黑"}${TYPE_NAME[selectedPiece.type]}` : "";
  const onlinePhaseMessage = mode !== "online" || !roomCode
    ? ""
    : roomStatus === "waiting"
      ? "等待對手加入"
      : roomStatus === "rolling"
        ? openingRoll?.tied ? "平手，請雙方再擲一次" : openingRoll?.yourRoll ? "等待對手擲骰" : "請擲骰決定紅方"
      : roomStatus === "active"
        ? position.sideToMove === roomSide ? "輪到你" : "等待對手"
        : roomSide && roomRematch[roomSide]
          ? "已同意再戰，等待對手"
          : "對局結束";
  const controls = <div className="xiangqi-controls">
    <div className="xiangqi-audio-controls" role="group" aria-label="遊戲音效">
      <button type="button" aria-pressed={audioEnabled} onClick={() => {
        const nextEnabled = !audioEnabledRef.current;
        audioEnabledRef.current = nextEnabled;
        setAudioEnabled(nextEnabled);
        if (nextEnabled) {
          audioUnlockedRef.current = true;
          void audioEngineRef.current?.unlock();
        }
      }}>{audioEnabled ? "音效：開" : "音效：關"}</button>
      <label className="xiangqi-control-label">音量
        <input type="range" min="0" max="1" step="0.05" value={audioVolume} disabled={!audioEnabled} aria-label="遊戲音效音量" onChange={(event) => {
          const nextVolume = normalizeXiangqiAudioVolume(event.target.value);
          audioVolumeRef.current = nextVolume;
          setAudioVolume(nextVolume);
        }} />
        <output aria-live="off">{Math.round(audioVolume * 100)}%</output>
      </label>
    </div>
    {mode === "computer" && <label className="xiangqi-control-label">難度<select aria-label="電腦難度" value={difficulty} onChange={(event) => setDifficulty(event.target.value as AiDifficulty)}>{Object.entries(AI_DIFFICULTY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
    {mode === "online" && !roomCode && <div className="xiangqi-online-controls"><button type="button" onClick={() => void createRoom()}>建立房間</button><div className="xiangqi-join-row"><input value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} placeholder="六位房間碼" aria-label="六位房間碼" maxLength={6} autoCapitalize="characters" /><button type="button" onClick={() => void joinRoom()} disabled={joinCode.trim().length !== 6}>加入</button></div></div>}
    {mode === "online" && roomCode && <div className="xiangqi-online-session"><div className="xiangqi-room-code"><span>房間碼</span><strong>{roomCode}</strong></div><p aria-live="polite">{onlinePhaseMessage}</p><div className="xiangqi-online-actions"><button type="button" onClick={() => void copyInviteLink()}>複製邀請連結</button><button type="button" onClick={leaveRoom}>離開房間</button></div></div>}
    {mode === "online" && openingRoll && (roomStatus === "rolling" || roomVersion === 0) && <XiangqiOpeningRoll roll={openingRoll} active={roomStatus === "active"} rolling={diceAnimating} onRoll={() => void rollOpeningDie()} />}
    {selectedPiece && <div className="xiangqi-selection" aria-live="polite"><strong>{selectedName}</strong></div>}
    {roomMessage && <p className="xiangqi-feedback" role="status">{roomMessage}</p>}
    {selectedPiece && legalActions.length > 0 && <div className="xiangqi-legal-list" aria-label="合法目標"><span className="xiangqi-visually-hidden">合法目標</span>{legalActions.map((action) => <button type="button" key={`${action.actorId}-${pointKey(action.to)}`} onClick={() => mode === "online" ? void sendOnlineAction(action) : applyLocalAction(action)}>{actionLabel(action, position)}</button>)}</div>}
  </div>;
  const statusLabel = animation ? "動作進行中" : thinking ? "電腦思考中" : formatXiangqiStatus(gameStatus);
  const roomLabel = mode === "computer" ? "電腦對戰" : mode === "hotseat" ? "同機雙人" : roomCode ? `${roomCode} · ${roomSide ? SIDE_NAME[roomSide] : roomStatus === "rolling" ? "等待擲骰" : "等待加入"}` : "尚未進入房間";
  const turnLabel = mode === "online" && roomStatus === "waiting"
    ? "等待玩家加入"
    : mode === "online" && roomStatus === "rolling"
      ? "等待擲骰"
      : gameStatus.isTerminal ? statusLabel : `${SIDE_NAME[position.sideToMove]}回合`;
  const canStartLocalGame = mode === "computer" || mode === "hotseat";
  const waitingForRematch = mode === "online" && roomSide !== null && roomRematch[roomSide];
  return <XiangqiGameShell mode={mode} onModeChange={changeMode} pieces={pieces} selectedPieceId={selectedPieceId} legalActions={legalActions as BoardAction[]} animation={animation} onPointSelect={selectPoint} turnLabel={turnLabel} statusLabel={statusLabel} roomLabel={roomLabel} onReset={canStartLocalGame ? reset : undefined} onNewGame={canStartLocalGame ? reset : undefined} terminalPresentation={terminalDialogOpen ? terminalPresentation : null} checkPresentation={checkNotice} onStatusClick={terminalPresentation ? () => setViewedTerminalKey(null) : undefined} onTerminalRematch={requestRematch} onTerminalViewBoard={() => { if (terminalKey) setViewedTerminalKey(terminalKey); }} rematchPending={rematchPending || waitingForRematch} controls={controls} />;
}
