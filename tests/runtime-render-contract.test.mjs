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
const blackPawn = await readJson("character-assets/manifests/black-pawn.json");
const blackPawnActionAnchors = await readJson("character-assets/anchors/black-pawn-actions-v1.json");
const blackPawnWalkAnchors = await readJson("character-assets/anchors/black-pawn-directional-walk-v1.json");
const overrides = await readJson("app/components/actionSheetReviewOverrides.json");

test("red commander walk uses its directional atlas and declared up/down rows", () => {
  const role = formalRole(redCommander, redCommanderActionAnchors, redCommanderWalkAnchors);
  const up = resolveRuntimeRender(role, "walk", 0.35, command("up"));
  const down = resolveRuntimeRender(role, "walk", 0.35, command("down"));

  assert.equal(up.atlasKey, "walk");
  assert.equal(up.atlasPath, "/characters/red-commander-directional-walk-v1.png");
  assert.equal(up.row, 1);
  assert.deepEqual(up.frame.anchor, { x: redCommanderWalkAnchors.frames["1"][1].x, y: redCommanderWalkAnchors.frames["1"][1].y });
  assert.equal(up.rotationRad, 0);
  assert.equal(down.atlasKey, "walk");
  assert.equal(down.row, 0);
  assert.deepEqual(down.frame.anchor, { x: redCommanderWalkAnchors.frames["0"][1].x, y: redCommanderWalkAnchors.frames["0"][1].y });
  assert.equal(down.rotationRad, 0);
});

test("black pawn walk uses its formal directional atlas for both vertical render directions", () => {
  const role = formalRole(blackPawn, blackPawnActionAnchors, blackPawnWalkAnchors);
  const up = resolveRuntimeRender(role, "walk", 0.5, command("up"));
  const down = resolveRuntimeRender(role, "walk", 0.5, command("down"));

  assert.equal(up.atlasPath, "/characters/black-pawn-directional-walk-v1.png");
  assert.equal(up.row, 1);
  assert.deepEqual(up.frame.anchor, { x: blackPawnWalkAnchors.frames["1"][2].x, y: blackPawnWalkAnchors.frames["1"][2].y });
  assert.equal(up.rotationRad, 0);
  assert.equal(down.row, 0);
  assert.deepEqual(down.frame.anchor, { x: blackPawnWalkAnchors.frames["0"][2].x, y: blackPawnWalkAnchors.frames["0"][2].y });
  assert.equal(down.rotationRad, 0);
});

test("action phases stay on action atlas while directional horizontal walk rows remain available", () => {
  const role = formalRole(redCommander, redCommanderActionAnchors, redCommanderWalkAnchors);
  const attack = resolveRuntimeRender(role, "attack", 0.5, command("up"));
  const right = resolveRuntimeRender(role, "walk", 0.5, command("right"));

  assert.equal(attack.atlasKey, "action");
  assert.equal(attack.row, 2);
  assert.equal(attack.atlasPath, "/characters/red-commander-fullbody-actions-v4.png");
  assert.equal(right.atlasKey, "walk");
  assert.equal(right.row, 3);
  assert.equal(right.mirrorX, false);
});

test("review-only action sheet uses horizontal mirror and explicit vertical idle fallback", () => {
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
  assert.equal(up.phase, "idle");
  assert.equal(up.row, 0);
  assert.equal(up.mirrorX, false);
  assert.equal(up.rotationRad, 0);
  assert.equal(right.atlasKey, "walk");
  assert.equal(right.phase, "walk");
  assert.equal(right.row, 1);
  assert.equal(right.mirrorX, true);
});
