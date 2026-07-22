"use client";

import { useEffect, useRef, useState } from "react";
import redCommanderManifest from "../../character-assets/manifests/red-commander.json" with { type: "json" };
import blackPawnManifest from "../../character-assets/manifests/black-pawn.json" with { type: "json" };
import { resolveDirectionRender } from "../domain/directionRenderContract.js";
import {
  BLACK_PAWN_OPTICAL_PROFILE,
  getOpticalAtlasUrl,
  getOpticalFrame,
  RED_COMMANDER_OPTICAL_PROFILE,
} from "./opticalCharacterProfiles.js";

type Point = { x: number; y: number };
type DemoStatus = "awaitMove" | "moving" | "awaitCapture" | "attacking" | "complete";
type AssetState = "loading" | "ready" | "error";
type Animation = {
  kind: "move" | "attack";
  startedAt: number;
  duration: number;
  from: Point;
  to: Point;
};

const FULLBODY_SRC = getOpticalAtlasUrl(RED_COMMANDER_OPTICAL_PROFILE);
const BLACK_PAWN_SRC = getOpticalAtlasUrl(BLACK_PAWN_OPTICAL_PROFILE);
const CELL_SIZE = 384;
const ATLAS_BASELINE_Y = 370;
const BOARD_COLUMNS = 9;
const BOARD_ROWS = 10;

function getAnchorGrid(profile: { grid: { rows: number; columns: number } }) {
  return Object.fromEntries(
    Array.from({ length: profile.grid.rows }, (_, row) => [
      row,
      Array.from({ length: profile.grid.columns }, (_, column) => getOpticalFrame(profile, row, column).anchor),
    ]),
  ) as Record<number, ReadonlyArray<Point>>;
}

const ATLAS_CONTACT_ANCHORS = getAnchorGrid(RED_COMMANDER_OPTICAL_PROFILE);
const BLACK_CONTACT_ANCHORS = getAnchorGrid(BLACK_PAWN_OPTICAL_PROFILE);

const STATUS_LABELS: Record<DemoStatus, string> = {
  awaitMove: "等待第一步",
  moving: "小主公走路中",
  awaitCapture: "等待第二步",
  attacking: "攻擊動畫中",
  complete: "驗證完成",
};

const STATUS_DETAIL: Record<DemoStatus, string> = {
  awaitMove: "請讓紅帥向左走一步",
  moving: "由（4,9）前往（3,9）",
  awaitCapture: "位置已更新，可以攻擊黑卒",
  attacking: "揮劍後才移除被吃棋子",
  complete: "紅帥已落在（3,8）",
};

const INITIAL_BOARD = {
  red: { x: 4, y: 9 },
  black: { x: 3, y: 8 } as Point | null,
};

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
  const boardWidth = Math.min(width * 0.86, height * 0.82 * (8 / 9));
  const cell = boardWidth / 8;
  const boardHeight = cell * 9;
  const originX = (width - boardWidth) / 2;
  const originY = Math.max(26, (height - boardHeight) / 2 + 4);
  const px = (x: number) => originX + x * cell;
  const py = (y: number) => originY + y * cell;
  return { cell, originX, originY, pointToCanvas: (point: Point) => ({ x: px(point.x), y: py(point.y) }) };
}

