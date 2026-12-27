"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import redCommanderWalkAnchors from "../../character-assets/anchors/red-commander-directional-walk-v1.json";
import blackPawnManifest from "../../character-assets/manifests/black-pawn.json" with { type: "json" };
import redCommanderManifest from "../../character-assets/manifests/red-commander.json" with { type: "json" };
import { applyAction, explainAction, getLegalActions } from "../domain/commanderGameEngine.js";
import { resolveDirectionRender } from "../domain/directionRenderContract.js";
import {
  BLACK_PAWN_OPTICAL_PROFILE,
  getOpticalAtlasUrl,
  getOpticalFrame,
  RED_CANNON_OPTICAL_PROFILE,
  RED_COMMANDER_OPTICAL_PROFILE,
} from "./opticalCharacterProfiles.js";

type Point = { x: number; y: number };
type Side = "red" | "black";
type PieceType = "commander" | "cannon" | "pawn";
type Piece = { id: string; side: Side; type: PieceType; position: Point };
type Position = { board: { width: 9; height: 10 }; sideToMove: Side; pieces: Piece[] };
type Action = {
  actorId: string;
  from: Point;
  to: Point;
  type: "move" | "capture";
  targetId?: string;
};
type AnimationCommand = {
  type: "move" | "capture";
  actorId: string;
  from: Point;
  to: Point;
  direction: { axis: "row" | "column"; dx: number; dy: number; facing: "left" | "right" | "up" | "down"; mirrorX: boolean; angle: number };
  capture: { targetId: string; targetType: PieceType } | null;
};
type Transition = { position: Position; animationCommand: AnimationCommand };
type AnimationState = { action: Action; command: AnimationCommand; nextPosition: Position; startedAt: number; duration: number };
type ScenarioId = "compare" | "move" | "capture" | "defeat";
type AssetState = "loading" | "ready" | "error";

const CELL_SIZE = 384;
const BOARD_COLUMNS = 9;
const BOARD_ROWS = 10;
const RED_COMMANDER_SRC = getOpticalAtlasUrl(RED_COMMANDER_OPTICAL_PROFILE);
const RED_COMMANDER_WALK_SRC = "/characters/red-commander-directional-walk-v1.png";
const RED_CANNON_SRC = getOpticalAtlasUrl(RED_CANNON_OPTICAL_PROFILE);
const BLACK_PAWN_SRC = getOpticalAtlasUrl(BLACK_PAWN_OPTICAL_PROFILE);
const WALK_DIRECTION_ROW = { down: 0, up: 1, left: 2, right: 3 } as const;
const RED_COMMANDER_ACTION_ORIENTATION = redCommanderManifest.orientationContract.action;
const RED_COMMANDER_WALK_ORIENTATION = redCommanderManifest.orientationContract.walk;
const BLACK_PAWN_ACTION_ORIENTATION = blackPawnManifest.orientationContract.action;

const SCENARIOS: ReadonlyArray<{
  id: ScenarioId;
  label: string;
  title: string;
  detail: string;
  sideToMove: Side;
  pieces: Piece[];
}> = [
  {
    id: "compare",
    label: "三角色待機",
    title: "相鄰待機比較",
    detail: "紅炮、紅帥、黑卒站在連續三個交叉點，先看共同尺寸與腳底支撐。",
    sideToMove: "red",
    pieces: [
      { id: "red-cannon", side: "red", type: "cannon", position: { x: 3, y: 8 } },
      { id: "red-commander", side: "red", type: "commander", position: { x: 4, y: 8 } },
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 5, y: 8 } },
    ],
  },
  {
    id: "move",
    label: "紅帥走一步",
    title: "九宮內正交移動",
    detail: "先選紅帥，再按一格合法目標；方向 walk 使用既有 directional walk atlas，完成後回 action idle。",
    sideToMove: "red",
    pieces: [
      { id: "red-cannon", side: "red", type: "cannon", position: { x: 3, y: 9 } },
      { id: "red-commander", side: "red", type: "commander", position: { x: 4, y: 9 } },
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 5, y: 9 } },
    ],
  },
  {
    id: "capture",
    label: "紅帥吃黑卒",
    title: "紅帥攻擊與吃子",
    detail: "紅帥與黑卒相鄰；攻擊完成才移除目標，紅帥最後站到黑卒原本的交叉點。",
    sideToMove: "red",
    pieces: [
      { id: "red-cannon", side: "red", type: "cannon", position: { x: 3, y: 8 } },
      { id: "red-commander", side: "red", type: "commander", position: { x: 4, y: 8 } },
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 4, y: 7 } },
    ],
  },
  {
    id: "defeat",
    label: "黑卒吃紅帥",
    title: "被吃退場與 commit",
    detail: "切到黑方回合；黑卒合法向前吃帥，紅帥播放 defeat，完成後黑卒站到目標交叉點。",
    sideToMove: "black",
    pieces: [
      { id: "red-cannon", side: "red", type: "cannon", position: { x: 3, y: 8 } },
      { id: "red-commander", side: "red", type: "commander", position: { x: 4, y: 8 } },
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 4, y: 7 } },
    ],
  },
];

