"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import redCannonManifest from "../../character-assets/manifests/red-cannon.json" with { type: "json" };
import { applyAction, getLegalActions } from "../domain/cannonGameEngine.js";
import { resolveDirectionRender } from "../domain/directionRenderContract.js";
import {
  BLACK_PAWN_OPTICAL_PROFILE,
  getOpticalAtlasUrl,
  getOpticalFrame,
  RED_CANNON_OPTICAL_PROFILE,
} from "./opticalCharacterProfiles.js";
import {
  getRedCannonActionFrame,
  getRedCannonFacing,
} from "./redCannonRenderContract.js";
import {
  getRocketArcPoint,
  getLinearTravelPoint,
} from "./rocketCannonTrajectory.js";

type Point = { x: number; y: number };
type Side = "red" | "black";
type PieceType = "cannon" | "pawn";
type Piece = { id: string; side: Side; type: PieceType; position: Point };
type Position = { board: { width: 9; height: 10 }; sideToMove: Side; pieces: Piece[] };
type MoveAction = { actorId: string; from: Point; to: Point; type: "move" };
type CaptureAction = {
  actorId: string;
  from: Point;
  to: Point;
  type: "capture";
  targetId: string;
  screenPieceIds: string[];
};
type Action = MoveAction | CaptureAction;
type Direction = {
  axis: "row" | "column";
  dx: number;
  dy: number;
  facing: "left" | "right" | "up" | "down";
  mirrorX: boolean;
  angle: number;
};
type AnimationCommand = {
  type: "move" | "rocket-capture";
  actorId: string;
  from: Point;
  to: Point;
  direction: Direction;
  capture: { targetId: string; screenPieceIds: string[] } | null;
};
type Transition = { position: Position; animationCommand: AnimationCommand };
type AnimationState = {
  action: Action;
  command: AnimationCommand;
  nextPosition: Position;
  startedAt: number;
  duration: number;
};
type AssetState = "loading" | "ready" | "error";
type CapturePhase = "aim/fire" | "rotate/ignite" | "rocket-flight" | "landing";

const BOARD_COLUMNS = 9;
const BOARD_ROWS = 10;
const RED_CANNON_SRC = getOpticalAtlasUrl(RED_CANNON_OPTICAL_PROFILE);
const BLACK_PAWN_SRC = getOpticalAtlasUrl(BLACK_PAWN_OPTICAL_PROFILE);
const BLACK_PAWN_FRAME = getOpticalFrame(BLACK_PAWN_OPTICAL_PROFILE, 0, 0);
const RED_CANNON_ACTION_ORIENTATION = redCannonManifest.orientationContract.action;
const RED_CANNON_WALK_ORIENTATION = redCannonManifest.orientationContract.walk;

const INITIAL_POSITION: Position = {
  board: { width: 9, height: 10 },
  sideToMove: "red",
  pieces: [
    { id: "red-cannon", side: "red", type: "cannon", position: { x: 4, y: 7 } },
    { id: "left-screen", side: "black", type: "pawn", position: { x: 3, y: 7 } },
    { id: "left-target", side: "black", type: "pawn", position: { x: 1, y: 7 } },
    { id: "right-screen", side: "black", type: "pawn", position: { x: 5, y: 7 } },
    { id: "right-target", side: "black", type: "pawn", position: { x: 7, y: 7 } },
  ],
};

function clonePosition(position: Position): Position {
  return {
    board: { ...position.board },
    sideToMove: position.sideToMove,
    pieces: position.pieces.map((piece) => ({ ...piece, position: { ...piece.position } })),
  };
}

function samePoint(first: Point, second: Point) {
  return first.x === second.x && first.y === second.y;
}

function pointLabel(point: Point) {
  return `（${point.x},${point.y}）`;
}

function actionLabel(action: Action) {
  return action.type === "capture"
    ? `火箭炮吃子 ${pointLabel(action.from)} → ${pointLabel(action.to)}`
    : `一般移動 ${pointLabel(action.from)} → ${pointLabel(action.to)}`;
}

