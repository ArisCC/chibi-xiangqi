"use client";

import { useEffect, useRef, useState } from "react";

type MotionMode = "待機" | "走路" | "攻擊" | "被吃";
type AssetState = "loading" | "ready" | "error";

const FULLBODY_SRC = "/characters/red-commander-fullbody-actions-v4.png";
const CELL_SIZE = 384;
const ATLAS_BOTTOM_MARGIN = 14;
const COLUMNS = 4;

const ACTION_LABELS: Array<{ mode: MotionMode; hint: string; glyph: string }> = [
  { mode: "待機", hint: "呼吸與微笑", glyph: "✦" },
  { mode: "走路", hint: "原地踏步", glyph: "↝" },
  { mode: "攻擊", hint: "蓄力・揮擊", glyph: "⚔" },
  { mode: "被吃", hint: "倒下・復原", glyph: "✧" },
];

const ROW_BY_MODE: Record<MotionMode, number> = {
  待機: 0,
  走路: 1,
  攻擊: 2,
  被吃: 3,
};

function drawFrame(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  mode: MotionMode,
  frame: number,
  width: number,
  height: number,
) {
  const row = ROW_BY_MODE[mode];
  const sourceX = frame * CELL_SIZE;
  const sourceY = row * CELL_SIZE;
  const destinationSize = Math.min(width * 0.92, height * 0.88);
  const groundY = height * 0.9;
  const destinationX = (width - destinationSize) / 2;
  // v4 packs every opaque feet baseline at source y=370 (384−14), not at
  // the transparent cell edge. Map that shared atlas baseline to groundY.
  const baselineFraction = (CELL_SIZE - ATLAS_BOTTOM_MARGIN) / CELL_SIZE;
  const destinationY = groundY - baselineFraction * destinationSize;

  ctx.drawImage(
    image,
    sourceX,
    sourceY,
    CELL_SIZE,
    CELL_SIZE,
    destinationX,
    destinationY,
    destinationSize,
    destinationSize,
  );
}

function drawLoadingMark(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.save();
  ctx.fillStyle = "rgba(126, 72, 76, 0.72)";
  ctx.font = "700 13px Arial, 'PingFang TC', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("正在準備完整人物圖集…", width / 2, height * 0.44);
  ctx.restore();
}

function frameForMode(mode: MotionMode, elapsedSeconds: number, reducedMotion: boolean) {
  if (reducedMotion) {
    return { 待機: 0, 走路: 1, 攻擊: 2, 被吃: 3 }[mode];
  }

  if (mode === "待機") return Math.floor(elapsedSeconds * 4) % COLUMNS;
  if (mode === "走路") return Math.floor(elapsedSeconds * 7) % COLUMNS;
  if (mode === "攻擊") return Math.floor(elapsedSeconds * 5) % COLUMNS;

  // The defeated pose lingers on the curled final frame before replaying.
  return Math.min(3, Math.floor((elapsedSeconds * 3.5) % 5));
}

