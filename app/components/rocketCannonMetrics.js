export const ROCKET_CANNON_PROTOTYPE_METRICS = Object.freeze({
  stripWidthPx: 1881,
  poseCount: 4,
  alphaThreshold: 32,
  idleVisibleHeightPx: 520,
  landingVisibleHeightPx: 521,
  targetVisibleHeightCells: 1.23,
});

export const ROCKET_CANNON_SETTLED_METRICS = Object.freeze({
  sourceWidthPx: 1254,
  sourceHeightPx: 1254,
  alphaThreshold: 64,
  contactThreshold: 64,
  visibleBounds: Object.freeze({ left: 341, top: 112, right: 903, bottom: 1069 }),
  visibleHeightPx: 957,
  contactBand: Object.freeze({
    rows: 10,
    left: 715,
    right: 828,
    top: 1059,
    bottom: 1068,
  }),
  // Same alpha-contact-band semantic as the accepted black-pawn anchors:
  // x is the measured contact-pixel centroid and y is the last contact row.
  // The board intersection is the support point itself; no transparent pad is
  // added between the feet and the intersection.
  anchor: Object.freeze({ x: 771.1, y: 1068 }),
  targetVisibleHeightCells: 1.23,
});

export function getRenderedVisibleHeightCells(widthCells, frameWidthPx, visibleHeightPx) {
  return widthCells * (visibleHeightPx / frameWidthPx);
}

export function deriveWidthCellsForVisibleHeight(targetHeightCells, frameWidthPx, visibleHeightPx) {
  return targetHeightCells * (frameWidthPx / visibleHeightPx);
}

const frameWidthPx = ROCKET_CANNON_PROTOTYPE_METRICS.stripWidthPx / ROCKET_CANNON_PROTOTYPE_METRICS.poseCount;
const referenceVisibleHeightPx = (
  ROCKET_CANNON_PROTOTYPE_METRICS.idleVisibleHeightPx
  + ROCKET_CANNON_PROTOTYPE_METRICS.landingVisibleHeightPx
) / 2;

/**
 * Calibrates the whole source frame from its measured alpha-visible person
 * height, rather than treating the frame's wide transparent/cannon footprint
 * as the character scale. One factor is shared by all four poses.
 */
export const ROCKET_CANNON_WIDTH_CELLS = deriveWidthCellsForVisibleHeight(
  ROCKET_CANNON_PROTOTYPE_METRICS.targetVisibleHeightCells,
  frameWidthPx,
  referenceVisibleHeightPx,
);

export const ROCKET_CANNON_SETTLED_WIDTH_CELLS = deriveWidthCellsForVisibleHeight(
  ROCKET_CANNON_SETTLED_METRICS.targetVisibleHeightCells,
  ROCKET_CANNON_SETTLED_METRICS.sourceWidthPx,
  ROCKET_CANNON_SETTLED_METRICS.visibleHeightPx,
);
