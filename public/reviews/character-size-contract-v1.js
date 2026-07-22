export const CHARACTER_SIZE_CONTRACT = Object.freeze({
  schemaVersion: 1,
  targetBodyHeightCells: 1.23,
  atlases: Object.freeze({
    "black-pawn-actions-v1": Object.freeze({
      sourceReferenceBodyHeightPx: 343,
      referenceFrame: Object.freeze({ row: 0, column: 0 }),
      excludesFromScale: Object.freeze(["spear", "attack-vfx"]),
    }),
    "black-pawn-directional-walk-v1": Object.freeze({
      sourceReferenceBodyHeightPx: 343,
      referenceFrame: Object.freeze({ row: 0, column: 0 }),
      excludesFromScale: Object.freeze(["spear"]),
    }),
    "red-cannon-attack-row-v1": Object.freeze({
      sourceReferenceBodyHeightPx: 431,
      referenceFrame: Object.freeze({ row: 0, column: 0 }),
      excludesFromScale: Object.freeze(["handheld-cannon-width", "back-cannon", "rocket-vfx"]),
    }),
    "red-cannon-defeat-row-v1": Object.freeze({
      sourceReferenceBodyHeightPx: 496,
      referenceFrame: Object.freeze({ row: 0, column: 0 }),
      excludesFromScale: Object.freeze(["handheld-cannon-width", "back-cannon", "impact-vfx", "dizzy-vfx"]),
    }),
  }),
});

export function getCharacterScale(atlasId, gridCellPx) {
  const atlas = CHARACTER_SIZE_CONTRACT.atlases[atlasId];
  if (!atlas) throw new Error(`Unknown character atlas: ${atlasId}`);
  if (!Number.isFinite(gridCellPx) || gridCellPx <= 0) {
    throw new Error("gridCellPx must be a positive finite number");
  }
  return (gridCellPx * CHARACTER_SIZE_CONTRACT.targetBodyHeightCells)
    / atlas.sourceReferenceBodyHeightPx;
}
