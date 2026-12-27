const SIDE_NAME = Object.freeze({ red: "紅方", black: "黑方" });

function terminalReason(status) {
  if (status.kind === "checkmate") return `將死 · ${SIDE_NAME[status.sideToMove]}無法解將`;
  if (status.kind === "stalemate") return `困斃 · ${SIDE_NAME[status.sideToMove]}無棋可走`;
  if (status.kind === "draw-repetition") return "三次重複 · 本局和棋";
  if (status.kind === "draw-quiet") return "長打 · 本局和棋";
  return null;
}

function winnerLabel(winner) {
  if (winner === null) return null;
  const label = SIDE_NAME[winner];
  if (!label) throw new TypeError("A terminal winner must be red or black.");
  return label;
}

function titleFor(winner, mode, playerSide) {
  if (winner === null) return "和棋";
  if (mode === "computer") return winner === playerSide ? "你贏了" : "電腦獲勝";
  if (mode === "hotseat") return `${SIDE_NAME[winner]}勝`;
  if (playerSide) return winner === playerSide ? "你贏了" : "對手獲勝";
  return `${SIDE_NAME[winner]}勝`;
}

/**
 * Maps an engine terminal status into the public, user-facing result-card
 * model. Rules stay in the engine; this seam only chooses language and tone.
 */
/** @param {import("./xiangqiTypes.js").GameStatus} status
 * @param {import("./xiangqiTypes.js").TerminalContext} [context] */
export function getTerminalPresentation(status, { mode = "computer", playerSide = null } = {}) {
  if (!status?.isTerminal) throw new TypeError("Terminal presentation requires a terminal status.");
  if (mode !== "computer" && mode !== "hotseat" && mode !== "online") throw new TypeError("Unknown Xiangqi presentation mode.");
  if (playerSide !== null && playerSide !== "red" && playerSide !== "black") {
    throw new TypeError("Player side must be red, black, or null.");
  }

  const subtitle = terminalReason(status);
  if (!subtitle) throw new TypeError(`Unsupported terminal status: ${status.kind}`);
  const winner = status.winner ?? null;
  const winnerText = winnerLabel(winner);
  return {
    kind: status.kind,
    label: "對局結束",
    title: titleFor(winner, mode, playerSide),
    subtitle,
    tone: winner ?? "draw",
    winner,
    winnerLabel: winnerText,
    actions: {
      canRematch: true,
      rematchKind: mode === "online" ? "room-rematch" : "local-reset",
      canViewBoard: true,
    },
  };
}