function getBoardGeometry(width: number, height: number) {
  const boardWidth = Math.min(width * 0.88, height * 0.84 * (8 / 9));
  const cell = boardWidth / 8;
  const boardHeight = cell * 9;
  const originX = (width - boardWidth) / 2;
  const originY = Math.max(22, (height - boardHeight) / 2 + 4);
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
    ctx.beginPath();
    ctx.moveTo(px(0), py(y));
    ctx.lineTo(px(8), py(y));
    ctx.stroke();
  }
  for (let x = 0; x < BOARD_COLUMNS; x += 1) {
    ctx.beginPath();
    ctx.moveTo(px(x), py(0));
    ctx.lineTo(px(x), py(4));
    ctx.moveTo(px(x), py(5));
    ctx.lineTo(px(x), py(9));
    ctx.stroke();
  }
  for (const x of [0, 8]) {
    ctx.beginPath();
    ctx.moveTo(px(x), py(4));
    ctx.lineTo(px(x), py(5));
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(px(3), py(0)); ctx.lineTo(px(5), py(2));
  ctx.moveTo(px(5), py(0)); ctx.lineTo(px(3), py(2));
  ctx.moveTo(px(3), py(7)); ctx.lineTo(px(5), py(9));
  ctx.moveTo(px(5), py(7)); ctx.lineTo(px(3), py(9));
  ctx.stroke();
  ctx.fillStyle = "rgba(125, 70, 47, 0.7)";
  [[1, 2], [7, 2], [1, 7], [7, 7], [2, 3], [4, 3], [6, 3], [2, 6], [4, 6], [6, 6]].forEach(([x, y]) => {
    ctx.beginPath();
    ctx.arc(px(x), py(y), Math.max(1.4, cell * 0.045), 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();

  ctx.save();
  ctx.fillStyle = "rgba(125, 70, 47, 0.76)";
  ctx.font = `800 ${Math.max(14, cell * 0.34)}px Arial, 'PingFang TC', sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("楚 河", px(2.15), py(4.5));
  ctx.fillText("漢 界", px(5.85), py(4.5));
  ctx.restore();
  return board;
}

function drawActionMarker(ctx: CanvasRenderingContext2D, action: Action, board: ReturnType<typeof getBoardGeometry>, active: boolean, now: number, reducedMotion: boolean) {
  const center = board.pointToCanvas(action.to);
  const pulse = reducedMotion ? 0.92 : 0.8 + Math.sin(now / 240) * 0.12;
  const isCapture = action.type === "capture";
  ctx.save();
  ctx.globalAlpha = active ? pulse : 0.35;
  ctx.fillStyle = isCapture ? "rgba(228, 88, 98, 0.28)" : "rgba(70, 170, 166, 0.24)";
  ctx.strokeStyle = isCapture ? "#d85865" : "#318985";
  ctx.lineWidth = Math.max(2, board.cell * 0.065);
  ctx.beginPath();
  if (isCapture) {
    ctx.arc(center.x, center.y, board.cell * 0.38, 0, Math.PI * 2);
  } else {
    ctx.rect(center.x - board.cell * 0.27, center.y - board.cell * 0.27, board.cell * 0.54, board.cell * 0.54);
  }
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fff8df";
  ctx.beginPath();
  ctx.arc(center.x, center.y, board.cell * 0.09, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBlackPawn(ctx: CanvasRenderingContext2D, image: HTMLImageElement | null, point: Point, board: ReturnType<typeof getBoardGeometry>, alpha = 1) {
  const center = board.pointToCanvas(point);
  const size = board.cell * BLACK_PAWN_OPTICAL_PROFILE.recommendedRuntimeDisplayScale;
  const x = center.x - (BLACK_PAWN_FRAME.anchor.x / BLACK_PAWN_OPTICAL_PROFILE.cell.width) * size;
  const y = center.y - (BLACK_PAWN_FRAME.anchor.y / BLACK_PAWN_OPTICAL_PROFILE.cell.height) * size;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (image?.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, 0, 0, BLACK_PAWN_OPTICAL_PROFILE.cell.width, BLACK_PAWN_OPTICAL_PROFILE.cell.height, x, y, size, size);
  } else {
    ctx.fillStyle = "#34405d";
    ctx.font = `900 ${Math.max(15, board.cell * 0.44)}px Arial, 'PingFang TC', sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("卒", center.x, center.y - board.cell * 0.1);
  }
  ctx.restore();
}

function drawCleanCannonFallback(ctx: CanvasRenderingContext2D, board: ReturnType<typeof getBoardGeometry>) {
  ctx.fillStyle = "#df4f62";
  ctx.strokeStyle = "#fff4dc";
  ctx.lineWidth = Math.max(2, board.cell * 0.08);
  ctx.beginPath();
  ctx.arc(0, -board.cell * 0.6, board.cell * 0.44, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fff4dc";
  ctx.font = `900 ${Math.max(15, board.cell * 0.4)}px Arial, 'PingFang TC', sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("炮", 0, -board.cell * 0.6);
}

function drawRedCannonFrame(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  point: Point,
  board: ReturnType<typeof getBoardGeometry>,
  frame: { row: number; column: number },
  transform: { mirrorX: boolean; rotationRad: number } = { mirrorX: false, rotationRad: 0 },
  alpha = 1,
) {
  const center = board.pointToCanvas(point);
  const opticalFrame = getOpticalFrame(RED_CANNON_OPTICAL_PROFILE, frame.row, frame.column);
  const anchor = opticalFrame.anchor;
  const size = board.cell * RED_CANNON_OPTICAL_PROFILE.recommendedRuntimeDisplayScale;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(center.x, center.y);
  ctx.rotate(transform.rotationRad);
  ctx.scale(transform.mirrorX ? -1 : 1, 1);
  if (image?.complete && image.naturalWidth > 0) {
    ctx.drawImage(
      image,
      frame.column * RED_CANNON_OPTICAL_PROFILE.cell.width,
      frame.row * RED_CANNON_OPTICAL_PROFILE.cell.height,
      RED_CANNON_OPTICAL_PROFILE.cell.width,
      RED_CANNON_OPTICAL_PROFILE.cell.height,
      -(anchor.x / RED_CANNON_OPTICAL_PROFILE.cell.width) * size,
      -(anchor.y / RED_CANNON_OPTICAL_PROFILE.cell.height) * size,
      size,
      size,
    );
  } else {
    drawCleanCannonFallback(ctx, board);
  }
  ctx.restore();
}

function getCapturePhase(progress: number): { phase: CapturePhase; pose: number; localProgress: number } {
  if (progress < 0.15) return { phase: "aim/fire", pose: 0, localProgress: progress / 0.15 };
  if (progress < 0.3) return { phase: "rotate/ignite", pose: 1, localProgress: (progress - 0.15) / 0.15 };
  if (progress < 0.83) return { phase: "rocket-flight", pose: 2, localProgress: (progress - 0.3) / 0.53 };
  return { phase: "landing", pose: 3, localProgress: (progress - 0.83) / 0.17 };
}

export function CannonPlayground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const redCannonImageRef = useRef<HTMLImageElement | null>(null);
  const pawnImageRef = useRef<HTMLImageElement | null>(null);
  const positionRef = useRef<Position>(clonePosition(INITIAL_POSITION));
  const selectedPieceIdRef = useRef<string | null>(null);
  const actionsRef = useRef<Action[]>([]);
  const animationRef = useRef<AnimationState | null>(null);
  const renderRef = useRef<((now: number) => void) | null>(null);
  const startFrameLoopRef = useRef<(() => void) | null>(null);
  const reducedMotionRef = useRef(false);
  const [position, setPosition] = useState<Position>(() => clonePosition(INITIAL_POSITION));
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null);
  const [animation, setAnimation] = useState<AnimationState | null>(null);
  const [phase, setPhase] = useState<"idle" | "move-step" | CapturePhase | "committed">("idle");
  const [lastAction, setLastAction] = useState<Action | null>(null);
  const [lastCommand, setLastCommand] = useState<AnimationCommand | null>(null);
  const [result, setResult] = useState("先點選紅炮，棋盤會顯示所有合法落點。");
  const [assets, setAssets] = useState<{ cannon: AssetState; pawn: AssetState }>({ cannon: "loading", pawn: "loading" });

  const legalActions = useMemo(
    () => selectedPieceId ? getLegalActions(position, selectedPieceId) as Action[] : [],
    [position, selectedPieceId],
  );
  const moveActions = legalActions.filter((action) => action.type === "move");
  const captureActions = legalActions.filter((action) => action.type === "capture");
  const isComplete = lastAction !== null && position.sideToMove === "black";

  useEffect(() => {
    positionRef.current = position;
    selectedPieceIdRef.current = selectedPieceId;
    actionsRef.current = legalActions;
  }, [legalActions, position, selectedPieceId]);

  const commitAnimation = (active: AnimationState) => {
    animationRef.current = null;
    positionRef.current = active.nextPosition;
    selectedPieceIdRef.current = null;
    setPosition(active.nextPosition);
    setSelectedPieceId(null);
    setAnimation(null);
    setPhase("committed");
    setLastAction(active.action);
    setLastCommand(active.command);
    if (active.command.type === "rocket-capture" && active.command.capture) {
      setResult(`吃子完成：只移除目標 ${active.command.capture.targetId}；中間棋子（本步作為炮架）${active.command.capture.screenPieceIds.join("、")} 留在原位。`);
    } else {
      setResult("一般移動完成；本回合完成，請重設後再開始下一個炮局。");
    }
  };

  const triggerAction = (action: Action) => {
    if (animationRef.current || isComplete) return;
    let transition: Transition;
    try {
      transition = applyAction(positionRef.current, action) as Transition;
    } catch {
      setResult("這個 Action 已不屬於目前局面，安全地拒絕執行。");
      return;
    }
    const active: AnimationState = {
      action,
      command: transition.animationCommand,
      nextPosition: transition.position,
      startedAt: performance.now(),
      duration: reducedMotionRef.current ? 1 : action.type === "capture" ? 1450 : 430,
    };
    animationRef.current = active;
    setAnimation(active);
    setLastAction(action);
    setLastCommand(active.command);
    setPhase(action.type === "capture" ? "aim/fire" : "move-step");
    setResult(action.type === "capture" ? "AnimationCommand 已接手：紅炮正在依方向與軌跡飛行。" : "一般移動使用 deterministic 落點提示；尚無正式紅炮 directional walk atlas。");
    startFrameLoopRef.current?.();
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      queueMicrotask(() => setAssets({ cannon: "error", pawn: "error" }));
      return undefined;
    }
    const redCannonImage = new Image();
    const pawnImage = new Image();
    redCannonImageRef.current = redCannonImage;
    pawnImageRef.current = pawnImage;
    let disposed = false;
    const markAsset = (name: "cannon" | "pawn", state: AssetState) => {
      if (!disposed) {
        setAssets((current) => ({ ...current, [name]: state }));
        renderRef.current?.(performance.now());
      }
    };
    redCannonImage.onload = () => markAsset("cannon", "ready");
    pawnImage.onload = () => markAsset("pawn", "ready");
    redCannonImage.onerror = () => markAsset("cannon", "error");
    pawnImage.onerror = () => markAsset("pawn", "error");
    redCannonImage.src = RED_CANNON_SRC;
    pawnImage.src = BLACK_PAWN_SRC;

    let width = 1;
    let height = 1;
    let dpr = 1;
    let frameId: number | null = null;
    const stopFrameLoop = () => {
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
        frameId = null;
      }
    };
    const render = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const board = drawBoard(ctx, width, height);
      const active = animationRef.current;
      let progress = 0;
      if (active) {
        progress = Math.max(0, Math.min(1, (now - active.startedAt) / active.duration));
        if (progress >= 1) {
          commitAnimation(active);
        }
      }
      const currentPosition = positionRef.current;
      const selected = selectedPieceIdRef.current;
      const currentActions = actionsRef.current;
      const currentAnimation = animationRef.current;
      if (!currentAnimation && selected) {
        currentActions.forEach((action) => drawActionMarker(ctx, action, board, true, now, reducedMotionRef.current));
      }
      const actorId = currentAnimation?.command.actorId;
      const targetId = currentAnimation?.command.capture?.targetId;
      const pieces = currentPosition.pieces;
      for (const piece of pieces) {
        if (piece.id === actorId) continue;
        if (piece.id === targetId && currentAnimation?.command.type === "rocket-capture") {
          const fade = progress > 0.7 ? Math.max(0.22, 1 - ((progress - 0.7) / 0.3) * 0.78) : 1;
          drawBlackPawn(ctx, pawnImageRef.current, piece.position, board, fade);
        } else if (piece.type === "pawn") {
          drawBlackPawn(ctx, pawnImageRef.current, piece.position, board);
        }
      }
      if (currentAnimation?.command.type === "rocket-capture") {
        const capturePhase = getCapturePhase(progress);
        const command = currentAnimation.command;
          const facing = resolveDirectionRender(command, RED_CANNON_ACTION_ORIENTATION);
          getRedCannonFacing(command.direction);
        const attackFrame = getRedCannonActionFrame("attack", (capturePhase.pose + 0.1) / 4);
        if (capturePhase.phase === "rocket-flight") {
          const flightPoint = getRocketArcPoint(command.from, command.to, capturePhase.localProgress);
          // The accepted attack strip already encodes a left-facing body and
          // flame. Keep the feet horizontal during the arc; AnimationCommand
          // still owns the path and the sole source-space mirror decision.
          drawRedCannonFrame(ctx, redCannonImageRef.current, flightPoint, board, attackFrame, facing, 1);
        } else if (capturePhase.phase === "landing") {
          drawRedCannonFrame(ctx, redCannonImageRef.current, command.to, board, attackFrame, facing, 1);
        } else {
          drawRedCannonFrame(ctx, redCannonImageRef.current, command.from, board, attackFrame, facing, 1);
          if (capturePhase.phase === "aim/fire") drawActionMarker(ctx, currentAnimation.action, board, true, now, reducedMotionRef.current);
        }
      } else if (currentAnimation?.command.type === "move") {
        const command = currentAnimation.command;
        const facing = resolveDirectionRender(command, RED_CANNON_WALK_ORIENTATION);
        getRedCannonFacing(command.direction);
        const walkFrame = getRedCannonActionFrame("walk", progress);
        drawRedCannonFrame(
          ctx,
          redCannonImageRef.current,
          getLinearTravelPoint(command.from, command.to, progress),
          board,
          walkFrame,
          facing,
          1,
        );
      } else {
        const cannon = currentPosition.pieces.find((piece) => piece.type === "cannon");
        if (cannon) {
          const idleFrame = getRedCannonActionFrame("idle", (now / 1000 * 4.17) % 1);
          drawRedCannonFrame(ctx, redCannonImageRef.current, cannon.position, board, idleFrame);
        }
      }
      if (currentAnimation) {
        if (animationRef.current) frameId = window.requestAnimationFrame(render);
        else stopFrameLoop();
      } else {
        stopFrameLoop();
      }
    };
    renderRef.current = render;
    const resize = () => {
      const rect = stage.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      render(performance.now());
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);
    reducedMotionRef.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    startFrameLoopRef.current = () => {
      if (frameId === null) frameId = window.requestAnimationFrame(render);
    };
    resize();
    return () => {
      disposed = true;
      stopFrameLoop();
      resizeObserver.disconnect();
      renderRef.current = null;
      startFrameLoopRef.current = null;
      redCannonImage.onload = null;
      redCannonImage.onerror = null;
      pawnImage.onload = null;
      pawnImage.onerror = null;
      redCannonImageRef.current = null;
      pawnImageRef.current = null;
    };
  }, []);

  const selectCannon = () => {
    if (animationRef.current || isComplete) return;
    selectedPieceIdRef.current = "red-cannon";
    setSelectedPieceId("red-cannon");
    setPhase("idle");
    setResult("已選中紅炮；綠色方框是一般移動，珊瑚色圓環是火箭炮吃子。");
    renderRef.current?.(performance.now());
  };

  const reset = () => {
    if (animationRef.current) return;
    const nextPosition = clonePosition(INITIAL_POSITION);
    positionRef.current = nextPosition;
    selectedPieceIdRef.current = null;
    setPosition(nextPosition);
    setSelectedPieceId(null);
    setAnimation(null);
    setPhase("idle");
    setLastAction(null);
    setLastCommand(null);
    setResult("先點選紅炮，棋盤會顯示所有合法落點。");
    renderRef.current?.(performance.now());
  };

  const handleCanvasClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (animationRef.current || isComplete) return;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const rect = canvas.getBoundingClientRect();
    const board = getBoardGeometry(rect.width, rect.height);
    const raw = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const point = { x: Math.round((raw.x - board.originX) / board.cell), y: Math.round((raw.y - board.originY) / board.cell) };
    if (point.x < 0 || point.x >= BOARD_COLUMNS || point.y < 0 || point.y >= BOARD_ROWS) {
      setResult("請點擊棋盤交叉點；棋盤外不會改變局面。");
      return;
    }
    const center = board.pointToCanvas(point);
    if (Math.hypot(raw.x - center.x, raw.y - center.y) > board.cell * 0.42) {
      setResult("請點擊棋盤交叉點；這個位置不是有效落點。");
      return;
    }
    const clickedPiece = positionRef.current.pieces.find((piece) => samePoint(piece.position, point));
    if (!selectedPieceIdRef.current) {
      if (clickedPiece?.id === "red-cannon") selectCannon();
      else setResult("請先點選紅炮；黑卒是中間棋子或目標，不可先選。");
      return;
    }
    const action = actionsRef.current.find((candidate) => samePoint(candidate.to, point));
    if (action) {
      triggerAction(action);
    } else if (clickedPiece?.id === "red-cannon") {
      selectCannon();
    } else if (clickedPiece) {
      setResult("這個交叉點已有棋子；炮不能停在被占用的點，只有合法敵方目標才可吃。");
    } else {
      setResult("非法落點：炮只能同行或同列，且一般移動不能跳過棋子；吃子需要恰好一枚中間棋子（本步作為炮架）。");
    }
  };

  const selectedLabel = selectedPieceId === "red-cannon" ? "紅炮（red-cannon）" : "尚未選取";
  const actionList = [...moveActions, ...captureActions];
  const assetError = assets.cannon === "error" || assets.pawn === "error";

  return (
    <main className="commander-app cannon-playground-app" aria-label="可玩炮局規則與 action contract 驗證">
      <header className="commander-topbar">
        <div className="brand-lockup"><span className="brand-mark">炮</span><div><span className="brand-kicker">CHIBI XIANGQI · ACTION BOUNDARY</span><h1>可玩炮局</h1></div></div>
        <div className="topbar-status"><span className="status-dot" />只驗證紅方單回合</div>
      </header>
      <div className="commander-layout cannon-playground-layout">
        <section className="commander-stage-card cannon-playground-stage" aria-label="可操作的 9×10 中國象棋規則棋盤">
          <div className="stage-heading"><div><span className="panel-kicker">PUBLIC SEAM · {phase === "committed" ? "COMMITTED" : "INTERACTIVE"}</span><h2>先選紅炮，再選一個合法落點</h2></div><span className="stage-chip">9×10 交叉線</span></div>
          <div ref={stageRef} className="commander-canvas-wrap cannon-playground-canvas-wrap">
            <canvas ref={canvasRef} className="commander-canvas cannon-playground-canvas" aria-label="可點擊紅炮、合法移動與火箭炮吃子落點的 9×10 中國象棋棋盤" onClick={handleCanvasClick} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectCannon(); } }} />
            {assets.cannon === "loading" || assets.pawn === "loading" ? <div className="asset-message">載入正式紅炮 atlas 與黑卒資產…</div> : null}
            {assetError ? <div className="asset-message is-error">正式角色資產載入失敗，仍保留純規則互動；未改寫既有 accepted PNG。</div> : null}
            <div className="layer-note cannon-layer-note"><span>✦</span>{animation ? (animation.command.type === "rocket-capture" ? "AnimationCommand · transient attack row" : "formal walk row · grounded") : "formal idle row · foot anchor · screen 保留"}</div>
          </div>
          <div className="stage-footer"><span><i className="legend-dot legend-teal" />方框：一般 move</span><span><i className="legend-dot legend-red" />圓環：rocket-capture</span><span>棋子落在交叉點，不是格子中心</span></div>
        </section>
        <aside className="commander-panel cannon-playground-panel">
          <span className="panel-kicker">RULES → ACTION → ANIMATION</span>
          <h2>紅炮終於可以自己選路。</h2>
          <p className="panel-copy">這一頁用同一個局面同時提供左右兩個合法火箭炮吃子，也保留一般空點移動、被 blocker 擋住的點與無效點。</p>
          <div className="cannon-select-row"><button type="button" className="chess-action primary cannon-select-button" onClick={selectCannon} disabled={Boolean(animation) || isComplete}>{selectedPieceId ? "紅炮已選中" : "選取紅炮，顯示合法行動"}</button><button type="button" className="chess-reset cannon-reset-button" onClick={reset} disabled={Boolean(animation)}>重設</button></div>
          <div className="cannon-status-card" aria-live="polite">
            <div><span>選中棋子</span><strong>{selectedLabel}</strong></div>
            <div><span>合法行動</span><strong>{moveActions.length} move ／ {captureActions.length} capture</strong></div>
            <div><span>執行 Action</span><strong>{lastAction ? actionLabel(lastAction) : "尚未執行"}</strong></div>
            <div><span>Screen 身份</span><strong>{lastCommand?.capture ? `${lastCommand.capture.screenPieceIds.join("、")}（本步作為炮架）` : "尚未執行吃子"}</strong></div>
            <div><span>結果</span><strong className={isComplete ? "is-valid" : ""}>{result}</strong></div>
          </div>
          <div className="cannon-action-block">
            <div className="motion-label"><span>鍵盤／無障礙 action list</span><span className="motion-current">{isComplete ? "本回合完成" : selectedPieceId ? "可操作" : "先選炮"}</span></div>
            {!selectedPieceId ? <p className="cannon-empty-actions">按上方按鈕或點擊棋盤上的紅炮，這裡會列出全部合法 move／capture。</p> : actionList.length === 0 ? <p className="cannon-empty-actions">目前沒有可執行行動；這個紅方單回合已完成，請重設。</p> : <div className="cannon-action-list" role="list" aria-label="紅炮合法 action 列表">
              {actionList.map((action) => <button key={`${action.type}-${action.to.x}-${action.to.y}`} type="button" role="listitem" className={`cannon-action-button ${action.type === "capture" ? "is-capture" : "is-move"}`} onClick={() => triggerAction(action)} disabled={Boolean(animation) || isComplete}><span>{action.type === "capture" ? "✦" : "＋"}</span><strong>{action.type === "capture" ? "火箭炮吃子" : "一般移動"}</strong><small>{pointLabel(action.from)} → {pointLabel(action.to)}{action.type === "capture" ? ` · Screen ${action.screenPieceIds.join("、")}` : " · 空交叉點"}</small></button>)}
            </div>}
          </div>
          <div className="feature-list cannon-feature-list">
            <div><span className="feature-icon">🧭</span><div><strong>規則是唯一入口</strong><small>UI 不自行猜 target 或 Screen，全部由 engine Action 驗證。</small></div></div>
            <div><span className="feature-icon">🚀</span><div><strong>正式攻擊四幀</strong><small>攻擊 row 面向左；AnimationCommand 向右時繞腳底 anchor 鏡像。</small></div></div>
            <div><span className="feature-icon">🌱</span><div><strong>一般移動正式走路</strong><small>水平移動鏡像；垂直移動誠實使用同一套 front-facing walk row。</small></div></div>
          </div>
          <p className="panel-note">本切片完成後會交給黑方；尚無黑方 AI。按「重設」重新驗證下一個炮局。</p>
        </aside>
      </div>
    </main>
  );
}
