import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { getManifestOrientationContract, resolveDirectionRender } from "../app/domain/directionRenderContract.js";

function readJson(path) {
  return JSON.parse(fs.readFileSync(path, "utf8"));
}

const manifests = [
  readJson("character-assets/manifests/red-commander.json"),
  readJson("character-assets/manifests/black-pawn.json"),
  readJson("character-assets/manifests/red-cannon.json"),
];

const allManifests = fs.readdirSync("character-assets/manifests").filter((name) => name.endsWith(".json")).sort().map((name) => readJson(`character-assets/manifests/${name}`));

const cases = [
  { direction: "left", from: { x: 4, y: 5 }, to: { x: 3, y: 5 }, mirrorX: false, rotationRad: 0 },
  { direction: "right", from: { x: 4, y: 5 }, to: { x: 5, y: 5 }, mirrorX: true, rotationRad: 0 },
  { direction: "up", from: { x: 4, y: 5 }, to: { x: 4, y: 4 }, rotationRad: Math.PI / 2 },
  { direction: "down", from: { x: 4, y: 5 }, to: { x: 4, y: 6 }, rotationRad: -Math.PI / 2 },
];

test("all formal manifests declare the shared facing contract", () => {
  for (const manifest of manifests) {
    assert.equal(manifest.orientationContract?.action?.nativeFacing, "left");
    assert.equal(manifest.orientationContract?.action?.horizontalMirror, "anchor-centered");
    assert.ok(manifest.orientationContract?.action?.verticalRepresentation);
    assert.equal(manifest.orientationContract?.action?.rearEffectVector, "opposite-target");
    assert.ok(manifest.orientationContract?.walk);
  }
});

test("shared resolver maps every orthogonal action direction from AnimationCommand", () => {
  for (const manifest of manifests) {
    const actionContract = manifest.orientationContract.action;
    for (const expected of cases) {
      const result = resolveDirectionRender({
        from: expected.from,
        to: expected.to,
        direction: { facing: "right", mirrorX: false },
      }, actionContract);
      assert.equal(result.facing, expected.direction, `${manifest.characterId} facing`);
      if (expected.direction === "left" || expected.direction === "right") assert.equal(result.mirrorX, expected.mirrorX, `${manifest.characterId} ${expected.direction} mirror`);
      assert.equal(result.anchorMode, "foot-contact");
      assert.equal(result.rearVector.x || 0, -(expected.to.x - expected.from.x) || 0);
      assert.equal(result.rearVector.y || 0, -(expected.to.y - expected.from.y) || 0);
      if (actionContract.verticalRepresentation === "rotate-native-facing" && (expected.direction === "up" || expected.direction === "down")) {
        assert.equal(result.supported, true);
        assert.equal(result.renderMode, "rotated-native-facing");
        assert.equal(result.rotationRad, expected.rotationRad);
      }
    }
  }
});

test("horse, elephant and advisor paths face their horizontal target component", () => {
  const leftContract = {
    nativeFacing: "left",
    horizontalMirror: "anchor-centered",
    verticalRepresentation: "front-facing",
    rearEffectVector: "opposite-target",
  };
  const horseRight = resolveDirectionRender(
    { from: { x: 1, y: 9 }, to: { x: 2, y: 7 } },
    leftContract,
  );
  assert.equal(horseRight.facing, "right");
  assert.equal(horseRight.axis, "diagonal");
  assert.equal(horseRight.mirrorX, true);
  assert.deepEqual(horseRight.rearVector, { x: -1, y: 1 });

  const elephantLeft = resolveDirectionRender(
    { from: { x: 6, y: 9 }, to: { x: 4, y: 7 } },
    leftContract,
  );
  assert.equal(elephantLeft.facing, "left");
  assert.equal(elephantLeft.axis, "diagonal");
  assert.equal(elephantLeft.mirrorX, false);
  assert.deepEqual(elephantLeft.rearVector, { x: 1, y: 1 });
});

test("directional walk rows and honest cannon vertical limitation use the same resolver", () => {
  const commander = manifests.find((manifest) => manifest.characterId === "red-commander");
  const pawn = manifests.find((manifest) => manifest.characterId === "black-pawn");
  const cannon = manifests.find((manifest) => manifest.characterId === "red-cannon");
  for (const manifest of [commander, pawn]) {
    for (const [direction, row] of Object.entries(manifest.orientationContract.walk.directionalRows)) {
      const result = resolveDirectionRender({ from: { x: 4, y: 5 }, to: direction === "left" ? { x: 3, y: 5 } : direction === "right" ? { x: 5, y: 5 } : direction === "up" ? { x: 4, y: 4 } : { x: 4, y: 6 } }, manifest.orientationContract.walk);
      assert.equal(result.supported, true);
      assert.equal(result.renderMode, "directional-row");
      assert.equal(result.row, row);
    }
  }
  const cannonUp = resolveDirectionRender({ from: { x: 4, y: 5 }, to: { x: 4, y: 4 } }, cannon.orientationContract.walk);
  assert.equal(cannonUp.supported, true);
  assert.equal(cannonUp.renderMode, "front-facing");
  const cannonAttackUp = resolveDirectionRender({ from: { x: 4, y: 5 }, to: { x: 4, y: 4 } }, cannon.orientationContract.action);
  assert.equal(cannonAttackUp.supported, false);
  assert.equal(cannonAttackUp.reason, "vertical attack art is not declared");
});

test("the full roster matrix declares a direction contract and never invents a horizontal mirror", () => {
  const commands = {
    left: { from: { x: 4, y: 5 }, to: { x: 3, y: 5 } },
    right: { from: { x: 4, y: 5 }, to: { x: 5, y: 5 } },
    up: { from: { x: 4, y: 5 }, to: { x: 4, y: 4 } },
    down: { from: { x: 4, y: 5 }, to: { x: 4, y: 6 } },
  };
  assert.equal(allManifests.length, 14);
  for (const manifest of allManifests) {
    for (const kind of ["walk", "action"]) {
      const contract = getManifestOrientationContract(manifest, kind);
      assert.equal(contract.horizontalMirror, "anchor-centered");
      assert.equal(contract.rearEffectVector, "opposite-target");
      for (const [direction, command] of Object.entries(commands)) {
        const result = resolveDirectionRender(command, contract);
        assert.equal(result.anchorMode, "foot-contact", `${manifest.characterId}/${kind}/${direction}`);
        assert.deepEqual(result.rearVector, { x: -command.to.x + command.from.x, y: -command.to.y + command.from.y });
        assert.equal(result.facing, direction);
        if (contract.nativeFacing === "front") assert.equal(result.mirrorX, false, `${manifest.characterId}/${kind}/${direction}`);
      }
    }
  }
});
