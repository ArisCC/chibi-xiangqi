export const CHARACTER_SIZE_CONTRACT = Object.freeze({
  schemaVersion: 1,
  targetBodyHeightCells: 1.23,
  canonicalAtlasBodyHeightPx: 343,
  canonicalAtlasCellPx: 384,
  atlases: Object.freeze({
    "black-pawn-actions-v1": Object.freeze({
      sourceReferenceBodyHeightPx: 343,
      canonicalBodyHeightPx: 343,
      referenceFrame: Object.freeze({ row: 0, column: 0 }),
      excludesFromScale: Object.freeze(["spear", "attack-vfx"]),
    }),
    "black-pawn-directional-walk-v1": Object.freeze({
      sourceReferenceBodyHeightPx: 343,
      canonicalBodyHeightPx: 343,
      referenceFrame: Object.freeze({ row: 0, column: 0 }),
      excludesFromScale: Object.freeze(["spear"]),
    }),
    "red-cannon-actions-v1": Object.freeze({
      sourceReferenceBodyHeightPx: 343,
      canonicalBodyHeightPx: 343,
      referenceFrame: Object.freeze({ row: 0, column: 0 }),
      excludesFromScale: Object.freeze(["back-cannon", "handheld-cannon", "rocket-flame", "impact-vfx", "dizzy-vfx"]),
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

export function deriveAtlasRenderScale(
  targetBodyHeightCells = CHARACTER_SIZE_CONTRACT.targetBodyHeightCells,
  canonicalBodyHeightPx = CHARACTER_SIZE_CONTRACT.canonicalAtlasBodyHeightPx,
  atlasCellPx = CHARACTER_SIZE_CONTRACT.canonicalAtlasCellPx,
) {
  if (![targetBodyHeightCells, canonicalBodyHeightPx, atlasCellPx].every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error("atlas body-height inputs must be positive finite numbers");
  }
  return (targetBodyHeightCells * atlasCellPx) / canonicalBodyHeightPx;
}

export function getCanonicalAtlasRenderScale(atlasId) {
  const atlas = CHARACTER_SIZE_CONTRACT.atlases[atlasId];
  if (!atlas) throw new Error(`Unknown character atlas: ${atlasId}`);
  return deriveAtlasRenderScale(
    CHARACTER_SIZE_CONTRACT.targetBodyHeightCells,
    atlas.canonicalBodyHeightPx,
    CHARACTER_SIZE_CONTRACT.canonicalAtlasCellPx,
  );
}
