"use client";

import { useEffect, useRef, useState } from "react";
import blackPawnManifest from "../../character-assets/manifests/black-pawn.json" with { type: "json" };
import redCommanderManifest from "../../character-assets/manifests/red-commander.json" with { type: "json" };
import { resolveDirectionRender } from "../domain/directionRenderContract.js";
import {
  BLACK_PAWN_OPTICAL_PROFILE,
  getOpticalAtlasUrl,
  getOpticalFrame,
  RED_COMMANDER_OPTICAL_PROFILE,
} from "./opticalCharacterProfiles.js";

type Point = { x: number; y: number };
type Piece = "red" | "black";
type Direction = "up" | "down" | "left" | "right";
type DemoStatus = "ready" | "moving";
type AssetKey = "redAction" | "blackAction" | "redDirection" | "blackDirection";
type AssetState = "loading" | "ready" | "error";
type Animation = { from: Point; to: Point; direction: Direction; startedAt: number; duration: number };

const CELL_SIZE = 384;
const ATLAS_BASELINE_Y = 370;
const BOARD_COLUMNS = 9;
const BOARD_ROWS = 10;
const RED_ACTION_SRC = getOpticalAtlasUrl(RED_COMMANDER_OPTICAL_PROFILE);
const BLACK_ACTION_SRC = getOpticalAtlasUrl(BLACK_PAWN_OPTICAL_PROFILE);
const RED_DIRECTION_SRC = "/characters/red-commander-directional-walk-v1.png";
const BLACK_DIRECTION_SRC = "/characters/black-pawn-directional-walk-v1.png";

const DIRECTIONS: Direction[] = ["up", "down", "left", "right"];
const VECTOR: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
const DIRECTION_LABEL: Record<Piece, Record<Direction, string>> = {
  red: {
    up: "↑ 畫面向上 · 直走",
    down: "↓ 畫面向下 · 直走",
    left: "← 畫面向左 · 橫走",
    right: "→ 畫面向右 · 橫走",
  },
  black: {
    up: "↑ 畫面向上 · 後退",
    down: "↓ 畫面向下 · 前進",
    left: "← 畫面向左 · 橫走",
    right: "→ 畫面向右 · 橫走",
  },
};

const RED_ACTION_ANCHORS: Record<number, ReadonlyArray<Point>> = {
  0: Array.from({ length: 4 }, (_, column) => getOpticalFrame(RED_COMMANDER_OPTICAL_PROFILE, 0, column).anchor),
};
const BLACK_ACTION_ANCHORS: Record<number, ReadonlyArray<Point>> = {
  0: Array.from({ length: 4 }, (_, column) => getOpticalFrame(BLACK_PAWN_OPTICAL_PROFILE, 0, column).anchor),
};
const RED_DIRECTION_ANCHORS: Record<number, ReadonlyArray<Point>> = {
  0: [{ x: 170.5, y: 368 }, { x: 162.2, y: 369 }, { x: 173.4, y: 369 }, { x: 169.6, y: 369 }],
  1: [{ x: 188.0, y: 369 }, { x: 152.0, y: 369 }, { x: 200.6, y: 369 }, { x: 197.8, y: 368 }],
  2: [{ x: 180.6, y: 369 }, { x: 143.2, y: 369 }, { x: 148.5, y: 368 }, { x: 158.5, y: 369 }],
  3: [{ x: 227.2, y: 369 }, { x: 236.3, y: 369 }, { x: 220.3, y: 369 }, { x: 236.4, y: 369 }],
};
const BLACK_DIRECTION_ANCHORS: Record<number, ReadonlyArray<Point>> = {
  0: [{ x: 224.6, y: 369 }, { x: 201.5, y: 369 }, { x: 181.9, y: 369 }, { x: 191.4, y: 369 }],
  1: [{ x: 169.1, y: 369 }, { x: 164.6, y: 369 }, { x: 147.8, y: 369 }, { x: 159.3, y: 368 }],
  2: [{ x: 175.4, y: 369 }, { x: 160.5, y: 369 }, { x: 180.0, y: 369 }, { x: 155.2, y: 369 }],
  3: [{ x: 179.8, y: 369 }, { x: 165.0, y: 369 }, { x: 166.4, y: 368 }, { x: 170.1, y: 369 }],
};

const INITIAL_RED = { x: 4, y: 8 };
const INITIAL_BLACK = { beforeRiver: { x: 4, y: 3 }, afterRiver: { x: 4, y: 5 } };

