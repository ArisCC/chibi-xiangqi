import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { getManifestOrientationContract } from "../app/domain/directionRenderContract.js";
import { framesFromAnchorDocument, resolveRuntimeRender } from "../app/domain/runtimeRenderContract.js";

const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

function command(direction) {
  const vectors = { down: { x: 0, y: 1 }, up: { x: 0, y: -1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
  return { from: { x: 4, y: 5 }, to: { x: 4 + vectors[direction].x, y: 5 + vectors[direction].y } };
}

function formalRole(manifest, actionAnchors, walkAnchors) {
  const action = manifest.atlases.find((atlas) => atlas.kind === "action");
  const walk = manifest.atlases.find((atlas) => atlas.kind === "directional_walk");
  return {
    characterId: manifest.characterId,
    atlases: {
      action: {
        path: `/${action.path.replace(/^public\//, "")}`,
        frames: framesFromAnchorDocument(actionAnchors),
        orientationContract: getManifestOrientationContract(manifest, "action"),
      },
      walk: {
        path: `/${walk.path.replace(/^public\//, "")}`,
        frames: framesFromAnchorDocument(walkAnchors),
        orientationContract: getManifestOrientationContract(manifest, "walk"),
      },
    },
  };
}

const redCommander = await readJson("character-assets/manifests/red-commander.json");
const redCommanderActionAnchors = await readJson("character-assets/anchors/red-commander-actions-v4.json");
const redCommanderWalkAnchors = await readJson("character-assets/anchors/red-commander-directional-walk-v1.json");
const overrides = await readJson("app/components/actionSheetReviewOverrides.json");

test("walk uses horizontal mirror when its native walk art faces left", () => {
  const role = formalRole(redCommander, redCommanderActionAnchors, redCommanderWalkAnchors);
  for (const direction of ["up", "down", "left", "right"]) {
    const render = resolveRuntimeRender(role, "walk", 0.35, command(direction));
    assert.equal(render.atlasKey, "action", direction);
    assert.equal(render.atlasPath, "/characters/red-commander-fullbody-actions-v4.png", direction);
    assert.equal(render.row, 1, direction);
    assert.deepEqual(render.frame.anchor, {
      x: redCommanderActionAnchors.frames["1"][1].x,
      y: redCommanderActionAnchors.frames["1"][1].y,
    }, direction);
    assert.equal(render.renderDirection.renderMode, direction === "left" || direction === "right" ? "horizontal-mirror" : "front-facing", direction);
    assert.equal(render.mirrorX, direction === "right", direction);
    assert.equal(render.rotationRad, 0, direction);
  }
});

test("attack keeps target-facing direction while walk only mirrors horizontally", () => {
  const role = formalRole(redCommander, redCommanderActionAnchors, redCommanderWalkAnchors);
  const attack = resolveRuntimeRender(role, "attack", 0.5, command("up"));
  const right = resolveRuntimeRender(role, "walk", 0.5, command("right"));

  assert.equal(attack.atlasKey, "action");
  assert.equal(attack.row, 2);
  assert.equal(attack.atlasPath, "/characters/red-commander-fullbody-actions-v4.png");
  assert.equal(right.atlasKey, "action");
  assert.equal(right.row, 1);
  assert.equal(right.mirrorX, true);
  assert.equal(right.renderDirection.renderMode, "horizontal-mirror");
});

test("review-only action sheet keeps horizontal facing and front-facing vertical walk", () => {
  const entry = overrides.characters.find((candidate) => candidate.characterId === "red-advisor");
  const frames = entry.frames.map((frame) => ({ row: frame.row, column: frame.column, anchor: frame.anchor }));
  const role = {
    characterId: entry.characterId,
    atlases: {
      action: { path: entry.atlasPath, frames, orientationContract: entry.actionContract },
      walk: { path: entry.atlasPath, frames, orientationContract: entry.actionContract, verticalFallbackPhase: "idle" },
    },
  };
  const up = resolveRuntimeRender(role, "walk", 0.5, command("up"));
  const right = resolveRuntimeRender(role, "walk", 0.5, command("right"));

  assert.equal(up.atlasKey, "action");
  assert.equal(up.phase, "walk");
  assert.equal(up.row, 1);
  assert.equal(up.mirrorX, false);
  assert.equal(up.rotationRad, 0);
  assert.equal(up.renderDirection.renderMode, "front-facing");
  assert.equal(right.atlasKey, "action");
  assert.equal(right.phase, "walk");
  assert.equal(right.row, 1);
  assert.equal(right.mirrorX, true);
  assert.equal(right.renderDirection.renderMode, "horizontal-mirror");
});
