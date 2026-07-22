import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

const expected = [
  ["red", "commander", "紅帥", "commander", "red-commander"],
  ["red", "advisor", "紅仕", "advisor", "red-advisor"],
  ["red", "elephant", "紅相", "elephant", "red-elephant"],
  ["red", "horse", "紅馬", "horse", "red-horse"],
  ["red", "chariot", "紅車", "chariot", "red-chariot"],
  ["red", "cannon", "紅炮", "cannon", "red-cannon"],
  ["red", "pawn", "紅兵", "pawn", "red-pawn"],
  ["black", "commander", "黑將", "commander", "black-commander"],
  ["black", "advisor", "黑士", "advisor", "black-advisor"],
  ["black", "elephant", "黑象", "elephant", "black-elephant"],
  ["black", "horse", "黑馬", "horse", "black-horse"],
  ["black", "chariot", "黑車", "chariot", "black-chariot"],
  ["black", "cannon", "黑砲", "cannon", "black-cannon"],
  ["black", "pawn", "黑卒", "pawn", "black-pawn"],
];
const actionRows = ["idle", "walk", "attack", "defeat"];
const directionRows = ["down", "up", "left", "right"];
const manifests = expected.map(([, , , , id]) => readJson(`character-assets/manifests/${id}.json`));

test("full roster contains every side/role exactly once", () => {
  assert.equal(manifests.length, 14);
  assert.deepEqual(
    manifests.map((manifest) => [manifest.faction, manifest.roster.role, manifest.displayName, manifest.pieceType, manifest.characterId]).sort(),
    expected.sort(),
  );
});

test("each runtime identity declares action rows, facing capabilities, source frames, anchors, and scale", () => {
  for (const manifest of manifests) {
    assert.deepEqual(manifest.roster.actionRows, actionRows, manifest.characterId);
    assert.match(manifest.roster.directionalCapabilities.contract, /direction-contract-v1/);
    assert.ok(manifest.sizeContract.opticalSizeInput, manifest.characterId);
    assert.deepEqual(new Set(manifest.atlases.map((atlas) => atlas.kind)), new Set(["action", "directional_walk"]));
    for (const atlas of manifest.atlases) {
      assert.ok(atlas.source?.frames?.length === 4, `${manifest.characterId}/${atlas.atlasId} source frames`);
      assert.ok(existsSync(atlas.path), `${manifest.characterId}/${atlas.atlasId} PNG`);
      const anchors = readJson(atlas.anchors.path);
      assert.equal(anchors.atlasId, atlas.atlasId);
      assert.equal(Object.values(anchors.frames).flat().length, 16);
      assert.ok(Object.values(anchors.frames).flat().every((frame) => frame.semantic === "foot-contact"));
      if (atlas.kind === "action") {
        assert.deepEqual(atlas.rowContract.map(({ name }) => name), actionRows);
        assert.equal(atlas.opticalSizeProfile.profileId, manifest.characterId);
        assert.ok(atlas.runtimeDisplayScale > 0);
      } else {
        if (atlas.orientationContract?.notFourDirectionAtlas) {
          assert.deepEqual(atlas.rowContract.map(({ name }) => name), actionRows);
        } else {
          assert.deepEqual(atlas.rowContract.map(({ name }) => name), directionRows);
        }
      }
    }
  }
});

test("accepted formal/review/prototype PNG hashes remain immutable", () => {
  const snapshot = readJson("character-assets/contracts/accepted-asset-hashes-v1.json");
  assert.equal(snapshot.status, "accepted-inputs-immutable");
  assert.ok(snapshot.files.length > 0);
  for (const entry of snapshot.files) {
    assert.equal(sha256(entry.path), entry.sha256, entry.path);
  }
});

test("shared direction contract is compatible with from/to resolver semantics", () => {
  const contract = readJson("character-assets/contracts/direction-contract-v1.json");
  assert.deepEqual(contract.directions.map(({ id }) => id), directionRows);
  assert.deepEqual(contract.directions.map(({ dx, dy, row, mirrorX }) => ({ dx, dy, row, mirrorX })), [
    { dx: 0, dy: 1, row: 0, mirrorX: false },
    { dx: 0, dy: -1, row: 1, mirrorX: false },
    { dx: -1, dy: 0, row: 2, mirrorX: false },
    { dx: 1, dy: 0, row: 3, mirrorX: true },
  ]);
  assert.deepEqual(contract.actionRows, { idle: 0, walk: 1, attack: 2, defeat: 3 });
});

test("optical registry is complete and every action atlas links its generated digest", () => {
  const registryPath = "character-assets/size-profiles/optical-size-profiles-v1.json";
  const registry = readJson(registryPath);
  assert.equal(registry.rosterStatus, "pass");
  assert.deepEqual(new Set(registry.characters.map(({ characterId }) => characterId)), new Set(expected.map(([, , , , id]) => id)));
  const digest = createHash("sha256").update(readFileSync(registryPath)).digest("hex");
  for (const profile of registry.characters) {
    assert.equal(profile.qa.status, "pass", profile.characterId);
    assert.equal(profile.frames.length, 16, profile.characterId);
    assert.equal(new Set(profile.actionFrameScales).size, 1, profile.characterId);
    const manifest = readJson(profile.manifestPath);
    const action = manifest.atlases.find((atlas) => atlas.kind === "action");
    assert.equal(action.runtimeDisplayScale, profile.recommendedRuntimeDisplayScale);
    assert.equal(action.opticalSizeProfile.registryDigest, digest);
  }
});