export function AnimatedCommander2D() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<MotionMode>("待機");
  const [replayNonce, setReplayNonce] = useState(0);
  const [assetState, setAssetState] = useState<AssetState>("loading");
  const modeRef = useRef(mode);
  const imageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const image = new Image();
    let disposed = false;
    imageRef.current = image;
    image.onload = () => {
      if (!disposed) setAssetState("ready");
    };
    image.onerror = () => {
      if (!disposed) setAssetState("error");
    };
    image.src = FULLBODY_SRC;
    return () => {
      disposed = true;
      image.onload = null;
      image.onerror = null;
      imageRef.current = null;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setAssetState("error");
      return;
    }

    const image = imageRef.current;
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
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const startedAt = performance.now();
    let frameId = 0;

    const render = (elapsedMs: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const floorY = height * 0.9;
      const unit = Math.min(width / 760, height / 1040);
      ctx.save();
      const floorGlow = ctx.createRadialGradient(width / 2, floorY, 8, width / 2, floorY, width * 0.46);
      floorGlow.addColorStop(0, "rgba(233, 112, 93, 0.18)");
      floorGlow.addColorStop(1, "rgba(233, 112, 93, 0)");
      ctx.fillStyle = floorGlow;
      ctx.beginPath();
      ctx.ellipse(width / 2, floorY + 6, width * 0.43, Math.max(20, height * 0.055), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(126, 72, 76, 0.15)";
      ctx.beginPath();
      ctx.ellipse(width / 2, floorY + 3, 126 * unit, 25 * unit, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const imageReady = Boolean(image && image.complete && image.naturalWidth > 0);
      const elapsedSeconds = elapsedMs / 1000;
      const activeMode = modeRef.current;
      if (imageReady && image) {
        drawFrame(ctx, image, activeMode, frameForMode(activeMode, elapsedSeconds, reducedMotion), width, height);
      } else {
        drawLoadingMark(ctx, width, height);
      }
    };

    const tick = () => {
      render(performance.now() - startedAt);
      if (!reducedMotion) frameId = window.requestAnimationFrame(tick);
    };
    render(reducedMotion ? 0 : performance.now() - startedAt);
    if (!reducedMotion) frameId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
    };
  }, [assetState, mode, replayNonce]);

  const selectMotion = (nextMode: MotionMode) => {
    modeRef.current = nextMode;
    setMode(nextMode);
    setReplayNonce((value) => value + 1);
  };

  return (
    <main className="commander-app" aria-label="紅方小主公完整人物逐格動畫試玩">
      <header className="commander-topbar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">楚</span>
          <div>
            <p className="eyebrow">中國象棋 · 角色動畫試玩</p>
            <h1>紅方小主公・動畫試玩</h1>
          </div>
        </div>
        <div className="topbar-status"><span className="status-dot" /> 等你驗收</div>
      </header>

      <div className="commander-layout">
        <section className="commander-stage-card" aria-label="4×4 完整人物逐格動畫舞台">
          <div className="stage-heading">
            <div>
              <p className="stage-kicker">紅方小主公 / 完整人物動畫</p>
              <h2>先看他怎麼動</h2>
            </div>
            <span className="stage-chip">4×4 完整人物逐格圖集</span>
          </div>
          <div ref={stageRef} className="commander-canvas-wrap">
            <canvas ref={canvasRef} className="commander-canvas" aria-label={`紅方小主公${mode}完整人物逐格動畫`} />
            {assetState === "loading" && <div className="asset-message">載入完整人物圖集…</div>}
            {assetState === "error" && <div className="asset-message is-error">完整人物圖集載入失敗，請重新整理再試。</div>}
            <div className="layer-note"><span aria-hidden="true">▦</span> 16 格逐格動畫</div>
          </div>
          <div className="stage-footer">
            <span><i className="legend-dot legend-red" /> 四行動作姿勢</span>
            <span><i className="legend-dot legend-teal" /> 固定完整人物</span>
          </div>
        </section>

        <aside className="commander-panel">
          <p className="panel-kicker">四段動作，請直接挑一個</p>
          <h2>每一格都是他，<br />不會拆開也不會漏接。</h2>
          <p className="panel-copy">4×4 完整人物逐格圖集，依序收錄待機、走路、攻擊與被吃。每格固定落在同一個舞台基準線上。</p>

          <div className="motion-block">
            <div className="motion-label"><span>動作控制</span><span className="motion-current">目前：{mode}</span></div>
            <div className="motion-buttons" role="group" aria-label="選擇角色動作">
              {ACTION_LABELS.map(({ mode: action, hint, glyph }) => (
                <button
                  key={action}
                  type="button"
                  className={mode === action ? "motion-button is-active" : "motion-button"}
                  aria-pressed={mode === action}
                  onClick={() => selectMotion(action)}
                >
                  <span className="motion-glyph" aria-hidden="true">{glyph}</span>
                  <span>{action}</span>
                  <small>{hint}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="feature-list">
            <div><span className="feature-icon">▦</span><span><strong>4×4 圖集</strong><small>16 格完整人物姿勢</small></span></div>
            <div><span className="feature-icon">↝</span><span><strong>逐格播放</strong><small>每種動作有自己的節奏</small></span></div>
            <div><span className="feature-icon">✦</span><span><strong>柔和復原</strong><small>被吃最後一格停留後重播</small></span></div>
          </div>

          <p className="panel-note">支援鍵盤操作與系統減少動態偏好；若系統偏好減少動態，點按後會停在代表性姿勢。</p>
        </aside>
      </div>
    </main>
  );
}
