import assert from "node:assert/strict";
import test from "node:test";

import { getTerminalPresentation } from "../app/domain/xiangqiTerminalPresentation.js";

const TERMINAL_CASES = [
  { kind: "checkmate", sideToMove: "black", winner: "red", subtitle: "將死 · 黑方無法解將", tone: "red" },
  { kind: "stalemate", sideToMove: "black", winner: "red", subtitle: "困斃 · 黑方無棋可走", tone: "red" },
  { kind: "draw-repetition", sideToMove: "red", winner: null, subtitle: "三次重複 · 本局和棋", tone: "draw" },
  { kind: "draw-quiet", sideToMove: "red", winner: null, subtitle: "長打 · 本局和棋", tone: "draw" },
];

function statusFor({ kind, sideToMove, winner }) {
  return {
    kind,
    sideToMove,
    inCheck: kind === "checkmate",
    winner,
    isTerminal: true,
    legalActionCount: 0,
  };
}

test("terminal status presentation derives reason, winner tone, and action availability", () => {
  for (const terminalCase of TERMINAL_CASES) {
    for (const mode of ["computer", "hotseat", "online"]) {
      const presentation = getTerminalPresentation(statusFor(terminalCase), {
        mode,
        playerSide: mode === "computer" ? "red" : mode === "online" ? "black" : null,
      });

      assert.equal(presentation.kind, terminalCase.kind);
      assert.equal(presentation.label, "對局結束");
      assert.equal(presentation.subtitle, terminalCase.subtitle);
      assert.equal(presentation.tone, terminalCase.tone);
      assert.equal(presentation.winner, terminalCase.winner);
      assert.equal(presentation.winnerLabel, terminalCase.winner ? `${terminalCase.winner === "red" ? "紅" : "黑"}方` : null);
      assert.deepEqual(presentation.actions, {
        canRematch: true,
        rematchKind: mode === "online" ? "room-rematch" : "local-reset",
        canViewBoard: true,
      });
    }
  }
});

test("terminal presentation uses computer, shared-device, and online perspectives", () => {
  const redWin = statusFor({ kind: "stalemate", sideToMove: "black", winner: "red" });
  const blackWin = statusFor({ kind: "checkmate", sideToMove: "red", winner: "black" });
  const draw = statusFor({ kind: "draw-quiet", sideToMove: "red", winner: null });

  assert.equal(getTerminalPresentation(redWin, { mode: "computer", playerSide: "red" }).title, "你贏了");
  assert.equal(getTerminalPresentation(blackWin, { mode: "computer", playerSide: "red" }).title, "電腦獲勝");
  assert.equal(getTerminalPresentation(redWin, { mode: "hotseat", playerSide: null }).title, "紅方勝");
  assert.equal(getTerminalPresentation(blackWin, { mode: "hotseat", playerSide: null }).title, "黑方勝");
  assert.equal(getTerminalPresentation(redWin, { mode: "online", playerSide: "red" }).title, "你贏了");
  assert.equal(getTerminalPresentation(redWin, { mode: "online", playerSide: "black" }).title, "對手獲勝");
  assert.equal(getTerminalPresentation(blackWin, { mode: "online", playerSide: null }).title, "黑方勝");
  assert.equal(getTerminalPresentation(draw, { mode: "computer", playerSide: "red" }).title, "和棋");
  assert.equal(getTerminalPresentation(draw, { mode: "computer", playerSide: "red" }).winnerLabel, null);
  assert.equal(getTerminalPresentation(draw, { mode: "computer", playerSide: "red" }).subtitle, "長打 · 本局和棋");
});
