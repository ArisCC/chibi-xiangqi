import assert from "node:assert/strict";
import test from "node:test";

import {
  CHARACTER_SIZE_CONTRACT,
  getCharacterScale,
} from "../public/reviews/character-size-contract-v1.js";

test("locks every accepted atlas to the same 1.23-cell body-height contract", () => {
  const gridCellPx = 135;
  const targetHeight = gridCellPx * 1.23;

  for (const [atlasId, atlas] of Object.entries(CHARACTER_SIZE_CONTRACT.atlases)) {
    const renderedReferenceHeight = atlas.sourceReferenceBodyHeightPx
      * getCharacterScale(atlasId, gridCellPx);
    assert.ok(Math.abs(renderedReferenceHeight - targetHeight) < 1e-9, atlasId);
  }
});

test("keeps equipment and transient effects outside each atlas scale reference", () => {
  for (const atlas of Object.values(CHARACTER_SIZE_CONTRACT.atlases)) {
    assert.ok(atlas.excludesFromScale.length > 0);
  }
});

test("rejects unknown atlases and invalid board geometry", () => {
  assert.throws(() => getCharacterScale("missing", 135), /Unknown character atlas/);
  assert.throws(() => getCharacterScale("black-pawn-actions-v1", 0), /positive finite/);
});