const SCENARIO_BY_ID = Object.fromEntries(SCENARIOS.map((scenario) => [scenario.id, scenario])) as Record<ScenarioId, typeof SCENARIOS[number]>;

function clonePosition(position: Position): Position {
  return {
    board: { ...position.board },
    sideToMove: position.sideToMove,
    pieces: position.pieces.map((piece) => ({ ...piece, position: { ...piece.position } })),
  };
}

function scenarioPosition(id: ScenarioId): Position {
  const scenario = SCENARIO_BY_ID[id];
  return clonePosition({ board: { width: 9, height: 10 }, sideToMove: scenario.sideToMove, pieces: scenario.pieces });
}

function samePoint(first: Point, second: Point) {
  return first.x === second.x && first.y === second.y;
}

function pointLabel(point: Point) {
  return `（${point.x},${point.y}）`;
}

function pieceLabel(piece: Piece | undefined) {
  if (!piece) return "未知棋子";
  return piece.id === "red-commander" ? "紅帥" : piece.id === "red-cannon" ? "紅炮" : "黑卒";
}

function actionLabel(action: Action, position: Position) {
  const actor = position.pieces.find((piece) => piece.id === action.actorId);
  return action.type === "capture"
    ? `${pieceLabel(actor)} 吃子 ${pointLabel(action.from)} → ${pointLabel(action.to)}`
    : `${pieceLabel(actor)} 移動 ${pointLabel(action.from)} → ${pointLabel(action.to)}`;
}

function easeInOut(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function lerpPoint(from: Point, to: Point, progress: number) {
  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
  };
}

function getBoardGeometry(width: number, height: number) {
  const boardWidth = Math.min(width * 0.88, height * 0.84 * (8 / 9));
  const cell = boardWidth / 8;
  const originX = (width - boardWidth) / 2;
  const originY = Math.max(22, (height - cell * 9) / 2 + 4);
  return {
    cell,
    originX,
    originY,
    pointToCanvas: (point: Point) => ({ x: originX + point.x * cell, y: originY + point.y * cell }),
  };
}

function drawRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawBoard(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const board = getBoardGeometry(width, height);
  const { cell, originX, originY } = board;
  const px = (x: number) => originX + x * cell;
  const py = (y: number) => originY + y * cell;
  ctx.save();
  ctx.shadowColor = "rgba(116, 66, 43, 0.2)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 11;
  drawRoundRect(ctx, originX - cell * 0.35, originY - cell * 0.35, cell * 8.7, cell * 9.7, cell * 0.26);
  ctx.fillStyle = "#f8cf91";
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = "rgba(125, 70, 47, 0.84)";
  ctx.lineWidth = Math.max(1.1, cell * 0.026);
  ctx.lineCap = "round";
  for (let y = 0; y < BOARD_ROWS; y += 1) {
    ctx.beginPath(); ctx.moveTo(px(0), py(y)); ctx.lineTo(px(8), py(y)); ctx.stroke();
  }
  for (let x = 0; x < BOARD_COLUMNS; x += 1) {
    ctx.beginPath(); ctx.moveTo(px(x), py(0)); ctx.lineTo(px(x), py(4)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px(x), py(5)); ctx.lineTo(px(x), py(9)); ctx.stroke();
  }
  for (const x of [0, 8]) {
    ctx.beginPath(); ctx.moveTo(px(x), py(4)); ctx.lineTo(px(x), py(5)); ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(px(3), py(0)); ctx.lineTo(px(5), py(2));
  ctx.moveTo(px(5), py(0)); ctx.lineTo(px(3), py(2));
  ctx.moveTo(px(3), py(7)); ctx.lineTo(px(5), py(9));
  ctx.moveTo(px(5), py(7)); ctx.lineTo(px(3), py(9));
  ctx.stroke();
  ctx.fillStyle = "rgba(125, 70, 47, 0.7)";
  [[1, 2], [7, 2], [1, 7], [7, 7], [2, 3], [4, 3], [6, 3], [2, 6], [4, 6], [6, 6]].forEach(([x, y]) => {
    ctx.beginPath(); ctx.arc(px(x), py(y), Math.max(1.4, cell * 0.045), 0, Math.PI * 2); ctx.fill();
  });
  ctx.restore();

  ctx.save();
  ctx.fillStyle = "rgba(125, 70, 47, 0.76)";
  ctx.font = `800 ${Math.max(14, cell * 0.34)}px Arial, 'PingFang TC', sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("楚 河", px(2.15), py(4.5)); ctx.fillText("漢 界", px(5.85), py(4.5));
  ctx.restore();
  return board;
}

function drawActionMarker(ctx: CanvasRenderingContext2D, action: Action, board: ReturnType<typeof getBoardGeometry>, active: boolean, now: number, reducedMotion: boolean) {
  const center = board.pointToCanvas(action.to);
  const pulse = reducedMotion ? 0.9 : 0.78 + Math.sin(now / 250) * 0.12;
  const capture = action.type === "capture";
  ctx.save();
  ctx.globalAlpha = active ? pulse : 0.24;
  ctx.fillStyle = capture ? "rgba(228, 88, 98, 0.28)" : "rgba(70, 170, 166, 0.24)";
  ctx.strokeStyle = capture ? "#d85865" : "#318985";
  ctx.lineWidth = Math.max(2, board.cell * 0.065);
  ctx.beginPath();
  if (capture) ctx.arc(center.x, center.y, board.cell * 0.38, 0, Math.PI * 2);
  else ctx.rect(center.x - board.cell * 0.27, center.y - board.cell * 0.27, board.cell * 0.54, board.cell * 0.54);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#fff8df";
  ctx.beginPath(); ctx.arc(center.x, center.y, board.cell * 0.09, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawAtlasSprite(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  point: Point,
  board: ReturnType<typeof getBoardGeometry>,
  profile: typeof RED_COMMANDER_OPTICAL_PROFILE,
  row: number,
  column: number,
  alpha: number,
  mirrorX: boolean,
  fallback: string,
  anchorOverride?: Point,
  rotationRad = 0,
) {
  const center = board.pointToCanvas(point);
  const frame = getOpticalFrame(profile, row, column);
  const size = board.cell * profile.recommendedRuntimeDisplayScale;
  const anchor = anchorOverride ?? frame.anchor;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(center.x, center.y);
  ctx.rotate(rotationRad);
  ctx.scale(mirrorX ? -1 : 1, 1);
  if (image?.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, column * CELL_SIZE, row * CELL_SIZE, CELL_SIZE, CELL_SIZE, -(anchor.x / CELL_SIZE) * size, -(anchor.y / CELL_SIZE) * size, size, size);
  } else {
    ctx.fillStyle = profile.characterId === "red-commander" ? "#df4f62" : profile.characterId === "red-cannon" ? "#df4f62" : "#34405d";
    ctx.font = `900 ${Math.max(15, board.cell * 0.44)}px Arial, 'PingFang TC', sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.fillText(fallback, 0, 0);
  }
  ctx.restore();
}

function drawCommander(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  walkImage: HTMLImageElement | null,
  point: Point,
  board: ReturnType<typeof getBoardGeometry>,
  row: number,
  column: number,
  mirrorX: boolean,
  alpha: number,
  useDirectionalWalk: boolean,
  facing: "left" | "right" | "up" | "down" = "down",
  renderTransform: { mirrorX: boolean; rotationRad: number; row?: number } = { mirrorX, rotationRad: 0 },
) {
  if (useDirectionalWalk) {
    const walkRow = renderTransform.row ?? WALK_DIRECTION_ROW[facing];
    const walkAnchors: Record<string, Point[]> = redCommanderWalkAnchors.frames;
    const anchor = walkAnchors[String(walkRow)][column];
    drawAtlasSprite(ctx, walkImage, point, board, RED_COMMANDER_OPTICAL_PROFILE, 1, column, alpha, renderTransform.mirrorX, "帥", anchor, renderTransform.rotationRad);
    return;
  }
  drawAtlasSprite(ctx, image, point, board, RED_COMMANDER_OPTICAL_PROFILE, row, column, alpha, renderTransform.mirrorX, "帥", undefined, renderTransform.rotationRad);
}

