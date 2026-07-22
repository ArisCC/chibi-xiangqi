"use client";

import type { ReactNode } from "react";
import { XiangqiBoardRenderer, type BoardAction, type BoardAnimation, type BoardPiece, type BoardPoint, type BoardPieceDrawer } from "./XiangqiBoardRenderer";

export type GameMode = "single" | "online";

export type XiangqiGameShellProps = {
  mode: GameMode;
  onModeChange: (mode: GameMode) => void;
  pieces: readonly BoardPiece[];
  selectedPieceId?: string | null;
  legalActions?: readonly BoardAction[];
  animation?: BoardAnimation | null;
  onPointSelect?: (point: BoardPoint) => void;
  drawPiece?: BoardPieceDrawer;
  assetRevision?: number;
  turnLabel?: string;
  statusLabel?: string;
  roomLabel?: string;
  selectedLabel?: string;
  onReset?: () => void;
  onNewGame?: () => void;
  controls?: ReactNode;
  children?: ReactNode;
};

/**
 * Integration shell for the full engine/AI/room lanes. Domain state enters as
 * serializable pieces/actions; this component owns only mode/status layout.
 */
export function XiangqiGameShell({ mode, onModeChange, pieces, selectedPieceId, legalActions, animation, onPointSelect, drawPiece, assetRevision = 0, turnLabel = "紅方回合", statusLabel = "進行中", roomLabel = "單機練習", selectedLabel = "尚未選取", onReset, onNewGame, controls, children }: XiangqiGameShellProps) {
  return (
    <main className="xiangqi-game-shell" aria-label="Q版擬人化中國象棋完整遊戲">
      <header className="xiangqi-game-header"><div><span className="xiangqi-eyebrow">CHIBI XIANGQI · COMPLETE GAME</span><h1>小小棋營</h1><p>一盤真正可以思考、對戰與回來接著玩的中國象棋。</p></div><div className="xiangqi-header-status"><span className="xiangqi-status-dot" />{statusLabel}</div></header>
      <nav className="xiangqi-mode-selector" aria-label="選擇對戰模式"><button type="button" className={mode === "single" ? "is-active" : ""} aria-pressed={mode === "single"} onClick={() => onModeChange("single")}>單機對戰<small>和電腦下棋</small></button><button type="button" className={mode === "online" ? "is-active" : ""} aria-pressed={mode === "online"} onClick={() => onModeChange("online")}>連線對戰<small>建立或加入房間</small></button></nav>
      <div className="xiangqi-game-layout">
        <section className="xiangqi-board-card" aria-label="完整 9×10 棋盤"><div className="xiangqi-board-heading"><div><span>STANDARD XIANGQI · 32 PIECES</span><h2>楚河漢界，輪到你。</h2></div><strong>{turnLabel}</strong></div><XiangqiBoardRenderer pieces={pieces} selectedPieceId={selectedPieceId} legalActions={legalActions} animation={animation} onPointSelect={onPointSelect} drawPiece={drawPiece} assetRevision={assetRevision} /><div className="xiangqi-board-footer"><span>落點：交叉線</span><span>動作：先選棋子，再選亮點</span><span>狀態：{statusLabel}</span></div></section>
        <aside className="xiangqi-game-panel"><div className="xiangqi-room-card"><span>目前對局</span><strong>{roomLabel}</strong><small>{selectedLabel}</small></div>{controls}<div className="xiangqi-action-row"><button type="button" onClick={onReset} disabled={!onReset}>重設</button><button type="button" onClick={onNewGame} disabled={!onNewGame}>新局</button></div>{children}</aside>
      </div>
    </main>
  );
}
