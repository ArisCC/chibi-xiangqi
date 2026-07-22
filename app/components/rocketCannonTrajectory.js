/**
 * @typedef {{ x: number, y: number }} Point
 */

export const ROCKET_ARC_HEIGHT_CELLS = 1.65;

function clampProgress(progress) {
  return Math.max(0, Math.min(1, progress));
}

function normalizeAngle(angle) {
  let normalized = angle;
  while (normalized > Math.PI) normalized -= Math.PI * 2;
  while (normalized < -Math.PI) normalized += Math.PI * 2;
  return normalized;
}

/**
 * One direction source for pose orientation, trajectory and effects.
 * The source flight sprite faces right, so left travel requires mirroring.
 *
 * @param {Point} attacker
 * @param {Point} target
 */
export function getRocketTravelDirection(attacker, target) {
  const deltaX = target.x - attacker.x;
  const deltaY = target.y - attacker.y;
  const horizontalSign = deltaX < 0 ? -1 : 1;
  return {
    facing: horizontalSign < 0 ? "left" : "right",
    mirrorX: horizontalSign < 0,
    horizontalSign,
    angle: Math.atan2(deltaY, deltaX),
  };
}

/**
 * @param {Point} attacker
 * @param {Point} target
 * @param {number} progress
 */
export function getLinearTravelPoint(attacker, target, progress) {
  const t = clampProgress(progress);
  return {
    x: attacker.x + (target.x - attacker.x) * t,
    y: attacker.y + (target.y - attacker.y) * t,
  };
}

/**
 * @param {Point} attacker
 * @param {Point} target
 * @param {number} progress
 */
export function getRocketArcPoint(attacker, target, progress) {
  const t = clampProgress(progress);
  return {
    x: attacker.x + (target.x - attacker.x) * t,
    y: attacker.y + (target.y - attacker.y) * t - ROCKET_ARC_HEIGHT_CELLS * Math.sin(Math.PI * t),
  };
}

/**
 * @param {Point} attacker
 * @param {Point} target
 * @param {number} progress
 */
export function getRocketArcTangentAngle(attacker, target, progress) {
  const t = clampProgress(progress);
  const dx = target.x - attacker.x;
  const rawDy = (target.y - attacker.y) - ROCKET_ARC_HEIGHT_CELLS * Math.PI * Math.cos(Math.PI * t);
  const dy = Math.abs(rawDy) < 1e-12 ? 0 : rawDy;
  return Math.atan2(dy, dx);
}

/**
 * Rotation relative to the sprite's mirrored or unmirrored forward axis.
 *
 * @param {Point} attacker
 * @param {Point} target
 * @param {number} progress
 */
export function getRocketPoseRotation(attacker, target, progress) {
  const direction = getRocketTravelDirection(attacker, target);
  const poseForwardAngle = direction.mirrorX ? Math.PI : 0;
  return normalizeAngle(getRocketArcTangentAngle(attacker, target, progress) - poseForwardAngle);
}