function drawCannon(ctx: CanvasRenderingContext2D, image: HTMLImageElement | null, point: Point, board: ReturnType<typeof getBoardGeometry>, column: number, alpha = 1) {
  drawAtlasSprite(ctx, image, point, board, RED_CANNON_OPTICAL_PROFILE, 0, column, alpha, false, "炮");
}

function drawPawn(ctx: CanvasRenderingContext2D, image: HTMLImageElement | null, point: Point, board: ReturnType<typeof getBoardGeometry>, row: number, column: number, mirrorX = false, alpha = 1, rotationRad = 0) {
  drawAtlasSprite(ctx, image, point, board, BLACK_PAWN_OPTICAL_PROFILE, row, column, alpha, mirrorX, "卒", undefined, rotationRad);
}

function drawStaticPiece(ctx: CanvasRenderingContext2D, piece: Piece, images: Record<string, HTMLImageElement | null>, board: ReturnType<typeof getBoardGeometry>, now: number) {
  const frame = Math.floor(now / 240) % 4;
  if (piece.type === "commander") drawCommander(ctx, images.commander, images.commanderWalk, piece.position, board, 0, frame, false, 1, false);
  else if (piece.type === "cannon") drawCannon(ctx, images.cannon, piece.position, board, 0);
  else drawPawn(ctx, images.pawn, piece.position, board, 0, frame);
}

