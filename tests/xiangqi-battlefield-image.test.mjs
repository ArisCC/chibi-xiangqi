import test from "node:test";
import assert from "node:assert/strict";

import {
  BATTLEFIELD_IMAGE_SRC,
  createBattlefieldImageCache,
} from "../app/components/xiangqiBattlefieldImage.js";

test("selection and walking redraws keep the decoded battlefield image", () => {
  let created = 0;
  const cache = createBattlefieldImageCache({
    createImage: () => {
      created += 1;
      return { complete: false, naturalWidth: 0, src: "" };
    },
  });

  const initialFrame = cache.get();
  assert.equal(initialFrame.src, BATTLEFIELD_IMAGE_SRC);

  initialFrame.complete = true;
  initialFrame.naturalWidth = 1190;

  const selectedPieceFrame = cache.get();
  const walkingFrame = cache.get();

  assert.strictEqual(selectedPieceFrame, initialFrame);
  assert.strictEqual(walkingFrame, initialFrame);
  assert.equal(walkingFrame.complete, true);
  assert.equal(walkingFrame.naturalWidth, 1190);
  assert.equal(created, 1);
});
