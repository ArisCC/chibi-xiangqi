"use client";

import { useEffect, useRef } from "react";
import { getXiangqiBoardGeometry } from "./xiangqiBoardGeometry.js";
import { xiangqiBattlefieldImageCache } from "./xiangqiBattlefieldImage.js";

export type BoardPoint = { x: number; y: number };
export type BoardPiece = { id: string; side: "red" | "black"; type: string; position: BoardPoint };
export type BoardAction = { to: BoardPoint; type?: "move" | "capture" | string };
export type BoardAnimation = { actorId: string; from: BoardPoint; to: BoardPoint; type?: string; capture?: { targetId: string } | null; progress?: number; durationMs?: number };
export type BoardPieceDrawInfo = { phase: "idle" | "walk" | "attack" | "defeat"; progress: number; animation: BoardAnimation | null };
export type BoardPieceDrawer = (ctx: CanvasRenderingContext2D, piece: BoardPiece, center: { x: number; y: number }, cell: number, selected: boolean, info: BoardPieceDrawInfo) => void;

type Props = {
  pieces: readonly BoardPiece[];
  selectedPieceId?: string | null;
  legalActions?: readonly BoardAction[];
  animation?: BoardAnimation | null;
  onPointSelect?: (point: BoardPoint) => void;
  drawPiece?: BoardPieceDrawer;
  assetRevision?: number;
  ariaLabel?: string;
};

const LABELS: Record<string, { red: string; black: string }> = {
  general: { red: "帥", black: "將" },
  advisor: { red: "仕", black: "士" },
  elephant: { red: "相", black: "象" },
  horse: { red: "傌", black: "馬" },
  rook: { red: "俥", black: "車" },
  cannon: { red: "炮", black: "砲" },
  pawn: { red: "兵", black: "卒" },
};

