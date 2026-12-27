"use client";

import type { ReactNode } from "react";
import type { getTerminalPresentation } from "../domain/xiangqiTerminalPresentation.js";
import { type BoardAction, type BoardAnimation, type BoardPiece, type BoardPoint, type BoardPieceDrawer } from "./XiangqiBoardRenderer";
import { Xiangqi3DBoard } from "./Xiangqi3DBoard";
import { XiangqiTerminalDialog } from "./XiangqiTerminalDialog";
import { XiangqiCheckBanner } from "./XiangqiCheckBanner";
import type { getCheckPresentation } from "../domain/xiangqiCheckPresentation.js";

export type GameMode = "computer" | "hotseat" | "online";
type TerminalPresentation = ReturnType<typeof getTerminalPresentation>;
type CheckPresentation = NonNullable<ReturnType<typeof getCheckPresentation>>;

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
  onReset?: () => void;
  onNewGame?: () => void;
  terminalPresentation?: TerminalPresentation | null;
  checkPresentation?: CheckPresentation | null;
  onStatusClick?: () => void;
  onTerminalRematch?: () => void;
  onTerminalViewBoard?: () => void;
  rematchPending?: boolean;
  controls?: ReactNode;
  children?: ReactNode;
};

/**
 * Integration shell for the full engine/AI/room lanes. Domain state enters as
 * serializable pieces/actions; this component owns only mode/status layout.
 */
export function XiangqiGameShell({ mode, onModeChange, pieces, selectedPieceId, legalActions, animation, onPointSelect, drawPiece, assetRevision = 0, turnLabel = "紅方回合", statusLabel = "進行中", roomLabel = "電腦對戰", onReset, onNewGame, terminalPresentation = null, checkPresentation = null, onStatusClick, onTerminalRematch, onTerminalViewBoard, rematchPending = false, controls, children }: XiangqiGameShellProps) {
  return (
    <main className="xiangqi-game-shell" aria-label="Q版擬人化中國象棋完整遊戲">
      <header className="xiangqi-game-header"><div><span className="xiangqi-battle-kicker">楚河前線 · 微縮戰場</span><h1>小小棋營</h1><p className="xiangqi-battle-subtitle">兩軍列陣，一河為界。</p></div>{onStatusClick ? <button type="button" className="xiangqi-header-status" onClick={onStatusClick} aria-label="重新開啟終局戰報"><span className="xiangqi-status-dot" />{statusLabel}</button> : <div className="xiangqi-header-status"><span className="xiangqi-status-dot" />{statusLabel}</div>}</header>
      <nav className="xiangqi-mode-selector" aria-label="選擇對戰模式"><button type="button" className={mode === "computer" ? "is-active" : ""} aria-pressed={mode === "computer"} onClick={() => onModeChange("computer")}>電腦對戰</button><button type="button" className={mode === "hotseat" ? "is-active" : ""} aria-pressed={mode === "hotseat"} onClick={() => onModeChange("hotseat")}>同機雙人</button><button type="button" className={mode === "online" ? "is-active" : ""} aria-pressed={mode === "online"} onClick={() => onModeChange("online")}>連線對戰</button></nav>
      <div className="xiangqi-game-layout">
        <section className="xiangqi-board-card" aria-label="完整 9×10 棋盤"><div className="xiangqi-board-heading"><div><h2 className="xiangqi-visually-hidden">棋盤</h2></div><strong>{turnLabel}</strong></div><Xiangqi3DBoard pieces={pieces} selectedPieceId={selectedPieceId} legalActions={legalActions} animation={animation} onPointSelect={onPointSelect} drawPiece={drawPiece} assetRevision={assetRevision} />{checkPresentation && <XiangqiCheckBanner presentation={checkPresentation} />}</section>
        <aside className="xiangqi-game-panel"><div className="xiangqi-command-heading"><span>軍機處</span><h2>對局指揮</h2><p>點選將士，部署下一步。</p></div>{mode === "online" && <div className="xiangqi-room-card"><strong>{roomLabel}</strong></div>}{controls}<div className="xiangqi-action-row"><button type="button" onClick={onReset} disabled={!onReset}>重設</button><button type="button" onClick={onNewGame} disabled={!onNewGame}>新局</button></div>{children}</aside>
      </div>
      {terminalPresentation && onTerminalRematch && onTerminalViewBoard && <XiangqiTerminalDialog presentation={terminalPresentation} onRematch={onTerminalRematch} onViewBoard={onTerminalViewBoard} rematchPending={rematchPending} />}
    </main>
  );
}
