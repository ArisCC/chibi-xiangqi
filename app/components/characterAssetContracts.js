import {
  CHARACTER_SIZE_CONTRACT,
  deriveAtlasRenderScale,
  getCanonicalAtlasRenderScale,
} from "../../public/reviews/character-size-contract-v1.js";

export { CHARACTER_SIZE_CONTRACT, deriveAtlasRenderScale, getCanonicalAtlasRenderScale };

export const TARGET_BODY_HEIGHT_CELLS = CHARACTER_SIZE_CONTRACT.targetBodyHeightCells;
export const CANONICAL_BODY_HEIGHT_PX = CHARACTER_SIZE_CONTRACT.canonicalAtlasBodyHeightPx;

export function getRenderedFrameBounds(
  frame,
  point,
  { cellPx, renderScale },
) {
  const size = cellPx * renderScale;
  const originX = point.x - (frame.anchor.x / cellPx) * size;
  const originY = point.y - (frame.anchor.y / cellPx) * size;
  return {
    left: originX + (frame.visibleBounds.left / cellPx) * size,
    top: originY + (frame.visibleBounds.top / cellPx) * size,
    right: originX + (frame.visibleBounds.right / cellPx) * size,
    bottom: originY + (frame.visibleBounds.bottom / cellPx) * size,
  };
}
