"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { commitCannonCapture, getCannonCaptureLegality } from "./rocketCannonRules.js";
import {
  ROCKET_CANNON_SETTLED_METRICS,
  ROCKET_CANNON_SETTLED_WIDTH_CELLS,
  ROCKET_CANNON_WIDTH_CELLS,
} from "./rocketCannonMetrics.js";
import { getRocketRenderContract } from "./rocketCannonRenderContract.js";
import {
  getLinearTravelPoint,
  getRocketArcPoint,
  getRocketArcTangentAngle,
  getRocketPoseRotation,
  getRocketTravelDirection,
} from "./rocketCannonTrajectory.js";
import {
  BLACK_PAWN_OPTICAL_PROFILE,
  getOpticalAtlasUrl,
  getOpticalFrame,
} from "./opticalCharacterProfiles.js";

type Point = { x: number; y: number };
type ScenarioId = "legal" | "no-screen" | "double-screen";
type Phase = "idle" | "aim/fire" | "rotate/ignite" | "rocket-flight" | "landing" | "committed";
type AssetState = "loading" | "ready" | "error";
type PieceKind = "red-cannon" | "black-pawn";
type DemoPiece = { id: string; position: Point; kind: PieceKind };
type Scenario = { label: string; shortLabel: string; description: string; pieces: DemoPiece[] };
type Animation = { phase: Exclude<Phase, "idle" | "committed">; startedAt: number; duration: number };

const BOARD_COLUMNS = 9;
const BOARD_ROWS = 10;
const ROCKET_SRC = "/prototypes/rocket-cannon-v1/rocket-cannon-poses-v1.png";
const ROCKET_SETTLED_SRC = "/prototypes/rocket-cannon-v1/rocket-cannon-settled-v1.png";
const BLACK_PAWN_SRC = getOpticalAtlasUrl(BLACK_PAWN_OPTICAL_PROFILE);
const TARGET = { x: 1, y: 7 } as const;
const ATTACKER = { x: 4, y: 7 } as const;
const FRONT_PAWN = { x: 3, y: 7 } as const;
const TRAVEL_DIRECTION = getRocketTravelDirection(ATTACKER, TARGET);
const PHASES: Phase[] = ["idle", "aim/fire", "rotate/ignite", "rocket-flight", "landing", "committed"];
const PHASE_LABELS: Record<Phase, string> = {
  idle: "待機",
  "aim/fire": "瞄準／發炮",
  "rotate/ignite": "轉炮／點火",
  "rocket-flight": "火箭飛行",
  landing: "落地對點",
  committed: "吃子完成",
};
const PHASE_DETAILS: Record<Phase, string> = {
  idle: "等待合法目標",
  "aim/fire": "炮彈離筒，前方黑卒仍在原位",
  "rotate/ignite": "炮筒轉向背後，推進器點火",
  "rocket-flight": "沿拋物線越過前方黑卒",
  landing: "雙腳接觸目標交叉點",
  committed: "只移除目標黑卒；前方黑卒保留",
};

const SCENARIOS: Record<ScenarioId, Scenario> = {
  legal: {
    label: "合法：一枚中間棋子",
    shortLabel: "一枚中間棋",
    description: "前方黑卒（3,7）是中間棋子，本步作為炮架；後方黑卒（1,7）是攻擊目標。",
    pieces: [
      { id: "red-cannon", position: ATTACKER, kind: "red-cannon" },
      { id: "front-pawn", position: FRONT_PAWN, kind: "black-pawn" },
      { id: "target-pawn", position: TARGET, kind: "black-pawn" },
    ],
  },
  "no-screen": {
    label: "非法：沒有中間棋子",
    shortLabel: "零枚中間棋",
    description: "紅炮與後方目標黑卒之間沒有任何棋子，不能炮吃。",
    pieces: [
      { id: "red-cannon", position: ATTACKER, kind: "red-cannon" },
      { id: "target-pawn", position: TARGET, kind: "black-pawn" },
    ],
  },
  "double-screen": {
    label: "非法：兩枚中間棋子",
    shortLabel: "兩枚中間棋",
    description: "紅炮與目標之間有兩枚普通黑卒，超過「恰好一枚中間棋子」的限制。",
    pieces: [
      { id: "red-cannon", position: ATTACKER, kind: "red-cannon" },
      { id: "front-pawn", position: FRONT_PAWN, kind: "black-pawn" },
      { id: "second-front-pawn", position: { x: 2, y: 7 }, kind: "black-pawn" },
      { id: "target-pawn", position: TARGET, kind: "black-pawn" },
    ],
  },
};

