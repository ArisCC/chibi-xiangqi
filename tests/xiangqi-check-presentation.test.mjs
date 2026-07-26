import test from "node:test";
import assert from "node:assert/strict";
import { getCheckPresentation } from "../app/domain/xiangqiCheckPresentation.js";

test("a live check becomes a prominent side-specific presentation", () => {
  assert.deepEqual(getCheckPresentation({ kind: "check", sideToMove: "black", isTerminal: false }), {
    title: "將軍！",
    subtitle: "黑方正被將軍",
    tone: "black",
  });
  assert.deepEqual(getCheckPresentation({ kind: "check", sideToMove: "red", isTerminal: false }), {
    title: "將軍！",
    subtitle: "紅方正被將軍",
    tone: "red",
  });
});

test("terminal and ordinary positions never use the transient check banner", () => {
  assert.equal(getCheckPresentation({ kind: "active", sideToMove: "red", isTerminal: false }), null);
  assert.equal(getCheckPresentation({ kind: "checkmate", sideToMove: "black", isTerminal: true }), null);
});
