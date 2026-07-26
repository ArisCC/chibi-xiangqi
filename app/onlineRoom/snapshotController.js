export function planOnlineSnapshotTransition({
  currentVersion,
  snapshotVersion,
  actions,
  animationActive,
}) {
  const resetTerminal = actions.some(
    (event) => event.type === "rematch" && event.version === snapshotVersion,
  );
  if (snapshotVersion < currentVersion) return { kind: "stale", action: null, resetTerminal: false };
  if (snapshotVersion === currentVersion) return { kind: "metadata", action: null, resetTerminal: false };
  if (animationActive) return { kind: "queue", action: null, resetTerminal };

  const unseenMoves = actions.filter(
    (event) => event.type === "move" && event.version > currentVersion,
  );
  if (
    currentVersion >= 0
    && unseenMoves.length === 1
    && unseenMoves[0].version === snapshotVersion
  ) {
    return { kind: "animate", action: unseenMoves[0].action, resetTerminal: false };
  }
  return { kind: "replace", action: null, resetTerminal };
}
