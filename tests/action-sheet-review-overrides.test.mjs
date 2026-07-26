import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";

const contract = JSON.parse(await readFile("app/components/actionSheetReviewOverrides.json", "utf8"));

test("review override replaces exactly the eleven newly approved role atlases", async () => {
  assert.equal(contract.status, "local-review-only");
  assert.deepEqual(contract.preservesFormalCharacters, ["red-commander", "red-cannon", "black-pawn"]);
  assert.equal(contract.characters.length, 11);
  assert.equal(new Set(contract.characters.map((entry) => entry.characterId)).size, 11);

  for (const entry of contract.characters) {
    assert.equal(entry.frames.length, 16, `${entry.characterId} frame count`);
    assert.equal(entry.actionContract.nativeFacing, "left");
    assert.equal(entry.actionContract.horizontalMirror, "anchor-centered");
    assert.equal(entry.actionContract.verticalRepresentation, "front-facing");
    assert.equal(entry.verticalFallbackPhase, "idle");
    assert.ok(Math.abs(entry.idleVisibleHeight * entry.runtimeDisplayScale / 384 - 1.23) < 1e-9);
    const path = `public${entry.atlasPath}`;
    await access(path);
    const metadata = await sharp(path).metadata();
    assert.equal(metadata.width, 1536, `${entry.characterId} width`);
    assert.equal(metadata.height, 1536, `${entry.characterId} height`);
    assert.equal(metadata.channels, 4, `${entry.characterId} RGBA`);
  }
});
