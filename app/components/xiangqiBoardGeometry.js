export const XIANGQI_BATTLEFIELD_SOURCE = Object.freeze({
  width: 1190,
  height: 1322,
  files: Object.freeze([190, 291, 393, 494, 595, 696, 798, 899, 1000]),
  ranks: Object.freeze([210, 300, 390, 480, 570, 720, 810, 900, 990, 1080]),
  normalCell: 90,
});

function interpolateCoordinate(values, position) {
  if (position <= 0) return values[0];
  if (position >= values.length - 1) return values[values.length - 1];
  const start = Math.floor(position);
  const progress = position - start;
  return values[start] + (values[start + 1] - values[start]) * progress;
}

function nearestIndex(values, coordinate) {
  let nearest = 0;
  let distance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < values.length; index += 1) {
    const candidate = Math.abs(values[index] - coordinate);
    if (candidate < distance) {
      nearest = index;
      distance = candidate;
    }
  }
  return nearest;
}

export function getXiangqiBoardGeometry(width, height) {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new RangeError("Board viewport must have positive finite dimensions");
  }
  const source = XIANGQI_BATTLEFIELD_SOURCE;
  const scale = Math.min(width / source.width, height / source.height);
  const imageWidth = source.width * scale;
  const imageHeight = source.height * scale;
  const imageX = (width - imageWidth) / 2;
  const imageY = (height - imageHeight) / 2;
  const cell = source.normalCell * scale;
  const pointToCanvas = (point) => ({
    x: imageX + interpolateCoordinate(source.files, point.x) * scale,
    y: imageY + interpolateCoordinate(source.ranks, point.y) * scale,
  });
  const canvasToPoint = (canvasPoint) => {
    const sourceX = (canvasPoint.x - imageX) / scale;
    const sourceY = (canvasPoint.y - imageY) / scale;
    return { x: nearestIndex(source.files, sourceX), y: nearestIndex(source.ranks, sourceY) };
  };
  const origin = pointToCanvas({ x: 0, y: 0 });
  return {
    cell,
    originX: origin.x,
    originY: origin.y,
    imageRect: { x: imageX, y: imageY, width: imageWidth, height: imageHeight },
    pointToCanvas,
    canvasToPoint,
  };
}
