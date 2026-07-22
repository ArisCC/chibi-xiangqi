import assert from "node:assert/strict";
import test from "node:test";

import {
  applyLegacyAction,
  fullActionToLegacy,
  getLegacyLegalActions,
  legacyActionToFull,
  legacyPositionToFull,
  toLegacyPosition,
} from "../app/domain/xiangqiLegacyAdapters.js";

test("cannon adapter preserves the prototype screen and rocket-capture action shape", () => {
  const legacy = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-cannon", side: "red", type: "cannon", position: { x: 4, y: 7 } },
      { id: "red-screen", side: "red", type: "soldier", position: { x: 4, y: 5 } },
      { id: "black-target", side: "black", type: "pawn", position: { x: 4, y: 3 } },
    ],
  };
  const actions = getLegacyLegalActions(legacy, "red-cannon", "cannon");
  const capture = actions.find((action) => action.to.x === 4 && action.to.y === 3);

  assert.deepEqual(capture.screenPieceIds, ["red-screen"]);
  assert.equal(capture.type, "capture");
  const full = legacyPositionToFull(legacy);
  const fullAction = legacyActionToFull(capture, full);
  assert.equal(fullAction.positionKey.length > 0, true);

  const result = applyLegacyAction(legacy, capture, "cannon");
  assert.equal(result.animationCommand.type, "rocket-capture");
  assert.deepEqual(result.animationCommand.capture, {
    targetId: "black-target",
    screenPieceIds: ["red-screen"],
  });
  assert.equal(result.position.pieces.some((piece) => piece.id === "red-screen"), true);
  assert.equal(result.position.pieces.some((piece) => piece.id === "black-target"), false);
  assert.equal(result.position.pieces.find((piece) => piece.id === "red-cannon").type, "cannon");
});

test("commander adapter maps full general/soldier roles back to prototype commander/pawn", () => {
  const legacy = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-commander", side: "red", type: "commander", position: { x: 4, y: 9 } },
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 4, y: 8 } },
    ],
  };
  const action = getLegacyLegalActions(legacy, "red-commander", "commander")
    .find((candidate) => candidate.to.x === 4 && candidate.to.y === 8);
  assert.equal(action.targetId, "black-pawn");
  const result = applyLegacyAction(legacy, action, "commander");
  assert.equal(result.animationCommand.type, "capture");
  assert.deepEqual(result.animationCommand.capture, { targetId: "black-pawn", targetType: "pawn" });
  assert.equal(result.position.pieces.some((piece) => piece.id === "black-pawn"), false);
  assert.equal(result.position.sideToMove, "black");
});

test("commander compatibility keeps the prototype black-pawn-captures-commander flow", () => {
  const legacy = {
    board: { width: 9, height: 10 },
    sideToMove: "black",
    pieces: [
      { id: "red-commander", side: "red", type: "commander", position: { x: 4, y: 9 } },
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 4, y: 8 } },
    ],
  };
  const action = getLegacyLegalActions(legacy, "black-pawn", "commander")
    .find((candidate) => candidate.to.x === 4 && candidate.to.y === 9);
  assert.ok(action);
  const result = applyLegacyAction(legacy, action, "commander");
  assert.equal(result.position.pieces.some((piece) => piece.id === "red-commander"), false);
  assert.deepEqual(result.animationCommand.capture, { targetId: "red-commander", targetType: "commander" });
});

test("legacy conversion is lossless for prototype fields and full actions can be projected", () => {
  const legacy = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-commander", side: "red", type: "commander", position: { x: 4, y: 9 } },
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 4, y: 8 } },
    ],
  };
  const full = legacyPositionToFull(legacy);
  const projected = toLegacyPosition(full);
  assert.deepEqual(projected, legacy);
  const legacyAction = getLegacyLegalActions(legacy, "red-commander", "commander")
    .find((candidate) => candidate.to.x === 4 && candidate.to.y === 8);
  const fullAction = legacyActionToFull(legacyAction, full);
  assert.deepEqual(fullActionToLegacy(fullAction, full, "commander").targetId, "black-pawn");
});
