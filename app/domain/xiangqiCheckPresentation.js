const SIDE_NAME = Object.freeze({ red: "紅方", black: "黑方" });

export function getCheckPresentation(status) {
  if (!status || status.kind !== "check" || status.isTerminal) return null;
  return Object.freeze({
    title: "將軍！",
    subtitle: `${SIDE_NAME[status.sideToMove]}正被將軍`,
    tone: status.sideToMove,
  });
}
