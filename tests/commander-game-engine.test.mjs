import assert from "node:assert/strict";
import test from "node:test";

import {
  applyAction,
  explainAction,
  getLegalActions,
} from "../app/domain/commanderGameEngine.js";

test("red commander exposes one-step orthogonal palace actions at the public seam", () => {
  const position = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-commander", side: "red", type: "commander", position: { x: 4, y: 9 } },
    ],
  };

  assert.deepEqual(getLegalActions(position, "red-commander"), [
    {
      actorId: "red-commander",
      from: { x: 4, y: 9 },
      to: { x: 3, y: 9 },
      type: "move",
    },
    {
      actorId: "red-commander",
      from: { x: 4, y: 9 },
      to: { x: 5, y: 9 },
      type: "move",
    },
    {
      actorId: "red-commander",
      from: { x: 4, y: 9 },
      to: { x: 4, y: 8 },
      type: "move",
    },
  ]);
});

test("red commander cannot leave the palace and cannot capture its own piece", () => {
  const position = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-commander", side: "red", type: "commander", position: { x: 3, y: 7 } },
      { id: "red-cannon", side: "red", type: "cannon", position: { x: 3, y: 8 } },
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 4, y: 7 } },
    ],
  };

  assert.deepEqual(getLegalActions(position, "red-commander"), [
    {
      actorId: "red-commander",
      from: { x: 3, y: 7 },
      to: { x: 4, y: 7 },
      type: "capture",
      targetId: "black-pawn",
    },
  ]);
  assert.match(explainAction(position, "red-commander", { x: 2, y: 7 }), /不能離開紅方九宮/);
  assert.match(explainAction(position, "red-commander", { x: 3, y: 8 }), /不能吃己方/);
});

test("commander capture removes the enemy only at commit and emits attack direction", () => {
  const position = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-commander", side: "red", type: "commander", position: { x: 3, y: 7 } },
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 4, y: 7 } },
    ],
  };
  const action = getLegalActions(position, "red-commander")[0];
  const result = applyAction(position, action);

  assert.deepEqual(result.position.pieces, [
    { id: "red-commander", side: "red", type: "commander", position: { x: 4, y: 7 } },
  ]);
  assert.deepEqual(result.animationCommand, {
    type: "capture",
    actorId: "red-commander",
    from: { x: 3, y: 7 },
    to: { x: 4, y: 7 },
    direction: { axis: "row", dx: 1, dy: 0, facing: "right", mirrorX: false, angle: 0 },
    capture: { targetId: "black-pawn", targetType: "pawn" },
  });
  assert.deepEqual(position.pieces[1].position, { x: 4, y: 7 });
});

test("applyAction rejects forged and stale commander actions at the public seam", () => {
  const position = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-commander", side: "red", type: "commander", position: { x: 4, y: 9 } },
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 4, y: 8 } },
    ],
  };
  const action = {
    actorId: "red-commander",
    from: { x: 4, y: 9 },
    to: { x: 4, y: 8 },
    type: "capture",
    targetId: "black-pawn",
  };

  const committed = applyAction(position, action);
  assert.throws(() => applyAction(committed.position, action), /not legal/);
  assert.throws(() => applyAction(position, { ...action, targetId: "forged-target" }), /not legal/);
  assert.throws(() => applyAction(position, {
    actorId: "red-commander",
    from: { x: 4, y: 9 },
    to: { x: 3, y: 8 },
    type: "move",
  }), /not legal/);
});

test("black pawn can legally capture a commander and commit on the commander target point", () => {
  const position = {
    board: { width: 9, height: 10 },
    sideToMove: "black",
    pieces: [
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 4, y: 8 } },
      { id: "red-commander", side: "red", type: "commander", position: { x: 4, y: 9 } },
    ],
  };
  const actions = getLegalActions(position, "black-pawn");
  const action = actions.find((candidate) => candidate.type === "capture");
  assert.deepEqual(action, {
    actorId: "black-pawn",
    from: { x: 4, y: 8 },
    to: { x: 4, y: 9 },
    type: "capture",
    targetId: "red-commander",
  });

  const result = applyAction(position, action);
  assert.deepEqual(result.position.pieces, [
    { id: "black-pawn", side: "black", type: "pawn", position: { x: 4, y: 9 } },
  ]);
  assert.equal(result.animationCommand.capture.targetType, "commander");
  assert.deepEqual(result.animationCommand.to, { x: 4, y: 9 });
});
