import { resolveDirectionRender } from "./directionRenderContract.js";

const ACTION_ROWS = Object.freeze({ idle: 0, walk: 1, attack: 2, defeat: 3 });
const PHASES = Object.freeze(["idle", "walk", "attack", "defeat"]);
function getWalkRenderContract(atlas) {
  const nativeFacing = atlas.orientationContract?.nativeFacing;
  return {
    nativeFacing: nativeFacing === "left" || nativeFacing === "right" ? nativeFacing : "front",
    horizontalMirror: "anchor-centered",
    verticalRepresentation: "front-facing",
  };
}

function clampProgress(progress) {
  return Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
}
function getAtlasSet(role) {
  if (role?.atlases?.action) return role.atlases;
  if (!role?.atlasPath || !Array.isArray(role.frames)) {
    throw new Error("Runtime role must declare action atlas frames");
  }
  const action = {
    key: "action",
    path: role.atlasPath,
    frames: role.frames,
    orientationContract: role.actionContract,
  };
  return { action, walk: action };
}

function findFrame(atlas, row, column) {
  return atlas.frames.find((frame) => frame.row === row && frame.column === column)
    ?? atlas.frames.find((frame) => frame.row === row && frame.column === 0)
    ?? atlas.frames[0];
}

function safeRenderDirection(command, contract) {
  const direction = resolveDirectionRender(command, contract);
  if (direction.supported) return { direction, renderDirection: direction };
  // A manifest may deliberately omit vertical attack art. Keep the phase and
  // action atlas, but use an explicit front-facing mitigation for rendering.
  return {
    direction,
    renderDirection: resolveDirectionRender(command, { ...contract, verticalRepresentation: "front-facing" }),
  };
}

/**
 * Public renderer seam: choose the atlas, frame row, semantic anchor and
 * direction from the animation phase and manifest-backed role contract.
 *
 * Every walk uses the action atlas' walk row. Horizontal movement follows a
 * declared left/right native facing with anchor-centered mirroring; vertical
 * and diagonal movement stays front-facing. Attack direction remains derived
 * from the target.
 */
export function resolveRuntimeRender(role, phase, progress = 0, command = null) {
  if (!PHASES.includes(phase)) throw new Error(`Unknown render phase: ${phase}`);
  const atlasSet = getAtlasSet(role);
  const atlasKey = "action";
  const atlas = atlasSet.action;
  const effectivePhase = phase;
  let direction = null;
  let renderDirection = null;

  if (command) {
    const orientationContract = phase === "walk"
      ? getWalkRenderContract(atlas)
      : atlas.orientationContract;
    ({ direction, renderDirection } = safeRenderDirection(command, orientationContract));
  }

  const column = effectivePhase === "idle" ? 0 : Math.min(3, Math.floor(clampProgress(progress) * 4));
  const row = ACTION_ROWS[effectivePhase];
  const frame = findFrame(atlas, row, column);
  if (!frame) throw new Error(`${role.characterId ?? "role"} has no frame for ${atlasKey}/${effectivePhase}/${row}/${column}`);

  return Object.freeze({
    atlasKey,
    atlasPath: atlas.path,
    requestedPhase: phase,
    phase: effectivePhase,
    frame,
    row: frame.row,
    column: frame.column,
    direction,
    renderDirection,
    mirrorX: renderDirection?.mirrorX ?? false,
    rotationRad: renderDirection?.rotationRad ?? 0,
  });
}

export function framesFromAnchorDocument(anchorDocument) {
  if (!anchorDocument?.frames) throw new Error("Directional atlas anchors are required");
  return Object.entries(anchorDocument.frames).flatMap(([row, frames]) => frames.map((anchor, column) => ({
    row: Number(row),
    column,
    anchor: { x: anchor.x, y: anchor.y },
  })));
}
