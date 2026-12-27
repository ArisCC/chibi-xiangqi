/** The game keeps its original 9 x 10 coordinates; only the renderer uses X/Z. */
export function boardPointToWorld(point) {
  return { x: point.x - 4, y: 0, z: point.y - 4.5 };
}

export function worldPointToBoard(point) {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return null;
  const x = Math.round(point.x + 4);
  const y = Math.round(point.z + 4.5);
  if (x < 0 || x > 8 || y < 0 || y > 9) return null;
  return { x, y };
}

export function isClickGesture(start, end, threshold = 6) {
  return Math.hypot(end.x - start.x, end.y - start.y) <= threshold;
}
