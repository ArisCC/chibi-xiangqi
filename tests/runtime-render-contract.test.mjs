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
const redCannon = await readJson("character-assets/manifests/red-cannon.json");
const redCannonActionAnchors = await readJson("character-assets/anchors/red-cannon-actions-v1.json");
const redCannonWalkAnchors = await readJson("character-assets/anchors/red-cannon-directional-walk-provisional-v1.json");
const overrides = await readJson("app/components/actionSheetReviewOverrides.json");
const directionalAttacks = await readJson("character-assets/contracts/directional-attack-v1.json");

function directionalAttack(characterId) {
  const entry = directionalAttacks.characters.find((candidate) => candidate.characterId === characterId);
  return {
    path: entry.atlasPath,
    cellSize: entry.cellSize,
    frames: entry.frames,
    orientationContract: entry.orientationContract,
  };
}

test("all fourteen roles resolve every attack direction through the independent attack atlas", () => {
  for (const entry of directionalAttacks.characters) {
    const role = {
      characterId: entry.characterId,
      atlases: {
        action: {
          path: "/unused-action.png",
          frames: [{ row: 0, column: 0, anchor: { x: 192, y: 368 } }],
          orientationContract: { nativeFacing: "front", verticalRepresentation: "front-facing" },
        },
        attack: directionalAttack(entry.characterId),
      },
    };
    for (const [direction, row] of Object.entries({ down: 0, up: 1, left: 2, right: 3 })) {
      const render = resolveRuntimeRender(role, "attack", 0.5, command(direction));
      assert.equal(render.atlasKey, "attack", `${entry.characterId}/${direction}`);
      assert.equal(render.atlasPath, entry.atlasPath, `${entry.characterId}/${direction}`);
      assert.equal(render.cellSize, 512, `${entry.characterId}/${direction}`);
      assert.equal(render.row, row, `${entry.characterId}/${direction}`);
      assert.equal(render.frame.anchor.y, 496, `${entry.characterId}/${direction}`);
      assert.equal(render.mirrorX, false, `${entry.characterId}/${direction}`);
      assert.equal(render.rotationRad, 0, `${entry.characterId}/${direction}`);
    }
  }
});

test("formal commander and pawn walk use their declared directional atlas rows", () => {
  const roles = [
    formalRole(redCommander, redCommanderActionAnchors, redCommanderWalkAnchors),
    formalRole(blackPawn, blackPawnActionAnchors, blackPawnWalkAnchors),
  ];
  const expectedRows = { down: 0, up: 1, left: 2, right: 3 };
  for (const role of roles) {
    for (const [direction, row] of Object.entries(expectedRows)) {
      const render = resolveRuntimeRender(role, "walk", 0.35, command(direction));
      assert.equal(render.atlasKey, "walk", `${role.characterId}/${direction}`);
      assert.match(render.atlasPath, /directional-walk-v1\.png$/, `${role.characterId}/${direction}`);
      assert.equal(render.row, row, `${role.characterId}/${direction}`);
      assert.equal(render.renderDirection.renderMode, "directional-row", `${role.characterId}/${direction}`);
      assert.equal(render.rotationRad, 0, `${role.characterId}/${direction}`);
    }
  }
});

test("captures select true four-direction attack art and keep attack semantics", () => {
  const roles = [
    formalRole(redCommander, redCommanderActionAnchors, redCommanderWalkAnchors),
    formalRole(blackPawn, blackPawnActionAnchors, blackPawnWalkAnchors),
  ];
  for (const role of roles) {
    role.atlases.attack = directionalAttack(role.characterId);
    for (const [direction, row] of Object.entries({ down: 0, up: 1, left: 2, right: 3 })) {
      const render = resolveRuntimeRender(role, "attack", 0.5, command(direction));
      assert.equal(render.atlasKey, "attack", `${role.characterId}/${direction}`);
      assert.equal(render.requestedPhase, "attack", `${role.characterId}/${direction}`);
      assert.equal(render.phase, "attack", `${role.characterId}/${direction}`);
      assert.equal(render.row, row, `${role.characterId}/${direction}`);
      assert.equal(render.renderDirection.renderMode, "directional-row", `${role.characterId}/${direction}`);
      assert.equal(render.mirrorX, false, `${role.characterId}/${direction}`);
      assert.equal(render.rotationRad, 0, `${role.characterId}/${direction}`);
    }
  }
});

test("cannon vertical walk and attack use upright fallbacks without rotating the side-facing art", () => {
  const role = formalRole(redCannon, redCannonActionAnchors, redCannonWalkAnchors);
  role.atlases.attack = directionalAttack(role.characterId);
  const walk = resolveRuntimeRender(role, "walk", 0.5, command("up"));
  assert.equal(walk.atlasKey, "walk");
  assert.equal(walk.row, 1);
  assert.equal(walk.renderDirection.renderMode, "front-facing");
  assert.equal(walk.rotationRad, 0);

  const attack = resolveRuntimeRender(role, "attack", 0.5, command("up"));
  assert.equal(attack.atlasKey, "attack");
  assert.equal(attack.phase, "attack");
  assert.equal(attack.row, 1);
  assert.equal(attack.renderDirection.renderMode, "directional-row");
  assert.equal(attack.rotationRad, 0);
});

test("review-only action sheet keeps horizontal facing and front-facing vertical walk", () => {
  const entry = overrides.characters.find((candidate) => candidate.characterId === "red-advisor");
  const frames = entry.frames.map((frame) => ({ row: frame.row, column: frame.column, anchor: frame.anchor }));
  const role = {
    characterId: entry.characterId,
    atlases: {
      action: { path: entry.atlasPath, frames, orientationContract: entry.actionContract },
      walk: { path: entry.atlasPath, frames, orientationContract: entry.actionContract, verticalFallbackPhase: "idle" },
      attack: directionalAttack(entry.characterId),
    },
  };
  const up = resolveRuntimeRender(role, "walk", 0.5, command("up"));
  const right = resolveRuntimeRender(role, "walk", 0.5, command("right"));

  assert.equal(up.atlasKey, "action");
  assert.equal(up.phase, "idle");
  assert.equal(up.row, 0);
  assert.equal(up.mirrorX, false);
  assert.equal(up.rotationRad, 0);
  assert.equal(up.renderDirection.renderMode, "front-facing");
  assert.equal(right.atlasKey, "walk");
  assert.equal(right.phase, "walk");
  assert.equal(right.row, 1);
  assert.equal(right.mirrorX, true);
  assert.equal(right.renderDirection.renderMode, "horizontal-mirror");

  const attack = resolveRuntimeRender(role, "attack", 0.5, command("up"));
  assert.equal(attack.phase, "attack");
  assert.equal(attack.atlasKey, "attack");
  assert.equal(attack.row, 1);
  assert.equal(attack.renderDirection.renderMode, "directional-row");
  assert.equal(attack.rotationRad, 0);
});
