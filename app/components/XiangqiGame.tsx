"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { chooseAction } from "../domain/xiangqiAi.js";
import {
  applyAction,
  deserializePosition,
  getGameStatus,
  getLegalActions,
  newGame,
} from "../domain/xiangqiEngine.js";
import { OnlineRoomClient, OnlineRoomRequestError } from "../onlineRoom/client";
import { XiangqiGameShell } from "./XiangqiGameShell";
import type { BoardAction, BoardAnimation, BoardPiece, BoardPieceDrawer } from "./XiangqiBoardRenderer";
import { roleForPiece } from "./rosterRuntime";
import { resolveDirectionRender } from "../domain/directionRenderContract.js";

type Mode = "single" | "online";
type Position = ReturnType<typeof newGame>;
type EngineAction = ReturnType<typeof getLegalActions>[number];
type AnimationCommand = { type: string; actorId: string; from: { x: number; y: number }; to: { x: number; y: number }; capture: { targetId: string; targetType: string } | null };

const SIDE_NAME = { red: "紅方", black: "黑方" } as const;
const TYPE_NAME: Record<string, string> = { general: "帥／將", advisor: "仕／士", elephant: "相／象", horse: "傌／馬", rook: "俥／車", cannon: "炮／砲", soldier: "兵／卒" };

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

function statusText(status: ReturnType<typeof getGameStatus>) {
  if (status.kind === "checkmate") return `將死：${SIDE_NAME[status.winner]}勝`;
  if (status.kind === "stalemate") return "困斃：和棋";
  if (status.kind === "draw-repetition") return "三次重複：和棋";
  if (status.kind === "draw-quiet") return "長打 120 回合：和棋";
  if (status.kind === "check") return `${SIDE_NAME[status.sideToMove]}被將軍`;
  return "進行中";
}

function roleFrame(role: ReturnType<typeof roleForPiece>, phase: "idle" | "walk" | "attack" | "defeat", progress: number) {
  const row = phase === "idle" ? 0 : phase === "walk" ? 1 : phase === "attack" ? 2 : 3;
  const column = phase === "idle" ? 0 : Math.min(3, Math.floor(progress * 4));
  return role.frames.find((frame) => frame.row === row && frame.column === column) ?? role.frames.find((frame) => frame.row === row && frame.column === 0) ?? role.frames[0];
}

