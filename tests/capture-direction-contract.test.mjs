import assert from "node:assert/strict";
import test from "node:test";

import { resolveHorizontalAttackFacing } from "../public/reviews/capture-direction-contract-v1.js";

test("mirrors a left-facing source attack when the target is to the right", () => {
  assert.deepEqual(resolveHorizontalAttackFacing(410, 545, "left"), {
    direction: "right",
    mirrored: true,
  });
});

test("keeps a left-facing source attack when the target is to the left", () => {
  assert.deepEqual(resolveHorizontalAttackFacing(545, 410, "left"), {
    direction: "left",
    mirrored: false,
  });
});

test("rejects a zero-distance horizontal attack", () => {
  assert.throws(() => resolveHorizontalAttackFacing(410, 410, "left"), /different x positions/);
});