function easeInOut(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function getBoardGeometry(width: number, height: number) {
  const boardWidth = Math.min(width * 0.86, height * 0.82 * (8 / 9));
  const cell = boardWidth / 8;
  const originX = (width - boardWidth) / 2;
  const originY = Math.max(26, (height - cell * 9) / 2 + 4);
  const px = (x: number) => originX + x * cell;
  const py = (y: number) => originY + y * cell;
  return { cell, originX, originY, pointToCanvas: (point: Point) => ({ x: px(point.x), y: py(point.y) }) };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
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
  const geometry = getBoardGeometry(width, height);
  const { cell, originX, originY } = geometry;
  const px = (x: number) => originX + x * cell;
  const py = (y: number) => originY + y * cell;
  ctx.save();
  ctx.shadowColor = "rgba(116, 66, 43, 0.18)";
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, originX - cell * 0.34, originY - cell * 0.34, cell * 8.68, cell * 9.68, cell * 0.28);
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
  ctx.restore();

  ctx.save();
  ctx.fillStyle = "rgba(125, 70, 47, 0.76)";
  ctx.font = `800 ${Math.max(14, cell * 0.34)}px Arial, 'PingFang TC', sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("楚 河", px(2.15), py(4.5));
  ctx.fillText("漢 界", px(5.85), py(4.5));
  ctx.restore();
  return geometry;
}

function getDirectionRule(piece: Piece, position: Point, direction: Direction) {
  const vector = VECTOR[direction];
  const destination = { x: position.x + vector.x, y: position.y + vector.y };
  if (destination.x < 0 || destination.x > 8 || destination.y < 0 || destination.y > 9) {
    return { valid: false, destination, reason: "不能走出棋盤" };
  }
  if (piece === "red") {
    const valid = destination.x >= 3 && destination.x <= 5 && destination.y >= 7 && destination.y <= 9;
    return { valid, destination, reason: valid ? "九宮內一格" : "不能離開九宮" };
  }
  if (direction === "up") return { valid: false, destination, reason: "卒不能後退" };
  if ((direction === "left" || direction === "right") && position.y < 5) {
    return { valid: false, destination, reason: "未過河不能橫走" };
  }
  return { valid: true, destination, reason: direction === "down" ? "前進一格" : "過河後橫走一格" };
}

function drawHighlight(ctx: CanvasRenderingContext2D, point: Point, board: ReturnType<typeof drawBoard>, active: boolean) {
  const center = board.pointToCanvas(point);
  ctx.save();
  ctx.globalAlpha = active ? 0.88 : 0.24;
  ctx.fillStyle = active ? "rgba(237, 181, 59, 0.34)" : "rgba(70, 170, 166, 0.18)";
  ctx.strokeStyle = active ? "#d7972e" : "#559c99";
  ctx.lineWidth = Math.max(2, board.cell * 0.065);
  ctx.beginPath();
  ctx.arc(center.x, center.y, board.cell * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawAtlasSprite(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  point: Point,
  frame: number,
  row: number,
  board: ReturnType<typeof drawBoard>,
  anchors: Record<number, ReadonlyArray<Point>>,
  sizeScale: number,
  fallback: string,
) {
  const center = board.pointToCanvas(point);
  const size = board.cell * sizeScale;
  const anchor = anchors[row]?.[frame] ?? { x: CELL_SIZE / 2, y: ATLAS_BASELINE_Y };
  const destinationX = center.x - (anchor.x / CELL_SIZE) * size;
  const destinationY = center.y - (anchor.y / CELL_SIZE) * size;
  ctx.save();
  if (image && image.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, frame * CELL_SIZE, row * CELL_SIZE, CELL_SIZE, CELL_SIZE, destinationX, destinationY, size, size);
  } else {
    ctx.fillStyle = fallback === "帥" ? "#df4f62" : "#34405d";
    ctx.font = `900 ${Math.max(15, board.cell * 0.44)}px Arial, 'PingFang TC', sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(fallback, center.x, center.y);
  }
  ctx.restore();
}