function drawBoard(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const geometry = getBoardGeometry(width, height);
  const { cell, originX, originY } = geometry;
  const boardWidth = cell * 8;
  const boardHeight = cell * 9;

  ctx.save();
  ctx.shadowColor = "rgba(116, 66, 43, 0.18)";
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 10;
  drawRoundRect(ctx, originX - cell * 0.34, originY - cell * 0.34, boardWidth + cell * 0.68, boardHeight + cell * 0.68, cell * 0.28);
  ctx.fillStyle = "#f8cf91";
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = "rgba(125, 70, 47, 0.84)";
  ctx.lineWidth = Math.max(1.1, cell * 0.026);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const px = (x: number) => originX + x * cell;
  const py = (y: number) => originY + y * cell;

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
  // The two outer files remain continuous across the river edge.
  for (const x of [0, 8]) {
    ctx.beginPath();
    ctx.moveTo(px(x), py(4));
    ctx.lineTo(px(x), py(5));
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(px(3), py(0));
  ctx.lineTo(px(5), py(2));
  ctx.moveTo(px(5), py(0));
  ctx.lineTo(px(3), py(2));
  ctx.moveTo(px(3), py(7));
  ctx.lineTo(px(5), py(9));
  ctx.moveTo(px(5), py(7));
  ctx.lineTo(px(3), py(9));
  ctx.stroke();

  const markerPoints = [
    [1, 2], [7, 2], [1, 7], [7, 7],
    [2, 3], [4, 3], [6, 3], [2, 6], [4, 6], [6, 6],
  ];
  ctx.fillStyle = "rgba(125, 70, 47, 0.7)";
  for (const [x, y] of markerPoints) {
    ctx.beginPath();
    ctx.arc(px(x), py(y), Math.max(1.4, cell * 0.045), 0, Math.PI * 2);
    ctx.fill();
  }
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

function drawLegalHighlight(
  ctx: CanvasRenderingContext2D,
  point: Point,
  board: ReturnType<typeof drawBoard>,
  now: number,
  reducedMotion: boolean,
) {
  const center = board.pointToCanvas(point);
  const pulse = reducedMotion ? 0.9 : 0.78 + Math.sin(now / 250) * 0.12;
  ctx.save();
  ctx.globalAlpha = pulse;
  ctx.fillStyle = "rgba(237, 181, 59, 0.28)";
  ctx.strokeStyle = "#d7972e";
  ctx.lineWidth = Math.max(2, board.cell * 0.07);
  ctx.beginPath();
  ctx.arc(center.x, center.y, board.cell * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fff8df";
  ctx.beginPath();
  ctx.arc(center.x, center.y, board.cell * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCommander(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  point: Point,
  frame: number,
  row: number,
  board: ReturnType<typeof drawBoard>,
  alpha = 1,
  transform: { mirrorX: boolean; rotationRad: number } = { mirrorX: false, rotationRad: 0 },
) {
  const center = board.pointToCanvas(point);
  const size = board.cell * RED_COMMANDER_OPTICAL_PROFILE.recommendedRuntimeDisplayScale;
  const anchor = ATLAS_CONTACT_ANCHORS[row]?.[frame] ?? { x: CELL_SIZE / 2, y: ATLAS_BASELINE_Y };
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(center.x, center.y);
  ctx.rotate(transform.rotationRad);
  ctx.scale(transform.mirrorX ? -1 : 1, 1);
  if (image && image.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, frame * CELL_SIZE, row * CELL_SIZE, CELL_SIZE, CELL_SIZE, -(anchor.x / CELL_SIZE) * size, -(anchor.y / CELL_SIZE) * size, size, size);
  } else {
    ctx.fillStyle = "#df4f62";
    ctx.strokeStyle = "#fff4dc";
    ctx.lineWidth = Math.max(2, board.cell * 0.08);
    ctx.beginPath();
    ctx.arc(center.x, center.y - board.cell * 0.4, board.cell * 0.43, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#fff4dc";
    ctx.font = `900 ${Math.max(15, board.cell * 0.45)}px Arial, 'PingFang TC', sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("帥", center.x, center.y - board.cell * 0.4);
  }
  ctx.restore();
}

function drawBlackCommander(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  point: Point,
  frame: number,
  row: number,
  board: ReturnType<typeof drawBoard>,
  alpha = 1,
  scale = 1,
  transform: { mirrorX: boolean; rotationRad: number } = { mirrorX: false, rotationRad: 0 },
) {
  const center = board.pointToCanvas(point);
  const size = board.cell * BLACK_PAWN_OPTICAL_PROFILE.recommendedRuntimeDisplayScale * scale;
  const anchor = BLACK_CONTACT_ANCHORS[row]?.[frame] ?? { x: CELL_SIZE / 2, y: ATLAS_BASELINE_Y };
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(center.x, center.y);
  ctx.rotate(transform.rotationRad);
  ctx.scale(transform.mirrorX ? -1 : 1, 1);
  if (image && image.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, frame * CELL_SIZE, row * CELL_SIZE, CELL_SIZE, CELL_SIZE, -(anchor.x / CELL_SIZE) * size, -(anchor.y / CELL_SIZE) * size, size, size);
  } else {
    // Keep the error state honest without reviving the old circular token.
    ctx.fillStyle = "#34405d";
    ctx.font = `900 ${Math.max(15, board.cell * 0.44)}px Arial, 'PingFang TC', sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("卒", center.x, center.y);
  }
  ctx.restore();
}

export function ChessBoardDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const blackImageRef = useRef<HTMLImageElement | null>(null);
  const boardRef = useRef({ red: { ...INITIAL_BOARD.red }, black: INITIAL_BOARD.black ? { ...INITIAL_BOARD.black } : null });
  const animationRef = useRef<Animation | null>(null);
  const statusRef = useRef<DemoStatus>("awaitMove");
  const renderRef = useRef<((now: number) => void) | null>(null);
  const moveActionRef = useRef<() => void>(() => undefined);
  const attackActionRef = useRef<() => void>(() => undefined);
  const reducedMotionRef = useRef(false);
  const [status, setStatus] = useState<DemoStatus>("awaitMove");
  const [redPosition, setRedPosition] = useState<Point>({ ...INITIAL_BOARD.red });
  const [assetStates, setAssetStates] = useState<{ red: AssetState; black: AssetState }>({ red: "loading", black: "loading" });

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      queueMicrotask(() => setAssetStates({ red: "error", black: "error" }));
      return;
    }

    const image = new Image();
    const blackImage = new Image();
    imageRef.current = image;
    blackImageRef.current = blackImage;
    let disposed = false;
    image.onload = () => {
      if (!disposed) {
        setAssetStates((current) => ({ ...current, red: "ready" }));
        renderRef.current?.(performance.now());
      }
    };
    image.onerror = () => {
      if (!disposed) setAssetStates((current) => ({ ...current, red: "error" }));
    };
    blackImage.onload = () => {
      if (!disposed) {
        setAssetStates((current) => ({ ...current, black: "ready" }));
        renderRef.current?.(performance.now());
      }
    };
    blackImage.onerror = () => {
      if (!disposed) setAssetStates((current) => ({ ...current, black: "error" }));
    };
    image.src = FULLBODY_SRC;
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
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);
    reducedMotionRef.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const canvasClick = (event: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
      const board = getBoardGeometry(rect.width, rect.height);
      const target = statusRef.current === "awaitMove" ? { x: 3, y: 9 } : statusRef.current === "awaitCapture" ? { x: 3, y: 8 } : null;
      if (!target) return;
      const center = board.pointToCanvas(target);
      if (Math.hypot(localX - center.x, localY - center.y) <= board.cell * 0.5) {
        if (statusRef.current === "awaitMove") moveActionRef.current();
        else attackActionRef.current();
      }
    };
    canvas.addEventListener("click", canvasClick);

    const render = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const board = drawBoard(ctx, width, height);
      if (statusRef.current === "awaitMove") {
        drawLegalHighlight(ctx, { x: 3, y: 9 }, board, now, reducedMotionRef.current);
      }
      const animation = animationRef.current;
      let movingPoint: Point | null = null;
      let movingFrame = 0;
      let movingRow = 1;
      let blackAlpha = 1;
      let blackScale = 1;
      let blackFrame = reducedMotionRef.current ? 0 : Math.floor(now / 240) % 4;
      let blackRow = 0;

      if (animation) {
        const progress = Math.min(1, (now - animation.startedAt) / animation.duration);
        if (animation.kind === "move") {
          const eased = easeInOut(progress);
          movingPoint = {
            x: animation.from.x + (animation.to.x - animation.from.x) * eased,
            y: animation.from.y + (animation.to.y - animation.from.y) * eased,
          };
          movingFrame = Math.floor(progress * 4) % 4;
          movingRow = 1;
        } else {
          const travel = progress < 0.72 ? 0 : easeInOut((progress - 0.72) / 0.28);
          movingPoint = {
            x: animation.from.x + (animation.to.x - animation.from.x) * travel,
            y: animation.from.y + (animation.to.y - animation.from.y) * travel,
          };
          movingFrame = Math.min(3, Math.floor(progress * 4));
          movingRow = 2;
          // Keep black's logical piece until the final attack frame. The
          // defeated atlas starts only at impact, then fades very slightly at
          // the end rather than disappearing before its last pose.
          if (progress >= 0.62) {
            const hitProgress = Math.max(0, Math.min(1, (progress - 0.62) / 0.38));
            blackRow = 3;
            blackFrame = Math.min(3, Math.floor(hitProgress * 4));
            const fadeProgress = Math.max(0, Math.min(1, (hitProgress - 0.85) / 0.15));
            blackAlpha = 1 - 0.16 * easeInOut(fadeProgress);
            blackScale = 1 - 0.05 * easeInOut(fadeProgress);
          }
        }
        if (progress >= 1) {
          animationRef.current = null;
          if (animation.kind === "move") {
            statusRef.current = "awaitCapture";
            setStatus("awaitCapture");
          } else {
            boardRef.current = { red: { ...INITIAL_BOARD.black! }, black: null };
            statusRef.current = "complete";
            setStatus("complete");
          }
          movingPoint = null;
        }
      }

      const animationTransform = animation ? resolveDirectionRender(animation, redCommanderManifest.orientationContract.action) : null;
      if (boardRef.current.black) {
        const targetTransform = animation?.kind === "attack"
          ? resolveDirectionRender(animation, blackPawnManifest.orientationContract.action)
          : { mirrorX: false, rotationRad: 0 };
        drawBlackCommander(ctx, blackImageRef.current, boardRef.current.black, blackFrame, blackRow, board, blackAlpha, blackScale, targetTransform);
      }
      if (movingPoint) {
        drawCommander(ctx, imageRef.current, movingPoint, movingFrame, movingRow, board, 1, animationTransform ?? undefined);
      } else if (statusRef.current !== "complete") {
        drawCommander(ctx, imageRef.current, boardRef.current.red, 0, 0, board);
      }
      // Once the capture is committed, the character returns to a grounded idle pose.
      if (statusRef.current === "complete") {
        drawCommander(ctx, imageRef.current, boardRef.current.red, 0, 0, board);
      }
    };
    renderRef.current = render;
    render(performance.now());

    let frameId = 0;
    const tick = (now: number) => {
      render(now);
      if (!reducedMotionRef.current || animationRef.current) frameId = window.requestAnimationFrame(tick);
    };
    if (!reducedMotionRef.current) frameId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      image.onload = null;
      image.onerror = null;
      blackImage.onload = null;
      blackImage.onerror = null;
      canvas.removeEventListener("click", canvasClick);
      imageRef.current = null;
      blackImageRef.current = null;
      renderRef.current = null;
    };
  }, []);

  const updateStatus = (next: DemoStatus) => {
    statusRef.current = next;
    setStatus(next);
  };

  const reset = () => {
    animationRef.current = null;
    boardRef.current = { red: { ...INITIAL_BOARD.red }, black: INITIAL_BOARD.black ? { ...INITIAL_BOARD.black } : null };
    setRedPosition({ ...INITIAL_BOARD.red });
    updateStatus("awaitMove");
    renderRef.current?.(performance.now());
  };

  const startMove = () => {
    if (statusRef.current !== "awaitMove") return;
    const from = { ...INITIAL_BOARD.red };
    const to = { x: 3, y: 9 };
    boardRef.current = { ...boardRef.current, red: to };
    setRedPosition(to);
    if (reducedMotionRef.current) {
      updateStatus("awaitCapture");
      renderRef.current?.(performance.now());
      return;
    }
    animationRef.current = { kind: "move", startedAt: performance.now(), duration: 780, from, to };
    updateStatus("moving");
    renderRef.current?.(performance.now());
  };

  const startAttack = () => {
    if (statusRef.current !== "awaitCapture") return;
    const from = { x: 3, y: 9 };
    const to = { x: 3, y: 8 };
    boardRef.current = { ...boardRef.current, red: to };
    setRedPosition(to);
    if (reducedMotionRef.current) {
      boardRef.current = { red: to, black: null };
      updateStatus("complete");
      renderRef.current?.(performance.now());
      return;
    }
    animationRef.current = { kind: "attack", startedAt: performance.now(), duration: 1060, from, to };
    updateStatus("attacking");
    renderRef.current?.(performance.now());
  };

  useEffect(() => {
    moveActionRef.current = startMove;
    attackActionRef.current = startAttack;
  });

  const moveEnabled = status === "awaitMove";
  const attackEnabled = status === "awaitCapture";
  const assetsLoading = assetStates.red === "loading" || assetStates.black === "loading";
  const assetsError = assetStates.red === "error" || assetStates.black === "error";

  return (
    <main className="commander-app chess-demo-app" aria-label="棋盤整合驗證">
      <header className="commander-topbar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">楚</span>
          <div>
            <p className="eyebrow">中國象棋 · 棋盤整合驗證</p>
            <h1>紅方小主公上棋盤</h1>
          </div>
        </div>
        <div className="topbar-status"><span className="status-dot" /> 只驗證兩步互動</div>
      </header>

      <div className="commander-layout chess-demo-layout">
        <section className="commander-stage-card chess-stage-card" aria-label="9×10 中國象棋棋盤">
          <div className="stage-heading">
            <div>
              <p className="stage-kicker">棋盤整合驗證 / 9×10 交叉線</p>
              <h2>紅方在下，棋子落交點</h2>
            </div>
            <span className="stage-chip">雙圖集 · 各16格錨點</span>
          </div>
          <div ref={stageRef} className="commander-canvas-wrap chess-canvas-wrap">
            <canvas ref={canvasRef} className="commander-canvas chess-canvas" aria-label="可操作的 9×10 中國象棋棋盤" />
            {assetsLoading && <div className="asset-message">載入紅帥與黑卒完整人物圖集…</div>}
            {assetsError && <div className="asset-message is-error">至少一張人物圖集載入失敗；仍可查看棋盤與狀態流程。</div>}
            <div className="layer-note"><span aria-hidden="true">⌁</span> 點擊金色亮點 · 雙角色腳底貼合交點</div>
          </div>
          <div className="stage-footer">
            <span><i className="legend-dot legend-red" /> 紅帥圖集（4,9）</span>
            <span><i className="legend-dot legend-teal" /> 黑卒圖集（3,8）</span>
            <span><i className="legend-dot legend-gold" /> 楚河漢界</span>
          </div>
        </section>

        <aside className="commander-panel chess-demo-panel">
          <div className="quality-badge"><span>✦</span> 棋盤整合驗證 <strong>{status === "complete" ? "完成" : "進行中"}</strong></div>
          <p className="panel-kicker">目前狀態：{STATUS_LABELS[status]}</p>
          <h2>先確認他能走到點上，<br />再確認攻擊會吃子。</h2>
          <p className="panel-copy">兩名角色各自使用 4×4 完整人物圖集與 16 組腳底錨點；攻擊命中後才依序播放黑卒被吃流程，不宣稱完整象棋規則。</p>

          <div className="chess-status-card">
            <div><span>棋盤狀態</span><strong>{STATUS_DETAIL[status]}</strong></div>
            <div><span>紅帥座標</span><strong>（{redPosition.x},{redPosition.y}）</strong></div>
            <div><span>下一步</span><strong>{status === "awaitMove" ? "移動至（3,9）" : status === "awaitCapture" ? "攻擊（3,8）" : status === "complete" ? "可重新演示" : "等待動畫完成"}</strong></div>
          </div>

          <div className="chess-actions" role="group" aria-label="棋盤驗證控制">
            <button type="button" className="chess-action primary" onClick={startMove} disabled={!moveEnabled}>第一步：走到（3,9）</button>
            <button type="button" className="chess-action secondary" onClick={startAttack} disabled={!attackEnabled}>第二步：攻擊（3,8）</button>
            <button type="button" className="chess-reset" onClick={reset}>重設驗證</button>
          </div>

          <div className="feature-list chess-feature-list">
            <div><span className="feature-icon">＋</span><span><strong>合法亮點</strong><small>第一步只亮出左側相鄰交點</small></span></div>
            <div><span className="feature-icon">▦</span><span><strong>雙角色圖集</strong><small>紅帥與黑卒各有16格錨點</small></span></div>
            <div><span className="feature-icon">⚔</span><span><strong>被吃流程</strong><small>驚嚇、踉蹌、暈坐、睡著後移除</small></span></div>
          </div>

          <p className="panel-note">支援鍵盤操作與系統減少動態偏好；狀態與棋盤資料彼此獨立。</p>
        </aside>
      </div>
    </main>
  );
}
