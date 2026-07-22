import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";

import registry from "../character-assets/size-profiles/optical-size-profiles-v1.json" with { type: "json" };

const manifest = JSON.parse(await readFile("character-assets/manifests/red-commander.json", "utf8"));
const anchorDocument = JSON.parse(await readFile("character-assets/anchors/red-commander-actions-v4.json", "utf8"));
const profile = registry.characters.find((candidate) => candidate.characterId === "red-commander");

test("red commander formal action atlas, semantic anchors, and generated optical registry agree", async () => {
  assert.ok(profile);
  const atlas = manifest.atlases.find((candidate) => candidate.kind === "action");
  assert.ok(atlas);
  assert.equal(atlas.atlasId, "red-commander-actions-v4");
  assert.deepEqual(atlas.grid, { columns: 4, rows: 4 });
  assert.equal(atlas.cell.width, 384);
  assert.equal(atlas.cell.height, 384);
  assert.equal(atlas.anchors.path, "character-assets/anchors/red-commander-actions-v4.json");
  assert.equal(anchorDocument.atlasId, atlas.atlasId);
  assert.equal(profile.atlasPath, atlas.path);
  assert.equal(profile.recommendedRuntimeDisplayScale, atlas.runtimeDisplayScale);
  assert.equal(profile.qa.allActionFramesUseSharedScale, true);
  assert.equal(profile.frames.length, 16);
  assert.equal(new Set(profile.frames.map((frame) => frame.appliedRuntimeDisplayScale)).size, 1);
  assert.equal(new Set(profile.frames.map((frame) => frame.appliedRuntimeDisplayScale).concat(profile.recommendedRuntimeDisplayScale)).size, 1);

  const image = await sharp(atlas.path).metadata();
  assert.equal(image.width, 1536);
  assert.equal(image.height, 1536);
  for (const frame of profile.frames) {
    assert.ok(frame.anchor.x >= 0 && frame.anchor.x < 384, `anchor x ${frame.row}/${frame.column}`);
    assert.ok(frame.anchor.y >= 0 && frame.anchor.y < 384, `anchor y ${frame.row}/${frame.column}`);
    assert.equal(anchorDocument.frames[String(frame.row)][frame.column].semantic, "foot-contact");
  }
});
