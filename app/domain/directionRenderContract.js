const VECTORS = Object.freeze({
  left: Object.freeze({ x: -1, y: 0 }),
  right: Object.freeze({ x: 1, y: 0 }),
  up: Object.freeze({ x: 0, y: -1 }),
  down: Object.freeze({ x: 0, y: 1 }),
});

const FACING_ANGLES = Object.freeze({ left: Math.PI, right: 0, up: -Math.PI / 2, down: Math.PI / 2 });
const DIRECTIONAL_ROWS = Object.freeze({ down: 0, up: 1, left: 2, right: 3 });

function shortestAngle(value) {
  let angle = value;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle <= -Math.PI) angle += Math.PI * 2;
  return angle;
}

function directionFromCommand(command) {
  const dx = Math.sign(command?.to?.x - command?.from?.x);
  const dy = Math.sign(command?.to?.y - command?.from?.y);
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0) || (dx !== 0 && dy !== 0)) {
    throw new Error("AnimationCommand must describe one orthogonal step");
  }
  const facing = dx < 0 ? "left" : dx > 0 ? "right" : dy < 0 ? "up" : "down";
  return { dx, dy, facing, axis: dx === 0 ? "column" : "row" };
}

/**
 * One renderer seam for every role. It deliberately derives direction from
 * command.from/to and ignores any UI-provided direction or mirror boolean.
 * All sprite transforms are later applied around the semantic foot-contact
 * origin, so horizontal mirror cannot move a character off its intersection.
 */
export function resolveDirectionRender(command, assetContract) {
  if (!assetContract || typeof assetContract.nativeFacing !== "string") {
    throw new Error("asset orientationContract.nativeFacing is required");
  }
  const direction = directionFromCommand(command);
  const targetVector = VECTORS[direction.facing];
  const rearVector = { x: targetVector.x === 0 ? 0 : -targetVector.x, y: targetVector.y === 0 ? 0 : -targetVector.y };
  const isHorizontal = direction.axis === "row";
  const nativeFacing = assetContract.nativeFacing;
  const horizontalMirror = assetContract.horizontalMirror === "anchor-centered";
  // `front` is an honest non-directional presentation. It must never be
  // treated as a horizontal source-facing side, otherwise a left/right move
  // would arbitrarily mirror one of the two targets.
  const mirrorX = isHorizontal && horizontalMirror && (nativeFacing === "left" || nativeFacing === "right") && nativeFacing !== direction.facing;
  const directionalRow = assetContract.directionalRows?.[direction.facing];

  if (directionalRow !== undefined) {
    return Object.freeze({
      supported: true,
      facing: direction.facing,
      axis: direction.axis,
      dx: direction.dx,
      dy: direction.dy,
      mirrorX: false,
      rotationRad: 0,
      renderMode: "directional-row",
      row: directionalRow,
      anchorMode: "foot-contact",
      rearVector,
      rearFacing: rearVector.x < 0 ? "left" : rearVector.x > 0 ? "right" : rearVector.y < 0 ? "up" : "down",
    });
  }

  if (isHorizontal) {
    return Object.freeze({
      supported: true,
      facing: direction.facing,
      axis: direction.axis,
      dx: direction.dx,
      dy: direction.dy,
      mirrorX,
      rotationRad: 0,
      renderMode: "horizontal-mirror",
      anchorMode: "foot-contact",
      rearVector,
      rearFacing: rearVector.x < 0 ? "left" : "right",
    });
  }

  if (assetContract.verticalRepresentation === "rotate-native-facing") {
    return Object.freeze({
      supported: true,
      facing: direction.facing,
      axis: direction.axis,
      dx: direction.dx,
      dy: direction.dy,
      mirrorX: false,
      rotationRad: shortestAngle(FACING_ANGLES[direction.facing] - FACING_ANGLES[nativeFacing]),
      renderMode: "rotated-native-facing",
      anchorMode: "foot-contact",
      rearVector,
      rearFacing: direction.facing === "up" ? "down" : "up",
    });
  }

  if (assetContract.verticalRepresentation === "front-facing") {
    return Object.freeze({
      supported: true,
      facing: direction.facing,
      axis: direction.axis,
      dx: direction.dx,
      dy: direction.dy,
      mirrorX: false,
      rotationRad: 0,
      renderMode: "front-facing",
      anchorMode: "foot-contact",
      rearVector,
      rearFacing: direction.facing === "up" ? "down" : "up",
    });
  }

  return Object.freeze({
    supported: false,
    facing: direction.facing,
    axis: direction.axis,
    dx: direction.dx,
    dy: direction.dy,
    mirrorX: false,
    rotationRad: 0,
    renderMode: "unsupported",
    reason: "vertical attack art is not declared",
    anchorMode: "foot-contact",
    rearVector,
    rearFacing: direction.facing === "up" ? "down" : "up",
  });
}

export const DIRECTION_VECTORS = VECTORS;

/**
 * Normalize both the original three-character manifests and the batch roster
 * manifests into the one direction contract consumed by renderers and gates.
 * A roster without true directional art is explicitly front-facing; it never
 * receives an invented mirror or rotation.
 */
export function getManifestOrientationContract(manifest, kind = "action") {
  const declared = manifest?.orientationContract?.[kind];
  if (declared) return declared;
  const atlas = manifest?.atlases?.find((entry) => entry.kind === kind);
  const roster = manifest?.roster;
  const capabilities = roster?.directionalCapabilities ?? atlas?.directionalCapabilities;
  const nativeFacing = roster?.nativeFacing ?? atlas?.nativeFacing ?? "front";
  const fullyDirectional = capabilities?.fullyDirectional === true;
  return {
    nativeFacing: nativeFacing === "left" || nativeFacing === "right" ? nativeFacing : "front",
    horizontalMirror: "anchor-centered",
    directionalRows: fullyDirectional ? DIRECTIONAL_ROWS : undefined,
    verticalRepresentation: fullyDirectional ? "directional-row" : "front-facing",
    rearEffectVector: "opposite-target",
  };
}
