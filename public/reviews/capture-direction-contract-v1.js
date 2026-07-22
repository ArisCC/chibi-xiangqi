export function resolveHorizontalAttackFacing(attackerX, targetX, sourceFacing) {
  if (!Number.isFinite(attackerX) || !Number.isFinite(targetX)) {
    throw new Error("attackerX and targetX must be finite numbers");
  }
  if (attackerX === targetX) {
    throw new Error("horizontal attacks require different x positions");
  }
  if (sourceFacing !== "left" && sourceFacing !== "right") {
    throw new Error("sourceFacing must be left or right");
  }

  const direction = targetX > attackerX ? "right" : "left";
  return {
    direction,
    mirrored: direction !== sourceFacing,
  };
}
