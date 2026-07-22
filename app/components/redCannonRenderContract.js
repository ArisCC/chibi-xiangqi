export const RED_CANNON_ACTION_ROWS = Object.freeze({ idle: 0, walk: 1, attack: 2, defeat: 3 });

import redCannonManifest from "../../character-assets/manifests/red-cannon.json" with { type: "json" };
import { resolveDirectionRender } from "../domain/directionRenderContract.js";

const FRAME_COUNT = 4;

export function getRedCannonActionFrame(action, progress = 0) {
  if (action === "committed") return { row: RED_CANNON_ACTION_ROWS.idle, column: 0, effects: false };
  const row = RED_CANNON_ACTION_ROWS[action];
  if (row === undefined) throw new Error(`Unknown red cannon action: ${action}`);
  const clamped = Math.max(0, Math.min(0.999999, progress));
  return {
    row,
    column: Math.min(FRAME_COUNT - 1, Math.floor(clamped * FRAME_COUNT)),
    effects: action === "attack" || action === "defeat",
  };
}

/**
 * The accepted attack strip faces left. This function converts the engine's
 * AnimationCommand direction into a source-space mirror decision; UI endpoints
 * are never consulted by the renderer.
 */
export function getRedCannonFacing(direction) {
  if (!direction || !direction.facing) throw new Error("AnimationCommand direction is required");
  const result = resolveDirectionRender({ from: { x: 0, y: 0 }, to: { x: direction.dx, y: direction.dy } }, redCannonManifest.orientationContract.action);
  return { facing: result.facing, mirrorX: result.mirrorX };
}