const POSE_ANCHORS = [
  { x: 230, y: 700 },
  { x: 232, y: 696 },
  { x: 238, y: 455 },
  { x: 234, y: 700 },
] as const;
const BLACK_PAWN_FRAME = getOpticalFrame(BLACK_PAWN_OPTICAL_PROFILE, 0, 0);

function easeInOut(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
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

function getBoardGeometry(width: number, height: number) {
  const boardWidth = Math.min(width * 0.88, height * 0.82 * (8 / 9));
  const cell = boardWidth / 8;
  const boardHeight = cell * 9;
  const originX = (width - boardWidth) / 2;
  const originY = Math.max(22, (height - boardHeight) / 2 + 4);
  const pointToCanvas = (point: Point) => ({ x: originX + point.x * cell, y: originY + point.y * cell });
  return { cell, originX, originY, boardWidth, boardHeight, pointToCanvas };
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
  const markers = [[1, 2], [7, 2], [1, 7], [7, 7], [2, 3], [4, 3], [6, 3], [2, 6], [4, 6], [6, 6]];
  ctx.fillStyle = "rgba(125, 70, 47, 0.7)";
  markers.forEach(([x, y]) => {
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

function drawPointHighlight(ctx: CanvasRenderingContext2D, point: Point, board: ReturnType<typeof drawBoard>, active: boolean, now: number, reducedMotion: boolean) {
  const center = board.pointToCanvas(point);
  const pulse = reducedMotion ? 0.9 : 0.78 + Math.sin(now / 250) * 0.12;
  ctx.save();
  ctx.globalAlpha = active ? pulse : 0.28;
  ctx.fillStyle = active ? "rgba(237, 181, 59, 0.3)" : "rgba(70, 170, 166, 0.18)";
  ctx.strokeStyle = active ? "#d7972e" : "#559c99";
  ctx.lineWidth = Math.max(2, board.cell * 0.07);
  ctx.beginPath();
  ctx.arc(center.x, center.y, board.cell * 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fff8df";
  ctx.beginPath();
  ctx.arc(center.x, center.y, board.cell * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBlackPawn(ctx: CanvasRenderingContext2D, image: HTMLImageElement | null, point: Point, board: ReturnType<typeof drawBoard>, alpha: number, scale: number) {
  const center = board.pointToCanvas(point);
  const size = board.cell * BLACK_PAWN_OPTICAL_PROFILE.recommendedRuntimeDisplayScale * scale;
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
    ctx.textBaseline = "alphabetic";
    ctx.fillText("卒", center.x, center.y);
  }
  ctx.restore();
}

function drawRocketPose(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  point: Point,
  pose: number,
  board: ReturnType<typeof drawBoard>,
  alpha = 1,
  rotation = 0,
  mirrorX = false,
) {
  const center = board.pointToCanvas(point);
  const sourceWidth = image?.naturalWidth ? image.naturalWidth / 4 : 470.25;
  const sourceHeight = image?.naturalHeight || 836;
  const width = board.cell * ROCKET_CANNON_WIDTH_CELLS;
  const height = width * sourceHeight / sourceWidth;
  const anchor = POSE_ANCHORS[pose] ?? POSE_ANCHORS[0];
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(center.x, center.y);
  ctx.rotate(rotation);
  ctx.scale(mirrorX ? -1 : 1, 1);
  if (image?.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, pose * sourceWidth, 0, sourceWidth, sourceHeight, -(anchor.x / sourceWidth) * width, -(anchor.y / sourceHeight) * height, width, height);
  } else {
    drawCleanRocketFallback(ctx, board);
  }
  ctx.restore();
}

function drawCleanRocketFallback(ctx: CanvasRenderingContext2D, board: ReturnType<typeof drawBoard>) {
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

function drawRocketSettled(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  point: Point,
  board: ReturnType<typeof drawBoard>,
  alpha = 1,
) {
  const center = board.pointToCanvas(point);
  const sourceWidth = image?.naturalWidth || ROCKET_CANNON_SETTLED_METRICS.sourceWidthPx;
  const sourceHeight = image?.naturalHeight || ROCKET_CANNON_SETTLED_METRICS.sourceHeightPx;
  const width = board.cell * ROCKET_CANNON_SETTLED_WIDTH_CELLS;
  const height = width * sourceHeight / sourceWidth;
  const anchor = ROCKET_CANNON_SETTLED_METRICS.anchor;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(center.x, center.y);
  if (image?.complete && image.naturalWidth > 0) {
    ctx.drawImage(
      image,
      0,
      0,
      sourceWidth,
      sourceHeight,
      -(anchor.x / sourceWidth) * width,
      -(anchor.y / sourceHeight) * height,
      width,
      height,
    );
  } else {
    drawCleanRocketFallback(ctx, board);
  }
  ctx.restore();
}

function drawProjectile(ctx: CanvasRenderingContext2D, point: Point, board: ReturnType<typeof drawBoard>, progress: number, directionAngle: number) {
  const center = board.pointToCanvas(point);
  const radius = Math.max(3, board.cell * 0.11);
  const directionX = Math.cos(directionAngle);
  const directionY = Math.sin(directionAngle);
  ctx.save();
  ctx.strokeStyle = "rgba(255, 224, 125, 0.8)";
  ctx.lineWidth = Math.max(2, board.cell * 0.06);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(center.x - directionX * board.cell * 0.18, center.y - directionY * board.cell * 0.18);
  ctx.lineTo(center.x - directionX * board.cell * 0.72, center.y - directionY * board.cell * 0.72);
  ctx.stroke();
  ctx.fillStyle = "#ffe694";
  ctx.strokeStyle = "#d7972e";
  ctx.lineWidth = Math.max(1.2, board.cell * 0.035);
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius * (1 + progress * 0.3), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawSparks(ctx: CanvasRenderingContext2D, point: Point, board: ReturnType<typeof drawBoard>, progress: number, color = "#edb53b") {
  const center = board.pointToCanvas(point);
  ctx.save();
  ctx.globalAlpha = 0.5 + progress * 0.5;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, board.cell * 0.035);
  ctx.lineCap = "round";
  for (let i = 0; i < 7; i += 1) {
    const angle = i * 0.92 + progress * 4;
    const length = board.cell * (0.16 + ((i * 13) % 5) * 0.04);
    const x = center.x + Math.cos(angle) * length;
    const y = center.y + Math.sin(angle) * length;
    ctx.beginPath();
    ctx.moveTo(center.x + Math.cos(angle) * board.cell * 0.06, center.y + Math.sin(angle) * board.cell * 0.06);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSmoke(ctx: CanvasRenderingContext2D, point: Point, board: ReturnType<typeof drawBoard>, progress: number) {
  const center = board.pointToCanvas(point);
  ctx.save();
  ctx.globalAlpha = 0.2 + (1 - progress) * 0.42;
  ctx.fillStyle = "#fff8e8";
  for (let i = 0; i < 4; i += 1) {
    ctx.beginPath();
    ctx.arc(center.x + (i - 1.5) * board.cell * 0.16, center.y + Math.sin(i) * board.cell * 0.08, board.cell * (0.13 + i * 0.025), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function pointBehind(point: Point, directionAngle: number, distance: number): Point {
  return {
    x: point.x - Math.cos(directionAngle) * distance,
    y: point.y - Math.sin(directionAngle) * distance,
  };
}

export function RocketCannonDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rocketImageRef = useRef<HTMLImageElement | null>(null);
  const rocketSettledImageRef = useRef<HTMLImageElement | null>(null);
  const blackImageRef = useRef<HTMLImageElement | null>(null);
  const scenarioRef = useRef<ScenarioId>("legal");
  const phaseRef = useRef<Phase>("idle");
  const animationRef = useRef<Animation | null>(null);
  const targetPresentRef = useRef(true);
  const renderRef = useRef<((now: number) => void) | null>(null);
  const startFrameLoopRef = useRef<(() => void) | null>(null);
  const triggerRef = useRef<() => void>(() => undefined);
  const reducedMotionRef = useRef(false);
  const [scenario, setScenario] = useState<ScenarioId>("legal");
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState("等待合法炮局");
  const [assets, setAssets] = useState<{ rocket: AssetState; settled: AssetState; black: AssetState }>({ rocket: "loading", settled: "loading", black: "loading" });
  const legality = useMemo(() => {
    const current = SCENARIOS[scenario];
    return getCannonCaptureLegality(ATTACKER, TARGET, current.pieces);
  }, [scenario]);
  const isAnimating = phase !== "idle" && phase !== "committed";

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      queueMicrotask(() => setAssets({ rocket: "error", settled: "error", black: "error" }));
      return;
    }

    const rocketImage = new Image();
    const rocketSettledImage = new Image();
    const blackImage = new Image();
    rocketImageRef.current = rocketImage;
    rocketSettledImageRef.current = rocketSettledImage;
    blackImageRef.current = blackImage;
    let disposed = false;
    rocketImage.onload = () => {
      if (!disposed) {
        setAssets((current) => ({ ...current, rocket: "ready" }));
        renderRef.current?.(performance.now());
      }
    };
    rocketImage.onerror = () => {
      if (!disposed) setAssets((current) => ({ ...current, rocket: "error" }));
    };
    rocketSettledImage.onload = () => {
      if (!disposed) {
        setAssets((current) => ({ ...current, settled: "ready" }));
        renderRef.current?.(performance.now());
      }
    };
    rocketSettledImage.onerror = () => {
      if (!disposed) setAssets((current) => ({ ...current, settled: "error" }));
    };
    blackImage.onload = () => {
      if (!disposed) {
        setAssets((current) => ({ ...current, black: "ready" }));
        renderRef.current?.(performance.now());
      }
    };
    blackImage.onerror = () => {
      if (!disposed) setAssets((current) => ({ ...current, black: "error" }));
    };
    rocketImage.src = ROCKET_SRC;
    rocketSettledImage.src = ROCKET_SETTLED_SRC;
    blackImage.src = BLACK_PAWN_SRC;

    let width = 1;
    let height = 1;
    let dpr = 1;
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
      renderRef.current?.(performance.now());
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);
    reducedMotionRef.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
      const currentScenario = SCENARIOS[scenarioRef.current];
      let currentPhase = phaseRef.current;
      const animation = animationRef.current;
      let progress = 0;
      if (animation) {
        progress = Math.max(0, Math.min(1, (now - animation.startedAt) / animation.duration));
        if (progress >= 1) {
          if (animation.phase === "aim/fire") {
            phaseRef.current = "rotate/ignite";
            animationRef.current = { phase: "rotate/ignite", startedAt: now, duration: 620 };
            setPhase("rotate/ignite");
          } else if (animation.phase === "rotate/ignite") {
            phaseRef.current = "rocket-flight";
            animationRef.current = { phase: "rocket-flight", startedAt: now, duration: 1120 };
            setPhase("rocket-flight");
          } else if (animation.phase === "rocket-flight") {
            phaseRef.current = "landing";
            animationRef.current = { phase: "landing", startedAt: now, duration: 460 };
            setPhase("landing");
          } else {
            phaseRef.current = "committed";
            currentPhase = "committed";
            animationRef.current = null;
            targetPresentRef.current = false;
            setPhase("committed");
            setResult("命中並落在目標交叉點；前方黑卒仍在原位");
            stopFrameLoop();
          }
          progress = 0;
        }
      }

      const visiblePieces = targetPresentRef.current
        ? currentScenario.pieces
        : commitCannonCapture(currentScenario.pieces, TARGET);
      if (currentPhase === "idle" && legality.legal) drawPointHighlight(ctx, TARGET, board, true, now, reducedMotionRef.current);

      const targetFade = currentPhase === "rocket-flight" && progress > 0.76
        ? 1 - easeInOut((progress - 0.76) / 0.24) * 0.72
        : currentPhase === "landing" ? 0.24 : 1;
      if (targetPresentRef.current && currentPhase === "rocket-flight" && progress > 0.72) {
        drawSparks(ctx, TARGET, board, progress, "#e45862");
      }
      visiblePieces.filter((piece) => piece.kind === "black-pawn").forEach((piece) => {
        const isTarget = piece.position.x === TARGET.x && piece.position.y === TARGET.y;
        drawBlackPawn(ctx, blackImageRef.current, piece.position, board, isTarget ? targetFade : 1, 1);
      });

      if (currentPhase === "idle" || currentPhase === "committed") {
        const contract = getRocketRenderContract(currentPhase);
        const settledReady = rocketSettledImageRef.current?.complete && rocketSettledImageRef.current.naturalWidth > 0;
        if (contract.asset === "settled" && settledReady) {
          drawRocketSettled(ctx, rocketSettledImageRef.current, currentPhase === "idle" ? ATTACKER : TARGET, board);
        } else {
          // A failed settled load may only recover to clean base art, never VFX-baked strip poses.
          const fallbackPoint = board.pointToCanvas(currentPhase === "idle" ? ATTACKER : TARGET);
          ctx.save();
          ctx.translate(fallbackPoint.x, fallbackPoint.y);
          drawCleanRocketFallback(ctx, board);
          ctx.restore();
        }
      } else if (currentPhase === "aim/fire") {
        const projectilePoint = getLinearTravelPoint(ATTACKER, TARGET, easeInOut(progress));
        drawRocketPose(ctx, rocketImageRef.current, ATTACKER, 0, board);
        drawProjectile(ctx, projectilePoint, board, progress, TRAVEL_DIRECTION.angle);
        drawSparks(ctx, projectilePoint, board, progress);
      } else if (currentPhase === "rotate/ignite") {
        const ignitionPoint = pointBehind(ATTACKER, TRAVEL_DIRECTION.angle, 0.38);
        drawRocketPose(ctx, rocketImageRef.current, ATTACKER, 1, board, 1, 0, TRAVEL_DIRECTION.mirrorX);
        drawSmoke(ctx, ignitionPoint, board, progress);
        drawSparks(ctx, ignitionPoint, board, progress, "#e45862");
      } else if (currentPhase === "rocket-flight") {
        const position = getRocketArcPoint(ATTACKER, TARGET, progress);
        const tangentAngle = getRocketArcTangentAngle(ATTACKER, TARGET, progress);
        const projectileProgress = Math.min(1, progress + 0.12);
        const projectilePosition = getRocketArcPoint(ATTACKER, TARGET, projectileProgress);
        const projectileAngle = getRocketArcTangentAngle(ATTACKER, TARGET, projectileProgress);
        const trailPosition = pointBehind(position, tangentAngle, 0.38);
        drawRocketPose(ctx, rocketImageRef.current, position, 2, board, 1, getRocketPoseRotation(ATTACKER, TARGET, progress), TRAVEL_DIRECTION.mirrorX);
        drawProjectile(ctx, projectilePosition, board, progress, projectileAngle);
        drawSparks(ctx, trailPosition, board, progress, "#edb53b");
      } else if (currentPhase === "landing") {
        drawRocketPose(ctx, rocketImageRef.current, TARGET, 3, board);
        drawSmoke(ctx, TARGET, board, progress);
        drawSparks(ctx, TARGET, board, progress, "#46aaa6");
      }
    };
    renderRef.current = render;
    render(performance.now());

    const tick = (now: number) => {
      frameId = null;
      if (disposed) return;
      render(now);
      if (!disposed && phaseRef.current !== "committed") frameId = window.requestAnimationFrame(tick);
    };
    const startFrameLoop = () => {
      if (reducedMotionRef.current || disposed || frameId !== null) return;
      frameId = window.requestAnimationFrame(tick);
    };
    startFrameLoopRef.current = startFrameLoop;
    if (!reducedMotionRef.current) startFrameLoop();

    const canvasClick = (event: MouseEvent) => {
      if (phaseRef.current !== "idle" || !getCannonCaptureLegality(ATTACKER, TARGET, SCENARIOS[scenarioRef.current].pieces).legal) return;
      const rect = canvas.getBoundingClientRect();
      const board = getBoardGeometry(rect.width, rect.height);
      const local = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const target = board.pointToCanvas(TARGET);
      if (Math.hypot(local.x - target.x, local.y - target.y) <= board.cell * 0.62) triggerRef.current();
    };
    canvas.addEventListener("click", canvasClick);

    return () => {
      disposed = true;
      stopFrameLoop();
      resizeObserver.disconnect();
      canvas.removeEventListener("click", canvasClick);
      rocketImage.onload = null;
      rocketImage.onerror = null;
      rocketSettledImage.onload = null;
      rocketSettledImage.onerror = null;
      blackImage.onload = null;
      blackImage.onerror = null;
      animationRef.current = null;
      renderRef.current = null;
      startFrameLoopRef.current = null;
      rocketImageRef.current = null;
      rocketSettledImageRef.current = null;
      blackImageRef.current = null;
    };
  }, [legality.legal]);

  const reset = () => {
    animationRef.current = null;
    targetPresentRef.current = true;
    phaseRef.current = "idle";
    setPhase("idle");
    setResult(legality.legal ? "等待合法炮局" : legality.reason);
    renderRef.current?.(performance.now());
    startFrameLoopRef.current?.();
  };

  const triggerCapture = () => {
    if (phaseRef.current !== "idle" || !legality.legal) return;
    setResult("發炮中：前方黑卒不動，後方目標尚未移除");
    if (reducedMotionRef.current) {
      targetPresentRef.current = false;
      phaseRef.current = "committed";
      setPhase("committed");
      setResult("減少動態偏好：快速完成，只移除目標、前方黑卒保留");
      renderRef.current?.(performance.now());
      return;
    }
    phaseRef.current = "aim/fire";
    animationRef.current = { phase: "aim/fire", startedAt: performance.now(), duration: 570 };
    setPhase("aim/fire");
    renderRef.current?.(performance.now());
  };

  const selectScenario = (next: ScenarioId) => {
    if (isAnimating) return;
    scenarioRef.current = next;
    setScenario(next);
    animationRef.current = null;
    targetPresentRef.current = true;
    phaseRef.current = "idle";
    setPhase("idle");
    const nextLegality = getCannonCaptureLegality(ATTACKER, TARGET, SCENARIOS[next].pieces);
    setResult(nextLegality.legal ? "等待合法炮局" : nextLegality.reason);
    startFrameLoopRef.current?.();
  };

  useEffect(() => {
    triggerRef.current = triggerCapture;
  });

  const assetError = assets.rocket === "error" || assets.settled === "error" || assets.black === "error";

  return (
    <main className="commander-app rocket-demo-app" aria-label="火箭炮吃子規則與動作原型">
      <header className="commander-topbar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">炮</span>
          <div>
            <p className="eyebrow">中國象棋 · 動作原型</p>
            <h1>紅炮火箭小砲手</h1>
          </div>
        </div>
        <div className="topbar-status"><span className="status-dot" /> demo-only · 中間黑卒保留</div>
      </header>

      <div className="commander-layout rocket-demo-layout">
        <section className="commander-stage-card rocket-stage-card" aria-label="9×10 中國象棋火箭炮示意棋盤">
          <div className="stage-heading">
            <div>
              <p className="stage-kicker">火箭炮吃子 / 9×10 交叉線</p>
              <h2>越過前方黑卒，命中後方目標</h2>
            </div>
            <span className="stage-chip">規則原型 · 非正式圖集</span>
          </div>
          <div ref={stageRef} className="commander-canvas-wrap rocket-canvas-wrap">
            <canvas ref={canvasRef} className="commander-canvas rocket-canvas" aria-label="可操作的 9×10 中國象棋棋盤；合法局面可點擊目標交叉點發炮" />
            {assets.rocket === "loading" && <div className="asset-message">載入紅炮 demo 姿勢…</div>}
            {assetError && <div className="asset-message is-error">demo 姿勢或黑卒圖集載入失敗；規則狀態仍可查看。</div>}
            <div className="layer-note"><span aria-hidden="true">✦</span> 合法時點擊金色目標 · 前方黑卒全程原位</div>
          </div>
          <div className="stage-footer">
            <span><i className="legend-dot legend-red" /> 紅炮（4,7）</span>
            <span><i className="legend-dot legend-gold" /> 前方黑卒：中間棋子／本步作為炮架（3,7）</span>
            <span><i className="legend-dot legend-teal" /> 後方黑卒：攻擊目標（1,7）</span>
          </div>
        </section>

        <aside className="commander-panel rocket-demo-panel">
          <div className="quality-badge"><span>✦</span> 動作狀態 <strong>{PHASE_LABELS[phase]}</strong></div>
          <p className="panel-kicker">{PHASE_DETAILS[phase]}</p>
          <h2>炮筒轉到背後，<br />踩準目標交叉點。</h2>
          <p className="panel-copy">炮彈先越過前方黑卒；這枚普通黑卒只在本步擔任炮架。後方目標在落地前只做命中視覺，直到 commit 才從局面移除。</p>

          <div className="rocket-phase-strip" aria-label="火箭炮動作階段">
            {PHASES.map((item) => <span key={item} className={phase === item ? "is-current" : phase === "committed" && item !== "idle" ? "is-past" : ""}>{PHASE_LABELS[item]}</span>)}
          </div>

          <div className="rocket-scenario-tabs" role="group" aria-label="選擇炮局測試">
            {(Object.keys(SCENARIOS) as ScenarioId[]).map((item) => (
              <button key={item} type="button" className={scenario === item ? "is-active" : ""} aria-pressed={scenario === item} disabled={isAnimating} onClick={() => selectScenario(item)}>
                {SCENARIOS[item].shortLabel}
              </button>
            ))}
          </div>
          <p className="rocket-scenario-description">{SCENARIOS[scenario].description}</p>

          <div className="rocket-status-card">
            <div><span>目前階段</span><strong>{PHASE_LABELS[phase]}</strong></div>
            <div><span>中間棋子數</span><strong>{legality.betweenCount} 枚</strong></div>
            <div><span>炮規則</span><strong className={legality.legal ? "is-valid" : "is-invalid"}>{legality.reason}</strong></div>
            <div><span>結果</span><strong>{result}</strong></div>
          </div>

          <div className="rocket-actions" role="group" aria-label="火箭炮驗證控制">
            <button type="button" className="chess-action primary" onClick={triggerCapture} disabled={!legality.legal || phase !== "idle"} aria-disabled={!legality.legal || phase !== "idle"}>發炮吃子</button>
            <button type="button" className="chess-reset" onClick={reset}>重設本局</button>
          </div>

          <div className="feature-list rocket-feature-list">
            <div><span className="feature-icon">➶</span><span><strong>拋物線飛行</strong><small>確實越過前方黑卒，不直線飄移</small></span></div>
            <div><span className="feature-icon">⌁</span><span><strong>只吃後方目標</strong><small>落地後移除目標；前方黑卒留在原位</small></span></div>
            <div><span className="feature-icon">◎</span><span><strong>腳底對點</strong><small>落在目標交叉線，不對齊格中心</small></span></div>
          </div>
          <p className="panel-note">可用按鈕或點擊金色目標觸發；動畫中會鎖定重複觸發，支援 prefers-reduced-motion 快速完成。</p>
        </aside>
      </div>
    </main>
  );
}