function drawBoard(ctx: CanvasRenderingContext2D, width: number, height: number, battlefield: HTMLImageElement | null) {
  const board = getXiangqiBoardGeometry(width, height);
  if (battlefield?.complete && battlefield.naturalWidth > 0) {
    const image = board.imageRect;
    ctx.drawImage(battlefield, image.x, image.y, image.width, image.height);
    return board;
  }
  const { cell, originX, originY } = board;
  const px = (x: number) => originX + x * cell;
  const py = (y: number) => originY + y * cell;
  ctx.save();
  ctx.fillStyle = "#f8cf91";
  ctx.strokeStyle = "rgba(125,70,47,.82)";
  ctx.lineWidth = Math.max(1, cell * 0.025);
  ctx.shadowColor = "rgba(81,45,30,.18)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  ctx.fillRect(originX - cell * 0.34, originY - cell * 0.34, cell * 8.68, cell * 9.68);
  ctx.shadowColor = "transparent";
  for (let y = 0; y < 10; y += 1) { ctx.beginPath(); ctx.moveTo(px(0), py(y)); ctx.lineTo(px(8), py(y)); ctx.stroke(); }
  for (let x = 0; x < 9; x += 1) {
    ctx.beginPath(); ctx.moveTo(px(x), py(0)); ctx.lineTo(px(x), py(4)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px(x), py(5)); ctx.lineTo(px(x), py(9)); ctx.stroke();
  }
  for (const x of [0, 8]) { ctx.beginPath(); ctx.moveTo(px(x), py(4)); ctx.lineTo(px(x), py(5)); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(px(3), py(0)); ctx.lineTo(px(5), py(2)); ctx.moveTo(px(5), py(0)); ctx.lineTo(px(3), py(2)); ctx.moveTo(px(3), py(7)); ctx.lineTo(px(5), py(9)); ctx.moveTo(px(5), py(7)); ctx.lineTo(px(3), py(9)); ctx.stroke();
  ctx.fillStyle = "rgba(125,70,47,.76)";
  ctx.font = `800 ${Math.max(12, cell * .3)}px Arial, 'PingFang TC', sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("楚 河", px(2.15), py(4.5)); ctx.fillText("漢 界", px(5.85), py(4.5));
  ctx.restore();
  return board;
}

function drawPiece(ctx: CanvasRenderingContext2D, piece: BoardPiece, center: { x: number; y: number }, cell: number, selected: boolean) {
  const radius = cell * .31;
  ctx.save();
  ctx.shadowColor = "rgba(69,43,32,.28)"; ctx.shadowBlur = cell * .12; ctx.shadowOffsetY = cell * .08;
  ctx.fillStyle = piece.side === "red" ? "#fff0d6" : "#e9edf7";
  ctx.strokeStyle = piece.side === "red" ? "#cf4d59" : "#34405d";
  ctx.lineWidth = Math.max(2, cell * .045);
  ctx.beginPath(); ctx.arc(center.x, center.y - cell * .08, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.shadowColor = "transparent";
  ctx.fillStyle = piece.side === "red" ? "#b63f51" : "#25314a";
  ctx.font = `900 ${Math.max(14, cell * .34)}px Arial, 'PingFang TC', sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(LABELS[piece.type]?.[piece.side] ?? "?", center.x, center.y - cell * .08);
  ctx.fillStyle = piece.side === "red" ? "#eb9b70" : "#9baacc";
  ctx.beginPath(); ctx.arc(center.x - cell * .1, center.y - cell * .17, Math.max(1.3, cell * .022), 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(center.x + cell * .1, center.y - cell * .17, Math.max(1.3, cell * .022), 0, Math.PI * 2); ctx.fill();
  if (selected) { ctx.strokeStyle = "#f1b847"; ctx.lineWidth = Math.max(2, cell * .065); ctx.beginPath(); ctx.arc(center.x, center.y - cell * .08, radius + cell * .09, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore();
}

export function XiangqiBoardRenderer({ pieces, selectedPieceId, legalActions = [], animation, onPointSelect, drawPiece: customDrawPiece, assetRevision = 0, ariaLabel = "9×10 中國象棋棋盤" }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<number | null>(null);
  const drawPieceRef = useRef<BoardPieceDrawer | undefined>(customDrawPiece);
  useEffect(() => { drawPieceRef.current = customDrawPiece; }, [customDrawPiece]);

  useEffect(() => {
    const canvas = canvasRef.current; const stage = stageRef.current; if (!canvas || !stage) return undefined;
    const ctx = canvas.getContext("2d"); if (!ctx) return undefined;
    let width = 1; let height = 1; let dpr = 1;
    const battlefield = xiangqiBattlefieldImageCache.get();
    const startedAt = animation ? performance.now() : 0;
    const render = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height);
      const board = drawBoard(ctx, width, height, battlefield);
      for (const action of legalActions) {
        const target = board.pointToCanvas(action.to); ctx.save(); ctx.fillStyle = action.type === "capture" ? "rgba(213,79,91,.28)" : "rgba(47,145,143,.24)"; ctx.strokeStyle = action.type === "capture" ? "#d54f5b" : "#2f918f"; ctx.lineWidth = Math.max(2, board.cell * .055); ctx.beginPath();
        if (action.type === "capture") ctx.arc(target.x, target.y, board.cell * .27, 0, Math.PI * 2); else ctx.rect(target.x - board.cell * .2, target.y - board.cell * .2, board.cell * .4, board.cell * .4);
        ctx.fill(); ctx.stroke(); ctx.restore();
      }
      const progress = Math.max(0, Math.min(1, animation?.progress ?? (animation ? (performance.now() - startedAt) / (animation.durationMs ?? 720) : 1)));
      const drawer = drawPieceRef.current ?? ((drawContext, piece, center, cell, selected) => drawPiece(drawContext, piece, center, cell, selected));
      for (const piece of pieces) {
        if (animation?.actorId === piece.id) continue;
        const phase = animation?.capture?.targetId === piece.id && progress < 1 ? "defeat" : "idle";
        drawer(ctx, piece, board.pointToCanvas(piece.position), board.cell, piece.id === selectedPieceId, { phase, progress, animation: animation ?? null });
      }
      for (const piece of pieces) {
        if (animation?.actorId !== piece.id) continue;
        const point = { x: animation.from.x + (animation.to.x - animation.from.x) * progress, y: animation.from.y + (animation.to.y - animation.from.y) * progress };
        const phase = animation.type === "capture" ? "attack" : "walk";
        drawer(ctx, piece, board.pointToCanvas(point), board.cell, piece.id === selectedPieceId, { phase, progress, animation });
      }
      if (animation && progress < 1) frameRef.current = window.requestAnimationFrame(render);
      else frameRef.current = null;
    };
    const resize = () => { const rect = stage.getBoundingClientRect(); width = Math.max(1, rect.width); height = Math.max(1, rect.height); dpr = Math.min(window.devicePixelRatio || 1, 2); canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); canvas.style.width = `${width}px`; canvas.style.height = `${height}px`; render(); };
    battlefield.addEventListener("load", render);
    const observer = new ResizeObserver(resize); observer.observe(stage); resize();
    return () => { battlefield.removeEventListener("load", render); observer.disconnect(); if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current); };
  }, [animation, assetRevision, legalActions, pieces, selectedPieceId]);

  const click = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onPointSelect) return; const rect = event.currentTarget.getBoundingClientRect(); const board = getXiangqiBoardGeometry(rect.width, rect.height); const point = board.canvasToPoint({ x: event.clientX - rect.left, y: event.clientY - rect.top }); if (point.x >= 0 && point.x < 9 && point.y >= 0 && point.y < 10) onPointSelect(point);
  };
  return <div ref={stageRef} className="xiangqi-board-renderer"><canvas ref={canvasRef} aria-label={ariaLabel} role="img" onClick={click} /></div>;
}
