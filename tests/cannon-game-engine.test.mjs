import assert from "node:assert/strict";
import test from "node:test";
import { applyAction, getLegalActions } from "../app/domain/cannonGameEngine.js";

const position = {
  board: { width: 9, height: 10 },
  sideToMove: "red",
  pieces: [
    { id: "red-cannon", side: "red", type: "cannon", position: { x: 4, y: 7 } },
  ],
};

test("returns every unobstructed orthogonal move for the selected side-to-move cannon", () => {
  assert.deepEqual(
    getLegalActions(position, "red-cannon"),
    [
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 4, y: 6 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 4, y: 5 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 4, y: 4 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 4, y: 3 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 4, y: 2 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 4, y: 1 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 4, y: 0 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 3, y: 7 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 2, y: 7 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 1, y: 7 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 0, y: 7 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 5, y: 7 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 6, y: 7 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 7, y: 7 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 8, y: 7 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 4, y: 8 }, type: "move" },
      { actorId: "red-cannon", from: { x: 4, y: 7 }, to: { x: 4, y: 9 }, type: "move" },
    ],
  );
});

test("keeps every generated destination inside the 9×10 board, including from an edge corner", () => {
  const cornerPosition = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [{ id: "corner-cannon", side: "red", type: "cannon", position: { x: 0, y: 0 } }],
  };
  assert.deepEqual(
    getLegalActions(cornerPosition, "corner-cannon").map((action) => action.to),
    [
      { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 }, { x: 5, y: 0 }, { x: 6, y: 0 }, { x: 7, y: 0 }, { x: 8, y: 0 },
      { x: 0, y: 1 }, { x: 0, y: 2 }, { x: 0, y: 3 }, { x: 0, y: 4 }, { x: 0, y: 5 }, { x: 0, y: 6 }, { x: 0, y: 7 }, { x: 0, y: 8 }, { x: 0, y: 9 },
    ],
  );
});

test("stops move rays before the first occupied point and never selects the other side", () => {
  const blockedPosition = {
    ...position,
    pieces: [
      ...position.pieces,
      { id: "black-pawn", side: "black", type: "pawn", position: { x: 4, y: 5 } },
      { id: "red-pawn", side: "red", type: "pawn", position: { x: 2, y: 7 } },
    ],
  };

  assert.deepEqual(
    getLegalActions(blockedPosition, "red-cannon").map((action) => action.to),
    [
      { x: 4, y: 6 },
      { x: 3, y: 7 },
      { x: 5, y: 7 },
      { x: 6, y: 7 },
      { x: 7, y: 7 },
      { x: 8, y: 7 },
      { x: 4, y: 8 },
      { x: 4, y: 9 },
    ],
  );
  assert.deepEqual(getLegalActions(blockedPosition, "black-pawn"), []);
});

test("returns both horizontal rocket captures with the exact temporary Screen identity", () => {
  const playablePosition = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-cannon", side: "red", type: "cannon", position: { x: 4, y: 7 } },
      { id: "left-screen", side: "black", type: "pawn", position: { x: 3, y: 7 } },
      { id: "left-target", side: "black", type: "pawn", position: { x: 1, y: 7 } },
      { id: "right-screen", side: "black", type: "pawn", position: { x: 5, y: 7 } },
      { id: "right-target", side: "black", type: "pawn", position: { x: 7, y: 7 } },
    ],
  };

  assert.deepEqual(
    getLegalActions(playablePosition, "red-cannon").filter((action) => action.type === "capture"),
    [
      {
        actorId: "red-cannon",
        from: { x: 4, y: 7 },
        to: { x: 1, y: 7 },
        type: "capture",
        targetId: "left-target",
        screenPieceIds: ["left-screen"],
      },
      {
        actorId: "red-cannon",
        from: { x: 4, y: 7 },
        to: { x: 7, y: 7 },
        type: "capture",
        targetId: "right-target",
        screenPieceIds: ["right-screen"],
      },
    ],
  );
});

test("supports vertical capture and excludes diagonal, empty-screen, double-screen, and same-side targets", () => {
  const vertical = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-cannon", side: "red", type: "cannon", position: { x: 4, y: 7 } },
      { id: "black-screen", side: "black", type: "pawn", position: { x: 4, y: 6 } },
      { id: "black-target", side: "black", type: "pawn", position: { x: 4, y: 4 } },
    ],
  };
  assert.deepEqual(
    getLegalActions(vertical, "red-cannon").filter((action) => action.type === "capture"),
    [{
      actorId: "red-cannon",
      from: { x: 4, y: 7 },
      to: { x: 4, y: 4 },
      type: "capture",
      targetId: "black-target",
      screenPieceIds: ["black-screen"],
    }],
  );
  const upward = applyAction(vertical, {
    actorId: "red-cannon",
    from: { x: 4, y: 7 },
    to: { x: 4, y: 4 },
    type: "capture",
    targetId: "black-target",
    screenPieceIds: ["black-screen"],
  });
  assert.deepEqual(upward.animationCommand.direction, { axis: "column", dx: 0, dy: -1, facing: "up", mirrorX: false, angle: -Math.PI / 2 });

  const invalidTargets = {
    ...vertical,
    pieces: [
      vertical.pieces[0],
      { id: "black-screen", side: "black", type: "pawn", position: { x: 4, y: 6 } },
      { id: "black-second-screen", side: "black", type: "pawn", position: { x: 4, y: 5 } },
      { id: "black-far-target", side: "black", type: "pawn", position: { x: 4, y: 4 } },
      { id: "red-target", side: "red", type: "pawn", position: { x: 3, y: 7 } },
      { id: "black-diagonal", side: "black", type: "pawn", position: { x: 2, y: 5 } },
    ],
  };
  const captures = getLegalActions(invalidTargets, "red-cannon").filter((action) => action.type === "capture");
  assert.equal(captures.some((action) => action.to.x === 4 && action.to.y === 4), false);
  assert.equal(captures.some((action) => action.to.x === 3 && action.to.y === 7), false);

  const noScreen = {
    ...vertical,
    pieces: [vertical.pieces[0], vertical.pieces[2]],
  };
  assert.deepEqual(getLegalActions(noScreen, "red-cannon").filter((action) => action.type === "capture"), []);
});