export function DirectionRulesDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imagesRef = useRef<Partial<Record<AssetKey, HTMLImageElement>>>({});
  const positionRef = useRef<Point>({ ...INITIAL_RED });
  const animationRef = useRef<Animation | null>(null);
  const pieceRef = useRef<Piece>("red");
  const blackStartRef = useRef<keyof typeof INITIAL_BLACK>("beforeRiver");
  const statusRef = useRef<DemoStatus>("ready");
  const renderRef = useRef<((now: number) => void) | null>(null);
  const moveActionRef = useRef<(direction: Direction) => void>(() => undefined);
  const reducedMotionRef = useRef(false);
  const [piece, setPiece] = useState<Piece>("red");
  const [blackStart, setBlackStart] = useState<keyof typeof INITIAL_BLACK>("beforeRiver");
  const [position, setPosition] = useState<Point>({ ...INITIAL_RED });
  const [status, setStatus] = useState<DemoStatus>("ready");
  const [lastResult, setLastResult] = useState("尚未移動");
  const [assets, setAssets] = useState<Record<AssetKey, AssetState>>({
    redAction: "loading", blackAction: "loading", redDirection: "loading", blackDirection: "loading",
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      queueMicrotask(() => setAssets({ redAction: "error", blackAction: "error", redDirection: "error", blackDirection: "error" }));
      return;
    }

    let disposed = false;
    const sources: Record<AssetKey, string> = {
      redAction: RED_ACTION_SRC,
      blackAction: BLACK_ACTION_SRC,
      redDirection: RED_DIRECTION_SRC,
      blackDirection: BLACK_DIRECTION_SRC,
    };
    (Object.keys(sources) as AssetKey[]).forEach((key) => {
      const image = new Image();
      imagesRef.current[key] = image;
      image.onload = () => {
        if (!disposed) {
          setAssets((current) => ({ ...current, [key]: "ready" }));
          renderRef.current?.(performance.now());
        }
      };
      image.onerror = () => {
        if (!disposed) setAssets((current) => ({ ...current, [key]: "error" }));
      };
      image.src = sources[key];
    });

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
      renderRef.current?.(performance.now());
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    reducedMotionRef.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const render = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const board = drawBoard(ctx, width, height);
      const activePiece = pieceRef.current;
      const legalDirections = DIRECTIONS.filter((direction) => getDirectionRule(activePiece, positionRef.current, direction).valid);
      legalDirections.forEach((direction) => drawHighlight(ctx, getDirectionRule(activePiece, positionRef.current, direction).destination, board, true));

      let drawPoint = positionRef.current;
      let row = 0;
      let frame = reducedMotionRef.current ? 0 : Math.floor(now / 260) % 4;
      if (animationRef.current) {
        const animation = animationRef.current;
        const orientation = activePiece === "red" ? redCommanderManifest.orientationContract.walk : blackPawnManifest.orientationContract.walk;
        const renderTransform = resolveDirectionRender(animation, orientation);
        const progress = Math.min(1, (now - animation.startedAt) / animation.duration);
        const eased = easeInOut(progress);
        drawPoint = {
          x: animation.from.x + (animation.to.x - animation.from.x) * eased,
          y: animation.from.y + (animation.to.y - animation.from.y) * eased,
        };
        row = renderTransform.renderMode === "directional-row" ? renderTransform.row : 0;
        frame = Math.min(3, Math.floor(progress * 4));
        if (progress >= 1) {
          animationRef.current = null;
          positionRef.current = { ...animation.to };
          setPosition({ ...animation.to });
          statusRef.current = "ready";
          setStatus("ready");
          setLastResult(`${DIRECTION_LABEL[activePiece][animation.direction]}，已到（${animation.to.x},${animation.to.y}）`);
          drawPoint = animation.to;
          row = 0;
          frame = 0;
        }
      }

      const directionImage = imagesRef.current[activePiece === "red" ? "redDirection" : "blackDirection"] ?? null;
      const actionImage = imagesRef.current[activePiece === "red" ? "redAction" : "blackAction"] ?? null;
      const image = animationRef.current ? directionImage : actionImage;
      const anchors = animationRef.current
        ? activePiece === "red" ? RED_DIRECTION_ANCHORS : BLACK_DIRECTION_ANCHORS
        : activePiece === "red" ? RED_ACTION_ANCHORS : BLACK_ACTION_ANCHORS;
      drawAtlasSprite(
        ctx,
        image,
        drawPoint,
        frame,
        row,
        board,
        anchors,
        activePiece === "red" ? RED_COMMANDER_OPTICAL_PROFILE.recommendedRuntimeDisplayScale : BLACK_PAWN_OPTICAL_PROFILE.recommendedRuntimeDisplayScale,
        activePiece === "red" ? "帥" : "卒",
      );
    };
    renderRef.current = render;
    render(performance.now());

    let frameId = 0;
    const tick = (now: number) => {
      render(now);
      if (!reducedMotionRef.current || animationRef.current) frameId = window.requestAnimationFrame(tick);
    };
    if (!reducedMotionRef.current) frameId = window.requestAnimationFrame(tick);

    const click = (event: MouseEvent) => {
      if (statusRef.current !== "ready") return;
      const rect = canvas.getBoundingClientRect();
      const board = getBoardGeometry(rect.width, rect.height);
      const local = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      for (const direction of DIRECTIONS) {
        const rule = getDirectionRule(pieceRef.current, positionRef.current, direction);
        if (!rule.valid) continue;
        const target = board.pointToCanvas(rule.destination);
        if (Math.hypot(local.x - target.x, local.y - target.y) <= board.cell * 0.5) {
          moveActionRef.current(direction);
          break;
        }
      }
    };
    canvas.addEventListener("click", click);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      observer.disconnect();
      canvas.removeEventListener("click", click);
      (Object.keys(imagesRef.current) as AssetKey[]).forEach((key) => {
        const image = imagesRef.current[key];
        if (image) {
          image.onload = null;
          image.onerror = null;
        }
      });
      imagesRef.current = {};
      renderRef.current = null;
    };
  }, []);

  const selectPiece = (nextPiece: Piece) => {
    if (statusRef.current === "moving") return;
    pieceRef.current = nextPiece;
    const nextPosition = nextPiece === "red" ? INITIAL_RED : INITIAL_BLACK[blackStartRef.current];
    positionRef.current = { ...nextPosition };
    setPiece(nextPiece);
    setPosition({ ...nextPosition });
    setLastResult("已切換測試角色，尚未移動");
    renderRef.current?.(performance.now());
  };

  const selectBlackStart = (nextStart: keyof typeof INITIAL_BLACK) => {
    if (statusRef.current === "moving") return;
    blackStartRef.current = nextStart;
    setBlackStart(nextStart);
    if (pieceRef.current === "black") {
      positionRef.current = { ...INITIAL_BLACK[nextStart] };
      setPosition({ ...INITIAL_BLACK[nextStart] });
      setLastResult("已換成新的黑卒測試起點");
    }
    renderRef.current?.(performance.now());
  };

  const move = (direction: Direction) => {
    if (statusRef.current === "moving") return;
    const rule = getDirectionRule(pieceRef.current, positionRef.current, direction);
    if (!rule.valid) {
      setLastResult(rule.reason);
      return;
    }
    if (reducedMotionRef.current) {
      positionRef.current = { ...rule.destination };
      setPosition({ ...rule.destination });
      setLastResult(`${DIRECTION_LABEL[pieceRef.current][direction]}，已到（${rule.destination.x},${rule.destination.y}）`);
      renderRef.current?.(performance.now());
      return;
    }
    animationRef.current = { from: { ...positionRef.current }, to: rule.destination, direction, startedAt: performance.now(), duration: 720 };
    statusRef.current = "moving";
    setStatus("moving");
    setLastResult(`${DIRECTION_LABEL[pieceRef.current][direction]}，動畫進行中`);
    renderRef.current?.(performance.now());
  };

  useEffect(() => {
    moveActionRef.current = move;
  });

  const reset = () => {
    animationRef.current = null;
    const nextPosition = pieceRef.current === "red" ? INITIAL_RED : INITIAL_BLACK[blackStartRef.current];
    positionRef.current = { ...nextPosition };
    setPosition({ ...nextPosition });
    statusRef.current = "ready";
    setStatus("ready");
    setLastResult("已重設到測試起點");
    renderRef.current?.(performance.now());
  };

  const rules = DIRECTIONS.map((direction) => ({ direction, ...getDirectionRule(piece, position, direction) }));
  const assetsLoading = Object.values(assets).some((value) => value === "loading");
  const assetsError = Object.values(assets).some((value) => value === "error");

  return (
    <main className="commander-app direction-demo-app" aria-label="方向與中國象棋規則驗證">
      <header className="commander-topbar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">楚</span>
          <div><p className="eyebrow">中國象棋 · 方向與規則測試場</p><h1>紅帥與黑卒，先走對方向</h1></div>
        </div>
        <div className="topbar-status"><span className="status-dot" /> 僅驗證兩個角色</div>
      </header>

      <div className="commander-layout direction-demo-layout">
        <section className="commander-stage-card direction-stage-card" aria-label="方向動畫棋盤">
          <div className="stage-heading">
            <div><p className="stage-kicker">方向與規則 / 9×10 交叉線</p><h2>合法目的地會亮起</h2></div>
            <span className="stage-chip">方向圖集 · 逐幀錨點</span>
          </div>
          <div ref={stageRef} className="commander-canvas-wrap chess-canvas-wrap direction-canvas-wrap">
            <canvas ref={canvasRef} className="commander-canvas chess-canvas" aria-label="可點擊合法目的地的中國象棋棋盤" />
            {assetsLoading && <div className="asset-message">載入方向與待機圖集…</div>}
            {assetsError && <div className="asset-message is-error">至少一張方向或待機圖集載入失敗。</div>}
            <div className="layer-note"><span aria-hidden="true">⌁</span> 點擊亮點或使用方向按鈕</div>
          </div>
          <div className="stage-footer"><span><i className="legend-dot legend-red" /> 紅帥測試（4,8）</span><span><i className="legend-dot legend-teal" /> 黑卒可切換起點</span><span><i className="legend-dot legend-gold" /> 九宮與楚河</span></div>
        </section>

        <aside className="commander-panel direction-panel">
          <div className="quality-badge"><span>✦</span> 方向與規則驗證 <strong>{status === "moving" ? "動畫中" : "進行中"}</strong></div>
          <p className="panel-kicker">目前角色：{piece === "red" ? "紅帥" : "黑卒"}</p>
          <h2>每一步都要有方向，<br />也要有規則理由。</h2>
          <p className="panel-copy">這裡只驗證紅帥與黑卒的方向與基本步法邊界，不涵蓋將帥照面、受將或被將局面。</p>

          <div className="direction-piece-tabs" role="group" aria-label="選擇測試角色">
            <button type="button" className={piece === "red" ? "is-active" : ""} onClick={() => selectPiece("red")} disabled={status === "moving"}>紅帥</button>
            <button type="button" className={piece === "black" ? "is-active" : ""} onClick={() => selectPiece("black")} disabled={status === "moving"}>黑卒</button>
          </div>
          {piece === "black" && <div className="black-start-tabs" role="group" aria-label="黑卒測試起點"><button type="button" className={blackStart === "beforeRiver" ? "is-active" : ""} onClick={() => selectBlackStart("beforeRiver")} disabled={status === "moving"}>未過河（4,3）</button><button type="button" className={blackStart === "afterRiver" ? "is-active" : ""} onClick={() => selectBlackStart("afterRiver")} disabled={status === "moving"}>已過河（4,5）</button></div>}

          <div className="direction-status-card">
            <div><span>目前座標</span><strong>（{position.x},{position.y}）</strong></div>
            <div><span>規則判定</span><strong>{status === "moving" ? "動畫中，鎖定控制" : "可測試正交一格"}</strong></div>
            <div><span>最後一次</span><strong>{lastResult}</strong></div>
          </div>

          <div className="direction-buttons" role="group" aria-label="四方向移動測試">
            {rules.map(({ direction, valid, reason }) => (
              <button key={direction} type="button" className={valid ? "direction-button is-valid" : "direction-button"} disabled={!valid || status === "moving"} onClick={() => move(direction)}>
                <strong>{DIRECTION_LABEL[piece][direction]}</strong><small>{valid ? reason : reason}</small>
              </button>
            ))}
          </div>
          <button type="button" className="direction-reset" onClick={reset}>重設到測試起點</button>

          <div className="feature-list direction-feature-list">
            <div><span className="feature-icon">✦</span><span><strong>紅帥</strong><small>只可在 x=3..5、y=7..9 九宮內正交一格</small></span></div>
            <div><span className="feature-icon">↓</span><span><strong>黑卒未過河</strong><small>只准畫面向下前進，不能後退或橫走</small></span></div>
            <div><span className="feature-icon">↔</span><span><strong>黑卒已過河</strong><small>可前進與左右橫走，永遠不能後退</small></span></div>
          </div>
          <p className="panel-note">方向動畫完成後會回到待機圖集；四張圖集各自保留每幀腳底錨點。本頁不是完整規則引擎。</p>
        </aside>
      </div>
    </main>
  );
}