export function CommanderPlayground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imagesRef = useRef<Record<string, HTMLImageElement | null>>({ commander: null, commanderWalk: null, cannon: null, pawn: null });
  const positionRef = useRef<Position>(scenarioPosition("compare"));
  const selectedPieceIdRef = useRef<string | null>(null);
  const actionsRef = useRef<Action[]>([]);
  const animationRef = useRef<AnimationState | null>(null);
  const renderRef = useRef<((now: number) => void) | null>(null);
  const startFrameLoopRef = useRef<(() => void) | null>(null);
  const reducedMotionRef = useRef(false);
  const phaseRef = useRef<"idle" | "animating" | "committed">("idle");
  const [scenarioId, setScenarioId] = useState<ScenarioId>("compare");
  const [position, setPosition] = useState<Position>(() => scenarioPosition("compare"));
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null);
  const [animation, setAnimation] = useState<AnimationState | null>(null);
  const [phase, setPhase] = useState<"idle" | "animating" | "committed">("idle");
  const [lastAction, setLastAction] = useState<Action | null>(null);
  const [lastCommand, setLastCommand] = useState<AnimationCommand | null>(null);
  const [result, setResult] = useState("先選擇一個情境；三個角色會共用同一個 9×10 棋盤 renderer。 ");
  const [assets, setAssets] = useState<Record<string, AssetState>>({ commander: "loading", commanderWalk: "loading", cannon: "loading", pawn: "loading" });

  const legalActions = useMemo(() => selectedPieceId ? getLegalActions(position, selectedPieceId) as Action[] : [], [position, selectedPieceId]);
  const selectedPiece = position.pieces.find((piece) => piece.id === selectedPieceId);
  const scenario = SCENARIO_BY_ID[scenarioId];
  const isComplete = phase === "committed";

  useEffect(() => {
    positionRef.current = position;
    selectedPieceIdRef.current = selectedPieceId;
    actionsRef.current = legalActions;
  }, [legalActions, position, selectedPieceId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      queueMicrotask(() => setAssets({ commander: "error", commanderWalk: "error", cannon: "error", pawn: "error" }));
      return undefined;
    }

    const sources = { commander: RED_COMMANDER_SRC, commanderWalk: RED_COMMANDER_WALK_SRC, cannon: RED_CANNON_SRC, pawn: BLACK_PAWN_SRC };
    let disposed = false;
    const loadedImages: Record<string, HTMLImageElement> = {};
    Object.entries(sources).forEach(([name, src]) => {
      const image = new Image();
      loadedImages[name] = image;
      imagesRef.current[name] = image;
      image.onload = () => {
        if (!disposed) {
          setAssets((current) => ({ ...current, [name]: "ready" }));
          renderRef.current?.(performance.now());
        }
      };
      image.onerror = () => { if (!disposed) setAssets((current) => ({ ...current, [name]: "error" })); };
      image.src = src;
    });

    let width = 1;
    let height = 1;
    let dpr = 1;
    let frameId: number | null = null;
    const stopFrameLoop = () => { if (frameId !== null) { window.cancelAnimationFrame(frameId); frameId = null; } };

    const commit = (active: AnimationState) => {
      animationRef.current = null;
      positionRef.current = active.nextPosition;
      selectedPieceIdRef.current = null;
      setPosition(active.nextPosition);
      setSelectedPieceId(null);
      setAnimation(null);
      phaseRef.current = "committed";
      setPhase("committed");
      if (active.command.capture?.targetType === "commander") setResult("被吃完成：紅帥 defeat 播放完畢，黑卒已站到（4,8）目標交叉點。可重設再驗證。");
      else if (active.command.capture) setResult("吃子完成：目標已在 commit 移除，攻擊者腳底落在目標交叉點；沒有常駐特效。");
      else setResult("移動完成：紅帥已回到 clean idle，腳底仍落在目的交叉點。");
    };

    const render = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const board = drawBoard(ctx, width, height);
      const active = animationRef.current;
      let progress = 0;
      if (active) {
        progress = Math.max(0, Math.min(1, (now - active.startedAt) / active.duration));
        if (progress >= 1) commit(active);
      }
      const currentPosition = positionRef.current;
      const currentActions = actionsRef.current;
      if (!active && selectedPieceIdRef.current) currentActions.forEach((action) => drawActionMarker(ctx, action, board, true, now, reducedMotionRef.current));

      const actorId = active?.command.actorId;
      const targetId = active?.command.capture?.targetId;
      for (const piece of currentPosition.pieces) {
        if (piece.id === actorId) continue;
        if (piece.id === targetId && active?.command.type === "capture") {
          const defeatProgress = Math.max(0, (progress - 0.48) / 0.52);
          const defeatFrame = Math.min(3, Math.floor(defeatProgress * 4));
          const fade = progress < 0.82 ? 1 : 1 - easeInOut((progress - 0.82) / 0.18);
          const targetTransform = resolveDirectionRender(active.command, piece.type === "commander" ? RED_COMMANDER_ACTION_ORIENTATION : BLACK_PAWN_ACTION_ORIENTATION);
          if (piece.type === "commander") drawCommander(ctx, imagesRef.current.commander, imagesRef.current.commanderWalk, piece.position, board, 3, defeatFrame, targetTransform.mirrorX, fade, false, "down", targetTransform);
          else if (piece.type === "pawn") drawPawn(ctx, imagesRef.current.pawn, piece.position, board, 3, defeatFrame, targetTransform.mirrorX, fade, targetTransform.rotationRad);
          else drawStaticPiece(ctx, piece, imagesRef.current, board, now);
        } else drawStaticPiece(ctx, piece, imagesRef.current, board, now);
      }

      if (active) {
        const actor = currentPosition.pieces.find((piece) => piece.id === active.command.actorId);
        if (actor) {
          const actorProgress = active.command.type === "move" ? easeInOut(progress) : progress < 0.42 ? 0 : easeInOut((progress - 0.42) / 0.58);
          const actorPoint = lerpPoint(active.command.from, active.command.to, actorProgress);
          const column = Math.min(3, Math.floor(progress * 4));
          if (actor.type === "commander") {
            const transform = resolveDirectionRender(active.command, active.command.type === "move" ? RED_COMMANDER_WALK_ORIENTATION : RED_COMMANDER_ACTION_ORIENTATION);
            if (active.command.type === "move") drawCommander(ctx, imagesRef.current.commander, imagesRef.current.commanderWalk, actorPoint, board, 1, column, transform.mirrorX, 1, true, transform.facing, transform);
            else drawCommander(ctx, imagesRef.current.commander, imagesRef.current.commanderWalk, actorPoint, board, 2, column, transform.mirrorX, 1, false, transform.facing, transform);
          } else if (actor.type === "pawn") {
            const transform = resolveDirectionRender(active.command, BLACK_PAWN_ACTION_ORIENTATION);
            drawPawn(ctx, imagesRef.current.pawn, actorPoint, board, active.command.type === "move" ? 1 : 2, column, transform.mirrorX, 1, transform.rotationRad);
          } else drawCannon(ctx, imagesRef.current.cannon, actorPoint, board, 0);
        }
      }
      if (active) {
        if (animationRef.current) frameId = window.requestAnimationFrame(render);
        else stopFrameLoop();
      } else stopFrameLoop();
    };
    renderRef.current = render;
    const resize = () => {
      const rect = stage.getBoundingClientRect();
      width = Math.max(1, rect.width); height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); render(performance.now());
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);
    reducedMotionRef.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    startFrameLoopRef.current = () => { if (frameId === null) frameId = window.requestAnimationFrame(render); };
    resize();
    return () => {
      disposed = true; stopFrameLoop(); resizeObserver.disconnect(); renderRef.current = null; startFrameLoopRef.current = null;
      Object.values(loadedImages).forEach((image) => { image.onload = null; image.onerror = null; });
      imagesRef.current = { commander: null, commanderWalk: null, cannon: null, pawn: null };
    };
  }, []);

  const selectPiece = (pieceId: string) => {
    if (animationRef.current || isComplete) return;
    const piece = positionRef.current.pieces.find((candidate) => candidate.id === pieceId);
    if (!piece || piece.side !== positionRef.current.sideToMove || (piece.type !== "commander" && piece.type !== "pawn")) {
      setResult("目前只能選擇輪到行動的一方紅帥或黑卒；紅炮在此切片只作相鄰尺寸比較。");
      return;
    }
    selectedPieceIdRef.current = pieceId;
    setSelectedPieceId(pieceId);
    setResult(`${pieceLabel(piece)} 已選取；合法目標由 domain rules 亮出。`);
    queueMicrotask(() => renderRef.current?.(performance.now()));
  };

  const triggerAction = (action: Action) => {
    if (animationRef.current || isComplete) return;
    let transition: Transition;
    try { transition = applyAction(positionRef.current, action) as Transition; }
    catch { setResult("這個 Action 已不屬於目前局面，domain seam 安全地拒絕執行。"); return; }
    const active: AnimationState = {
      action,
      command: transition.animationCommand,
      nextPosition: transition.position,
      startedAt: performance.now(),
      duration: reducedMotionRef.current ? 1 : action.type === "capture" ? 1180 : 760,
    };
    animationRef.current = active;
    phaseRef.current = "animating";
    setAnimation(active); setLastAction(action); setLastCommand(active.command); setPhase("animating");
    setResult(action.type === "capture" ? `${pieceLabel(positionRef.current.pieces.find((piece) => piece.id === action.actorId))} 已進入 attack/defeat 時序；commit 前保留目標。` : "紅帥正在用既有 directional walk atlas 走向合法九宮落點。");
    startFrameLoopRef.current?.();
  };

  const reset = () => {
    if (animationRef.current) return;
    const nextPosition = scenarioPosition(scenarioId);
    positionRef.current = nextPosition; selectedPieceIdRef.current = null; animationRef.current = null; phaseRef.current = "idle";
    setPosition(nextPosition); setSelectedPieceId(null); setAnimation(null); setPhase("idle"); setLastAction(null); setLastCommand(null);
    setResult("已重設；請選擇輪到行動的一方棋子，再從合法目標開始。");
    renderRef.current?.(performance.now());
  };

  const changeScenario = (nextScenario: ScenarioId) => {
    if (animationRef.current) return;
    setScenarioId(nextScenario);
    const nextPosition = scenarioPosition(nextScenario);
    positionRef.current = nextPosition; selectedPieceIdRef.current = null; phaseRef.current = "idle";
    setPosition(nextPosition); setSelectedPieceId(null); setAnimation(null); setPhase("idle"); setLastAction(null); setLastCommand(null);
    setResult(`${SCENARIO_BY_ID[nextScenario].title}：${SCENARIO_BY_ID[nextScenario].detail}`);
    queueMicrotask(() => renderRef.current?.(performance.now()));
  };

  const handleCanvasClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (animationRef.current || isComplete) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const board = getBoardGeometry(rect.width, rect.height);
    const raw = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const point = { x: Math.round((raw.x - board.originX) / board.cell), y: Math.round((raw.y - board.originY) / board.cell) };
    if (point.x < 0 || point.x >= BOARD_COLUMNS || point.y < 0 || point.y >= BOARD_ROWS) { setResult("請點擊棋盤交叉點；棋盤外不會改變局面。"); return; }
    const center = board.pointToCanvas(point);
    if (Math.hypot(raw.x - center.x, raw.y - center.y) > board.cell * 0.42) { setResult("請點擊棋盤交叉點；這個位置不是有效落點。"); return; }
    const clickedPiece = positionRef.current.pieces.find((piece) => samePoint(piece.position, point));
    if (!selectedPieceIdRef.current) {
      if (clickedPiece) selectPiece(clickedPiece.id);
      else setResult("請先點擊目前輪到的一方紅帥或黑卒，棋盤會顯示 domain 合法目標。");
      return;
    }
    const action = actionsRef.current.find((candidate) => samePoint(candidate.to, point));
    if (action) triggerAction(action);
    else if (clickedPiece?.id === selectedPieceIdRef.current) selectPiece(clickedPiece.id);
    else setResult(explainAction(positionRef.current, selectedPieceIdRef.current, point));
  };

  const assetError = Object.values(assets).some((state) => state === "error");
  const assetLoading = Object.values(assets).some((state) => state === "loading");
  const currentStatus = isComplete ? "本情境已 commit" : animation ? "動畫進行中" : selectedPiece ? `${pieceLabel(selectedPiece)} 已選取` : "等待選擇";

  return (
    <main className="commander-app commander-playground-app" aria-label="紅帥三角色實戰與驗證">
      <header className="commander-topbar">
        <div className="brand-lockup"><span className="brand-mark">帥</span><div><span className="brand-kicker">CHIBI XIANGQI · COMMANDER VERTICAL SLICE</span><h1>紅帥三角色實戰</h1></div></div>
        <div className="topbar-status"><span className="status-dot" />規則、動畫、腳底 anchor 同一入口</div>
      </header>
      <div className="commander-layout commander-playground-layout">
        <section className="commander-stage-card commander-playground-stage" aria-label="紅帥、紅炮、黑卒共用的 9×10 中國象棋棋盤">
          <div className="stage-heading"><div><span className="panel-kicker">PUBLIC SEAM · {phase === "committed" ? "COMMITTED" : "INTERACTIVE"}</span><h2>{scenario.title}</h2></div><span className="stage-chip">9×10 交叉線</span></div>
          <div ref={stageRef} className="commander-canvas-wrap commander-playground-canvas-wrap">
            <canvas ref={canvasRef} className="commander-canvas commander-playground-canvas" aria-label="可操作紅帥與黑卒、顯示合法目標的 9×10 棋盤" onClick={handleCanvasClick} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); const piece = positionRef.current.pieces.find((candidate) => candidate.side === positionRef.current.sideToMove && (candidate.type === "commander" || candidate.type === "pawn")); if (piece) selectPiece(piece.id); } }} />
            {assetLoading ? <div className="asset-message">載入紅帥 4×4 action、directional walk、紅炮與黑卒正式資產…</div> : null}
            {assetError ? <div className="asset-message is-error">正式角色資產載入失敗，仍保留 domain 規則 controls；沒有替換 PNG。</div> : null}
            <div className="layer-note commander-layer-note"><span>✦</span>{animation ? (animation.command.type === "capture" ? "attack → defeat → commit" : "directional walk → clean idle") : "formal idle · semantic foot-contact anchors"}</div>
          </div>
          <div className="stage-footer"><span><i className="legend-dot legend-teal" />方框：合法 move</span><span><i className="legend-dot legend-red" />圓環：合法 capture</span><span>三角色腳底落在交叉點</span></div>
        </section>
        <aside className="commander-panel commander-playground-panel">
          <span className="panel-kicker">RULES → ACTION → ANIMATION → COMMIT</span>
          <h2>先驗證紅帥，再擴充棋子。</h2>
          <p className="panel-copy">這是同一個棋盤 renderer 的四個可重設情境：相鄰待機、紅帥走一步、紅帥吃卒、黑卒合法吃帥。所有合法目標與 commit 結果都由 domain public seam 產生。</p>
          <div className="commander-scenario-list" role="group" aria-label="紅帥驗證情境">
            {SCENARIOS.map((item) => <button key={item.id} type="button" className={`commander-scenario-button ${scenarioId === item.id ? "is-active" : ""}`} aria-pressed={scenarioId === item.id} onClick={() => changeScenario(item.id)} disabled={Boolean(animation)}><strong>{item.label}</strong><small>{item.detail}</small></button>)}
          </div>
          <div className="commander-control-row"><button type="button" className="chess-action primary" onClick={() => { const piece = positionRef.current.pieces.find((candidate) => candidate.side === positionRef.current.sideToMove && (candidate.type === "commander" || candidate.type === "pawn")); if (piece) selectPiece(piece.id); }} disabled={Boolean(animation) || isComplete}>{selectedPiece ? `${pieceLabel(selectedPiece)} 已選取` : `選取${position.sideToMove === "red" ? "紅帥" : "黑卒"}`}</button><button type="button" className="chess-reset" onClick={reset} disabled={Boolean(animation)}>重設</button></div>
          <div className="cannon-status-card commander-status-card" aria-live="polite">
            <div><span>情境</span><strong>{scenario.title}</strong></div>
            <div><span>目前回合</span><strong>{position.sideToMove === "red" ? "紅方" : "黑方"} · {currentStatus}</strong></div>
            <div><span>合法行動</span><strong>{legalActions.filter((action) => action.type === "move").length} move ／ {legalActions.filter((action) => action.type === "capture").length} capture</strong></div>
            <div><span>目前 Action</span><strong>{lastAction ? actionLabel(lastAction, position) : "尚未執行"}</strong></div>
            <div><span>AnimationCommand</span><strong>{lastCommand ? `${lastCommand.type} · ${lastCommand.direction.facing}` : "尚未產生"}</strong></div>
            <div><span>結果</span><strong className={isComplete ? "is-valid" : ""}>{result}</strong></div>
          </div>
          <div className="cannon-action-block commander-action-block">
            <div className="motion-label"><span>鍵盤／無障礙合法 action list</span><span className="motion-current">{isComplete ? "已完成" : selectedPiece ? "可操作" : "先選棋子"}</span></div>
            {!selectedPiece ? <p className="cannon-empty-actions">按情境中的「選取」或點擊棋盤上的目前回合棋子，這裡會列出 domain 合法目標。</p> : legalActions.length === 0 ? <p className="cannon-empty-actions">目前沒有合法行動；請重設或切換情境。</p> : <div className="cannon-action-list" role="list" aria-label={`${pieceLabel(selectedPiece)} 合法 action 列表`}>
              {legalActions.map((action) => <button key={`${action.type}-${action.to.x}-${action.to.y}`} type="button" role="listitem" className={`cannon-action-button ${action.type === "capture" ? "is-capture" : "is-move"}`} onClick={() => triggerAction(action)} disabled={Boolean(animation) || isComplete}><span>{action.type === "capture" ? "✦" : "＋"}</span><strong>{action.type === "capture" ? "合法吃子" : "正交移動"}</strong><small>{pointLabel(action.from)} → {pointLabel(action.to)}{action.type === "capture" ? " · commit 後移除目標" : " · 九宮／卒步法通過"}</small></button>)}
            </div>}
          </div>
          <div className="feature-list cannon-feature-list">
            <div><span className="feature-icon">🏯</span><div><strong>紅帥九宮</strong><small>只准 x=3..5、y=7..9 內一格正交，不能吃己方。</small></div></div>
            <div><span className="feature-icon">⚔️</span><div><strong>四行 action atlas</strong><small>idle／walk／attack／defeat 共用 generated role scale 與逐幀 foot-contact anchor。</small></div></div>
            <div><span className="feature-icon">🧭</span><div><strong>方向能力誠實呈現</strong><small>移動使用現有 directional walk rows；完成後回乾淨 idle，無常駐 VFX。</small></div></div>
          </div>
          <p className="panel-note">紅炮與黑卒既有可玩炮局保留在「可玩炮局」頁籤；此頁只把紅帥正式接上同一棋盤。</p>
        </aside>
      </div>
    </main>
  );
}
