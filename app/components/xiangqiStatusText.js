const SIDE_NAME = Object.freeze({ red: "紅方", black: "黑方" });

function winnerName(winner) {
  const name = SIDE_NAME[winner];
  if (!name) throw new TypeError("A terminal Xiangqi status must identify its winner.");
  return name;
}

/** Formats the engine status for the user-visible game status labels. */
export function formatXiangqiStatus(status) {
  if (status.kind === "checkmate") return `將死：${winnerName(status.winner)}勝`;
  if (status.kind === "stalemate") return `困斃：${winnerName(status.winner)}勝`;
  if (status.kind === "draw-repetition") return "三次重複：和棋";
  if (status.kind === "draw-quiet") return "長打 120 回合：和棋";
  if (status.kind === "check") return `${SIDE_NAME[status.sideToMove]}被將軍`;
  return "進行中";
}