export function XiangqiGame() {
  const [mode, setMode] = useState<Mode>("single");
  const [position, setPosition] = useState<Position>(() => newGame());
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null);
  const [animation, setAnimation] = useState<BoardAnimation | null>(null);
  const [difficulty, setDifficulty] = useState<"easy" | "normal">("easy");
  const [roomCode, setRoomCode] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [roomSide, setRoomSide] = useState<"red" | "black" | null>(null);
  const [roomStatus, setRoomStatus] = useState<"waiting" | "active" | "finished" | null>(null);
  const [roomVersion, setRoomVersion] = useState(-1);
  const [roomMessage, setRoomMessage] = useState("");
  const [assetRevision, setAssetRevision] = useState(0);
  const imageCache = useRef(new Map<string, HTMLImageElement>());
  const animationRef = useRef<BoardAnimation | null>(null);
  const roomClientRef = useRef<OnlineRoomClient<string, EngineAction> | null>(null);

  const gameStatus = getGameStatus(position);
  const isOnlinePlayerTurn = mode === "online" && roomSide !== null && position.sideToMove === roomSide && roomStatus === "active";
  const canSelect = !animation && !gameStatus.isTerminal && (mode === "single" ? position.sideToMove === "red" : isOnlinePlayerTurn);
  const legalActions = useMemo(() => selectedPieceId && canSelect ? getLegalActions(position, selectedPieceId) : [], [canSelect, position, selectedPieceId]);
  const pieces: BoardPiece[] = position.pieces.map((piece) => ({ id: piece.id, side: piece.side, type: piece.type, position: piece.position }));

  useEffect(() => {
    roomClientRef.current = new OnlineRoomClient<string, EngineAction>();
  }, []);

  const drawPiece = useCallback<BoardPieceDrawer>((ctx, piece, center, cell, selected, info) => {
    const role = roleForPiece(piece.side, piece.type);
    const image = imageCache.current.get(role.characterId);
    if (!image) {
      const pending = new Image();
      pending.onload = () => setAssetRevision((value) => value + 1);
      pending.src = role.atlasPath;
      imageCache.current.set(role.characterId, pending);
    }
    const frame = roleFrame(role, info.phase, info.progress);
    const command = info.animation && (info.phase === "walk" || info.phase === "attack")
      ? { from: info.animation.from, to: info.animation.to }
      : null;
    let transform = { mirrorX: false, rotationRad: 0 };
    if (command) {
      const resolved = resolveDirectionRender(command, role.actionContract);
      // Red cannon's formal attack atlas declares no vertical strike art. It
      // remains playable with an explicit front-facing attack fallback; no
      // backward-facing weapon is ever invented by the renderer.
      const safeResolved = resolved.supported ? resolved : resolveDirectionRender(command, { ...role.actionContract, verticalRepresentation: "front-facing" });
      transform = { mirrorX: safeResolved.mirrorX, rotationRad: safeResolved.rotationRad };
    }
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(transform.rotationRad);
    ctx.scale(transform.mirrorX ? -1 : 1, 1);
    if (image?.complete && image.naturalWidth > 0 && frame) {
      const scale = (cell * role.scale) / 384;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(image, frame.column * 384, frame.row * 384, 384, 384, -frame.anchor.x * scale, -frame.anchor.y * scale, 384 * scale, 384 * scale);
    } else {
      // Loading state is a connected role silhouette, never a token/letter.
      ctx.fillStyle = piece.side === "red" ? "#d85462" : "#34405d";
      ctx.beginPath(); ctx.ellipse(0, -cell * .22, cell * .2, cell * .32, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = piece.side === "red" ? "#fff0d6" : "#e9edf7";
      ctx.beginPath(); ctx.ellipse(0, cell * .1, cell * .24, cell * .12, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    if (selected) {
      ctx.save(); ctx.strokeStyle = "#f1b847"; ctx.lineWidth = Math.max(2, cell * .055); ctx.beginPath(); ctx.arc(center.x, center.y - cell * .06, cell * .39, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
  }, []);

  const finishAnimation = useCallback((next: Position) => {
    setPosition(next);
    setAnimation(null);
    animationRef.current = null;
  }, []);

  const animateApplied = useCallback((before: Position, applied: { position: Position; animationCommand: AnimationCommand }) => {
    const command = applied.animationCommand;
    const boardAnimation: BoardAnimation = { actorId: command.actorId, from: command.from, to: command.to, type: command.type, capture: command.capture ? { targetId: command.capture.targetId } : null };
    animationRef.current = boardAnimation;
    setAnimation(boardAnimation);
    window.setTimeout(() => finishAnimation(applied.position), 760);
    return before;
  }, [finishAnimation]);

  const applyLocalAction = useCallback((action: EngineAction) => {
    if (animation || gameStatus.isTerminal) return;
    const before = position;
    try {
      const applied = applyAction(before, action);
      animateApplied(before, applied);
      setSelectedPieceId(null);
    } catch {
      setRoomMessage("這個動作已不是目前局面的合法動作。");
    }
  }, [animateApplied, animation, gameStatus.isTerminal, position]);

  useEffect(() => {
    if (mode !== "single" || position.sideToMove !== "black" || gameStatus.isTerminal || animation) return undefined;
    const positionAtSearch = position;
    const timer = window.setTimeout(() => {
      const action = chooseAction(positionAtSearch, { difficulty });
      if (action) animateApplied(positionAtSearch, applyAction(positionAtSearch, action));
    }, 40);
    return () => window.clearTimeout(timer);
  }, [animation, difficulty, gameStatus.isTerminal, mode, position, animateApplied]);

  const acceptRoom = useCallback((response: { room: { code: string; version: number; status: "waiting" | "active" | "finished"; currentTurn: "red" | "black"; state: string; you: { side: "red" | "black" } | null } }) => {
    setRoomCode(response.room.code);
    setRoomVersion(response.room.version);
    setRoomStatus(response.room.status);
    setRoomSide(response.room.you?.side ?? null);
    if (!animationRef.current) setPosition(deserializePosition(response.room.state));
  }, []);

  useEffect(() => {
    if (mode !== "online" || !roomCode || !roomClientRef.current) return undefined;
    let alive = true;
    const poll = async () => {
      try {
        const response = await roomClientRef.current?.poll(roomCode, roomVersion);
        if (alive && response) acceptRoom(response as never);
      } catch (error) {
        if (alive && error instanceof OnlineRoomRequestError) setRoomMessage(`${error.code}：${error.message}`);
      }
    };
    void poll();
    const timer = window.setInterval(() => { void poll(); }, 1100);
    return () => { alive = false; window.clearInterval(timer); };
  }, [acceptRoom, mode, roomCode, roomVersion]);

  const createRoom = async () => {
    try {
      const client = roomClientRef.current ?? (roomClientRef.current = new OnlineRoomClient<string, EngineAction>());
      const response = await client.createRoom();
      if (response) { setRoomMessage("房間已建立，把六位代碼給對手。外部訪客仍受 owner-only 存取政策保護。"); acceptRoom(response as never); }
    } catch (error) { setRoomMessage(error instanceof OnlineRoomRequestError ? `${error.code}：${error.message}` : `建立房間失敗：${error instanceof Error ? error.message : String(error)}`); }
  };

  const joinRoom = async () => {
    try {
      const client = roomClientRef.current ?? (roomClientRef.current = new OnlineRoomClient<string, EngineAction>());
      const response = await client.joinRoom(joinCode.trim().toUpperCase());
      if (response) { setRoomMessage("已加入房間，輪到你時可選棋子落點。 "); acceptRoom(response as never); }
    } catch (error) { setRoomMessage(error instanceof OnlineRoomRequestError ? `${error.code}：${error.message}` : `加入房間失敗：${error instanceof Error ? error.message : String(error)}`); }
  };

  const sendOnlineAction = async (action: EngineAction) => {
    const client = roomClientRef.current ?? (roomClientRef.current = new OnlineRoomClient<string, EngineAction>());
    if (!roomCode || !roomSide || animation) return;
    const before = position;
    try {
      const actionId = `${roomCode}_${roomVersion}_${action.actorId}_${pointKey(action.to).replace(",", "_")}`;
      const response = await client.move(roomCode, roomVersion, actionId, action);
      const next = deserializePosition(response.room.state);
      setRoomVersion(response.room.version); setRoomStatus(response.room.status); setSelectedPieceId(null);
      const applied = { position: next, animationCommand: { type: action.type, actorId: action.actorId, from: action.from, to: action.to, capture: action.type === "capture" ? { targetId: action.targetId, targetType: "piece" } : null } } as { position: Position; animationCommand: AnimationCommand };
      animateApplied(before, applied);
    } catch (error) { setRoomMessage(error instanceof OnlineRoomRequestError ? `${error.code}：${error.message}` : `送出動作失敗：${error instanceof Error ? error.message : String(error)}`); }
  };

  const selectPoint = (point: { x: number; y: number }) => {
    if (!canSelect) return;
    const occupant = pieceAt(position, point);
    if (occupant && occupant.side === position.sideToMove) { setSelectedPieceId(occupant.id); setRoomMessage(`${occupant.side === "red" ? "紅" : "黑"}${TYPE_NAME[occupant.type]} 已選取。`); return; }
    const action = legalActions.find((candidate) => pointKey(candidate.to) === pointKey(point));
    if (!action) { if (selectedPieceId) setRoomMessage("這不是合法落點，棋盤規則已拒絕此動作。"); return; }
    if (mode === "online") void sendOnlineAction(action); else applyLocalAction(action);
  };

  const thinking = mode === "single" && position.sideToMove === "black" && !animation && !gameStatus.isTerminal;
  const reset = () => { setPosition(newGame()); setSelectedPieceId(null); setAnimation(null); setRoomMessage(""); };
  const changeMode = (nextMode: Mode) => { setMode(nextMode); setPosition(newGame()); setSelectedPieceId(null); setAnimation(null); setRoomMessage(""); if (nextMode === "single") { setRoomCode(""); setRoomStatus(null); setRoomSide(null); setRoomVersion(-1); } };
  const selectedPiece = selectedPieceId ? position.pieces.find((piece) => piece.id === selectedPieceId) : null;
  const controls = <div className="xiangqi-controls">
    {mode === "single" ? <label className="xiangqi-control-label">電腦難度<select value={difficulty} onChange={(event) => setDifficulty(event.target.value as "easy" | "normal")}><option value="easy">簡單（快速）</option><option value="normal">普通（深度 2）</option></select></label> : <div className="xiangqi-online-controls"><button type="button" onClick={() => void createRoom()}>建立房間</button><div className="xiangqi-join-row"><input value={joinCode} onChange={(event) => setJoinCode(event.target.value)} placeholder="六位房間碼" aria-label="六位房間碼" maxLength={6} /><button type="button" onClick={() => void joinRoom()} disabled={joinCode.trim().length !== 6}>加入</button></div><small>授權的兩個分頁可同步；外部訪客需日後另行開放存取。</small></div>}
    <div className="xiangqi-selection"><span>目前選擇</span><strong>{selectedPiece ? `${selectedPiece.side === "red" ? "紅" : "黑"}${TYPE_NAME[selectedPiece.type]}` : "尚未選取"}</strong><small>{roomMessage || (canSelect ? "選棋子，再按亮點落子。" : thinking ? "電腦思考中…" : statusText(gameStatus))}</small></div>
    {selectedPiece && legalActions.length > 0 && <div className="xiangqi-legal-list" aria-label="合法目標"><span>合法目標</span>{legalActions.map((action) => <button type="button" key={`${action.actorId}-${pointKey(action.to)}`} onClick={() => mode === "online" ? void sendOnlineAction(action) : applyLocalAction(action)}>{actionLabel(action, position)}</button>)}</div>}
    <a className="xiangqi-secondary-link" href="/reviews/roster-review-v1.html">角色資產與方向 review（次要工具）</a>
  </div>;
  const statusLabel = animation ? "動作進行中" : thinking ? "電腦思考中" : statusText(gameStatus);
  const roomLabel = mode === "single" ? "單機對戰 · 你執紅" : roomCode ? `${roomCode} · ${roomSide ? `你執${SIDE_NAME[roomSide]}` : "等待加入"}` : "尚未建立房間";
  const turnLabel = gameStatus.isTerminal ? statusLabel : `${SIDE_NAME[position.sideToMove]}回合`;
  const selectedLabel = selectedPiece ? `${selectedPiece.side === "red" ? "紅" : "黑"}${TYPE_NAME[selectedPiece.type]} · ${legalActions.length} 個合法目標` : "先選擇一個自己的棋子";
  return <XiangqiGameShell mode={mode} onModeChange={changeMode} pieces={pieces} selectedPieceId={selectedPieceId} legalActions={legalActions as BoardAction[]} animation={animation} onPointSelect={selectPoint} drawPiece={drawPiece} assetRevision={assetRevision} turnLabel={turnLabel} statusLabel={statusLabel} roomLabel={roomLabel} selectedLabel={selectedLabel} onReset={reset} onNewGame={reset} controls={controls}><p className="xiangqi-rules-note">七種棋子共用同一個純規則引擎：阻擋、馬腿、象眼、河界、九宮、炮架、將軍與自殺步都在 domain seam 判定。</p><a className="xiangqi-memory-link" href="/reviews/roster-review-v1.html">查看 14 類正式 Q 版角色</a></XiangqiGameShell>;
}