test("applies a legal move immutably and returns a deterministic move command", () => {
  const action = {
    actorId: "red-cannon",
    from: { x: 4, y: 7 },
    to: { x: 4, y: 6 },
    type: "move",
  };
  const result = applyAction(position, action);

  assert.deepEqual(result, {
    position: {
      board: { width: 9, height: 10 },
      sideToMove: "black",
      pieces: [
        { id: "red-cannon", side: "red", type: "cannon", position: { x: 4, y: 6 } },
      ],
    },
    animationCommand: {
      type: "move",
      actorId: "red-cannon",
      from: { x: 4, y: 7 },
      to: { x: 4, y: 6 },
      direction: { axis: "column", dx: 0, dy: -1, facing: "up", mirrorX: false, angle: -Math.PI / 2 },
      capture: null,
    },
  });
  assert.deepEqual(position.pieces[0].position, { x: 4, y: 7 });
  assert.equal(position.sideToMove, "red");
  assert.notEqual(result.position, position);
  assert.notEqual(result.position.pieces, position.pieces);
});

test("applies a rocket capture by moving the actor, removing only target, and preserving Screen", () => {
  const playablePosition = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-cannon", side: "red", type: "cannon", position: { x: 4, y: 7 } },
      { id: "left-screen", side: "black", type: "pawn", position: { x: 3, y: 7 } },
      { id: "left-target", side: "black", type: "pawn", position: { x: 1, y: 7 } },
      { id: "right-screen", side: "black", type: "pawn", position: { x: 5, y: 7 } },
      { id: "right-target", side: "black", type: "pawn", position: { x: 7, y: 7 } },
    ],
  };
  const action = {
    actorId: "red-cannon",
    from: { x: 4, y: 7 },
    to: { x: 1, y: 7 },
    type: "capture",
    targetId: "left-target",
    screenPieceIds: ["left-screen"],
  };

  const result = applyAction(playablePosition, action);
  assert.deepEqual(result, {
    position: {
      board: { width: 9, height: 10 },
      sideToMove: "black",
      pieces: [
        { id: "red-cannon", side: "red", type: "cannon", position: { x: 1, y: 7 } },
        { id: "left-screen", side: "black", type: "pawn", position: { x: 3, y: 7 } },
        { id: "right-screen", side: "black", type: "pawn", position: { x: 5, y: 7 } },
        { id: "right-target", side: "black", type: "pawn", position: { x: 7, y: 7 } },
      ],
    },
    animationCommand: {
      type: "rocket-capture",
      actorId: "red-cannon",
      from: { x: 4, y: 7 },
      to: { x: 1, y: 7 },
      direction: { axis: "row", dx: -1, dy: 0, facing: "left", mirrorX: true, angle: Math.PI },
      capture: { targetId: "left-target", screenPieceIds: ["left-screen"] },
    },
  });
  assert.equal(playablePosition.pieces.some((piece) => piece.id === "left-target"), true);
  assert.deepEqual(playablePosition.pieces[0].position, { x: 4, y: 7 });

  const rightResult = applyAction(playablePosition, {
    actorId: "red-cannon",
    from: { x: 4, y: 7 },
    to: { x: 7, y: 7 },
    type: "capture",
    targetId: "right-target",
    screenPieceIds: ["right-screen"],
  });
  assert.deepEqual(rightResult.animationCommand.direction, { axis: "row", dx: 1, dy: 0, facing: "right", mirrorX: false, angle: 0 });
});

test("rejects forged, stale, occupied-target, and diagonal actions at applyAction", () => {
  const playablePosition = {
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-cannon", side: "red", type: "cannon", position: { x: 4, y: 7 } },
      { id: "left-screen", side: "black", type: "pawn", position: { x: 3, y: 7 } },
      { id: "left-target", side: "black", type: "pawn", position: { x: 1, y: 7 } },
    ],
  };
  const legalCapture = {
    actorId: "red-cannon",
    from: { x: 4, y: 7 },
    to: { x: 1, y: 7 },
    type: "capture",
    targetId: "left-target",
    screenPieceIds: ["left-screen"],
  };
  const committed = applyAction(playablePosition, legalCapture);

  assert.throws(() => applyAction(committed.position, legalCapture), /not legal/);
  assert.throws(() => applyAction(playablePosition, { ...legalCapture, targetId: "forged-target" }), /not legal/);
  assert.throws(() => applyAction(playablePosition, {
    actorId: "red-cannon",
    from: { x: 4, y: 7 },
    to: { x: 3, y: 7 },
    type: "move",
  }), /not legal/);
  assert.throws(() => applyAction(playablePosition, {
    actorId: "red-cannon",
    from: { x: 4, y: 7 },
    to: { x: 3, y: 6 },
    type: "move",
  }), /not legal/);
});
