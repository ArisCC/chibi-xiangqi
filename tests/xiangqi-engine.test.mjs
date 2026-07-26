import assert from "node:assert/strict";
import test from "node:test";

import {
  applyAction,
  createPosition,
  deserializePosition,
  getGameStatus,
  getLegalActions,
  isCheckmate,
  isDraw,
  isInCheck,
  isStalemate,
  newGame,
  resetGame,
  serializePosition,
} from "../app/domain/xiangqiEngine.js";

function customPosition(extraPieces, sideToMove = "red", state = {}) {
  return createPosition({
    board: { width: 9, height: 10 },
    sideToMove,
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 3, y: 0 } },
      ...extraPieces,
    ],
    ...state,
  });
}

function destinations(position, id) {
  return getLegalActions(position, id).map((action) => `${action.to.x},${action.to.y}`);
}

test("newGame creates the standard 9x10 position with all 32 pieces", () => {
  const position = newGame();

  assert.deepEqual(position.board, { width: 9, height: 10 });
  assert.equal(position.sideToMove, "red");
  assert.equal(position.pieces.length, 32);
  assert.deepEqual(
    Object.fromEntries(
      ["red", "black"].map((side) => [
        side,
        Object.fromEntries(
          ["rook", "horse", "elephant", "advisor", "general", "cannon", "soldier"].map((type) => [
            type,
            position.pieces.filter((piece) => piece.side === side && piece.type === type).length,
          ]),
        ),
      ]),
    ),
    {
      red: { rook: 2, horse: 2, elephant: 2, advisor: 2, general: 1, cannon: 2, soldier: 5 },
      black: { rook: 2, horse: 2, elephant: 2, advisor: 2, general: 1, cannon: 2, soldier: 5 },
    },
  );
  assert.deepEqual(
    position.pieces.find((piece) => piece.side === "red" && piece.type === "general").position,
    { x: 4, y: 9 },
  );
  assert.deepEqual(
    position.pieces.find((piece) => piece.side === "black" && piece.type === "general").position,
    { x: 4, y: 0 },
  );
});

test("a legal action is serializable, applies immutably, and emits an animation command", () => {
  const position = newGame();
  const action = getLegalActions(position, "red-soldier-0").find(
    (candidate) => candidate.to.x === 0 && candidate.to.y === 5,
  );

  assert.ok(action);
  assert.equal(action.type, "move");
  assert.equal(typeof action.positionKey, "string");
  assert.equal(action.ply, 0);

  const result = applyAction(position, action);
  assert.deepEqual(result.position.pieces.find((piece) => piece.id === "red-soldier-0").position, { x: 0, y: 5 });
  assert.equal(result.position.sideToMove, "black");
  assert.equal(result.position.ply, 1);
  assert.deepEqual(result.animationCommand, {
    type: "move",
    actorId: "red-soldier-0",
    from: { x: 0, y: 6 },
    to: { x: 0, y: 5 },
    direction: {
      axis: "column",
      dx: 0,
      dy: -1,
      facing: "up",
      mirrorX: false,
      angle: -Math.PI / 2,
    },
    capture: null,
  });
  assert.deepEqual(position.pieces.find((piece) => piece.id === "red-soldier-0").position, { x: 0, y: 6 });
  assert.doesNotThrow(() => JSON.stringify({ position, action, result }));
  assert.equal(getGameStatus(result.position).kind, "active");
});

test("table-driven piece movement obeys paths, legs, eyes, palaces, screens, rivers, and occupancy", () => {
  const cases = [
    {
      name: "rook stops at the first occupied point and captures an enemy there",
      position: customPosition([
        { id: "red-rook", side: "red", type: "rook", position: { x: 4, y: 5 } },
        { id: "black-soldier", side: "black", type: "soldier", position: { x: 4, y: 2 } },
      ]),
      id: "red-rook",
      expected: ["0,5", "1,5", "2,5", "3,5", "4,2", "4,3", "4,4", "4,6", "4,7", "4,8", "5,5", "6,5", "7,5", "8,5"],
    },
    {
      name: "horse is blocked by its leg",
      position: customPosition([
        { id: "red-horse", side: "red", type: "horse", position: { x: 4, y: 5 } },
        { id: "red-leg", side: "red", type: "soldier", position: { x: 5, y: 5 } },
      ]),
      id: "red-horse",
      expected: ["2,4", "2,6", "3,3", "3,7", "5,3", "5,7"],
    },
    {
      name: "elephant needs an empty eye and cannot cross the river",
      position: customPosition([
        { id: "red-elephant", side: "red", type: "elephant", position: { x: 2, y: 7 } },
      ]),
      id: "red-elephant",
      expected: ["0,5", "0,9", "4,5"],
    },
    {
      name: "advisor and general stay inside their red palace",
      position: customPosition([
        { id: "red-advisor", side: "red", type: "advisor", position: { x: 3, y: 9 } },
      ]),
      id: "red-advisor",
      expected: ["4,8"],
    },
    {
      name: "red general takes one orthogonal step inside its palace",
      position: customPosition([]),
      id: "red-general",
      expected: ["4,8", "5,9"],
    },
    {
      name: "black general cannot fly into the red general's file",
      position: customPosition([], "black"),
      id: "black-general",
      expected: ["3,1"],
    },
    {
      name: "black horse uses the mirrored leg rule and palace occupancy",
      position: customPosition([
        { id: "black-horse", side: "black", type: "horse", position: { x: 4, y: 2 } },
      ], "black"),
      id: "black-horse",
      expected: ["2,1", "2,3", "3,4", "5,0", "5,4", "6,1", "6,3"],
    },
    {
      name: "black elephant remains on its own side of the river",
      position: customPosition([
        { id: "black-elephant", side: "black", type: "elephant", position: { x: 2, y: 2 } },
      ], "black"),
      id: "black-elephant",
      expected: ["0,0", "0,4", "4,0", "4,4"],
    },
    {
      name: "black advisor stays inside the black palace",
      position: customPosition([
        { id: "black-advisor", side: "black", type: "advisor", position: { x: 4, y: 1 } },
      ], "black"),
      id: "black-advisor",
      expected: ["3,2", "5,0", "5,2"],
    },
    {
      name: "cannon needs exactly one screen for a capture and cannot pass it",
      position: customPosition([
        { id: "red-cannon", side: "red", type: "cannon", position: { x: 4, y: 7 } },
        { id: "red-screen", side: "red", type: "soldier", position: { x: 4, y: 5 } },
        { id: "black-target", side: "black", type: "soldier", position: { x: 4, y: 3 } },
      ]),
      id: "red-cannon",
      expected: ["0,7", "1,7", "2,7", "3,7", "4,3", "4,6", "4,8", "5,7", "6,7", "7,7", "8,7"],
      capture: { to: { x: 4, y: 3 }, screenPieceId: "red-screen" },
    },
    {
      name: "red soldier gains sideways movement only after crossing",
      position: customPosition([
        { id: "red-soldier", side: "red", type: "soldier", position: { x: 4, y: 4 } },
      ]),
      id: "red-soldier",
      expected: ["3,4", "4,3", "5,4"],
    },
    {
      name: "black soldier has the mirrored forward direction and river rule",
      position: customPosition([
        { id: "black-soldier", side: "black", type: "soldier", position: { x: 4, y: 5 } },
      ], "black"),
      id: "black-soldier",
      expected: ["3,5", "4,6", "5,5"],
    },
  ];

  for (const testCase of cases) {
    assert.deepEqual(
      destinations(testCase.position, testCase.id).sort(),
      testCase.expected.slice().sort(),
      testCase.name,
    );
    if (testCase.capture) {
      const capture = getLegalActions(testCase.position, testCase.id)
        .find((action) => action.to.x === testCase.capture.to.x && action.to.y === testCase.capture.to.y);
      assert.equal(capture.type, "capture", testCase.name);
      assert.equal(capture.targetId, "black-target", testCase.name);
      assert.deepEqual(capture.screenPieceIds, undefined, "full engine does not invent cannon-only screen fields");
    }
  }
});

test("an own blocker is never a landing square and an enemy is captured exactly once", () => {
  const position = customPosition([
    { id: "red-rook", side: "red", type: "rook", position: { x: 0, y: 8 } },
    { id: "red-blocker", side: "red", type: "soldier", position: { x: 1, y: 8 } },
    { id: "red-vertical-blocker", side: "red", type: "soldier", position: { x: 0, y: 6 } },
    { id: "black-target", side: "black", type: "soldier", position: { x: 2, y: 8 } },
  ]);
  const actions = getLegalActions(position, "red-rook");
  assert.ok(!actions.some((action) => action.to.x === 0 && action.to.y === 6));
  assert.ok(!actions.some((action) => action.to.x === 2 && action.to.y === 8));

  const openPosition = customPosition([
    { id: "red-rook", side: "red", type: "rook", position: { x: 0, y: 8 } },
    { id: "black-target", side: "black", type: "soldier", position: { x: 2, y: 8 } },
  ]);
  const capture = getLegalActions(openPosition, "red-rook").find((action) => action.to.x === 2 && action.to.y === 8);
  const result = applyAction(openPosition, capture);
  assert.equal(result.position.pieces.some((piece) => piece.id === "black-target"), false);
  assert.deepEqual(result.position.pieces.find((piece) => piece.id === "red-rook").position, { x: 2, y: 8 });
  assert.deepEqual(result.animationCommand.capture, { targetId: "black-target", targetType: "soldier" });
});

test("check detection covers rook attack, cannon screen, and flying generals", () => {
  const rookCheck = customPosition([
    { id: "black-rook", side: "black", type: "rook", position: { x: 4, y: 5 } },
  ]);
  assert.equal(isInCheck(rookCheck, "red"), true);
  assert.equal(getGameStatus(rookCheck).kind, "check");

  const cannonCheck = customPosition([
    { id: "black-cannon", side: "black", type: "cannon", position: { x: 4, y: 2 } },
    { id: "black-screen", side: "black", type: "soldier", position: { x: 4, y: 5 } },
  ]);
  assert.equal(isInCheck(cannonCheck, "red"), true);
  const twoScreens = customPosition([
    { id: "black-cannon", side: "black", type: "cannon", position: { x: 4, y: 2 } },
    { id: "black-screen-a", side: "black", type: "soldier", position: { x: 4, y: 5 } },
    { id: "black-screen-b", side: "black", type: "soldier", position: { x: 4, y: 6 } },
  ]);
  assert.equal(isInCheck(twoScreens, "red"), false);

  const facingGenerals = createPosition({
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 4, y: 0 } },
    ],
  });
  assert.equal(isInCheck(facingGenerals, "red"), true);
  assert.equal(isInCheck(facingGenerals, "black"), true);
});

test("legal action generation rejects self-check even when the piece has geometric moves", () => {
  const pinned = customPosition([
    { id: "black-rook", side: "black", type: "rook", position: { x: 4, y: 0 } },
    { id: "red-rook", side: "red", type: "rook", position: { x: 4, y: 8 } },
  ]);
  assert.equal(isInCheck(pinned, "red"), false);
  const pinnedActions = getLegalActions(pinned, "red-rook");
  assert.ok(pinnedActions.length > 0);
  assert.ok(pinnedActions.every((action) => action.to.x === 4), "horizontal moves would expose the red General");

  const illegalGeneralMove = createPosition({
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 2, y: 0 } },
      { id: "black-rook", side: "black", type: "rook", position: { x: 3, y: 0 } },
    ],
  });
  assert.ok(!getLegalActions(illegalGeneralMove, "red-general")
    .some((action) => action.to.x === 3 && action.to.y === 9));
});

test("checkmate and stalemate are distinct terminal states", () => {
  const checkmate = createPosition({
    board: { width: 9, height: 10 },
    sideToMove: "black",
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 4, y: 0 } },
      { id: "red-rook-check", side: "red", type: "rook", position: { x: 4, y: 1 } },
      { id: "red-rook-left", side: "red", type: "rook", position: { x: 3, y: 1 } },
      { id: "red-rook-right", side: "red", type: "rook", position: { x: 5, y: 1 } },
    ],
  });
  assert.equal(isCheckmate(checkmate), true);
  assert.deepEqual(getGameStatus(checkmate), {
    kind: "checkmate",
    sideToMove: "black",
    inCheck: true,
    winner: "red",
    isTerminal: true,
    legalActionCount: 0,
  });

  const stalemate = createPosition({
    board: { width: 9, height: 10 },
    sideToMove: "black",
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 4, y: 0 } },
      { id: "black-blocker", side: "black", type: "advisor", position: { x: 4, y: 1 } },
      { id: "red-rook-left", side: "red", type: "rook", position: { x: 3, y: 1 } },
      { id: "red-rook-right", side: "red", type: "rook", position: { x: 5, y: 1 } },
    ],
  });
  assert.equal(isStalemate(stalemate), true);
  assert.deepEqual(getGameStatus(stalemate), {
    kind: "stalemate",
    sideToMove: "black",
    inCheck: false,
    winner: "red",
    isTerminal: true,
    legalActionCount: 0,
  });
  assert.equal(isDraw(stalemate), false);

  const redStalemate = createPosition({
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 4, y: 0 } },
      { id: "red-blocker", side: "red", type: "advisor", position: { x: 4, y: 8 } },
      { id: "black-rook-left", side: "black", type: "rook", position: { x: 3, y: 8 } },
      { id: "black-rook-right", side: "black", type: "rook", position: { x: 5, y: 8 } },
    ],
  });
  assert.equal(isStalemate(redStalemate), true);
  assert.deepEqual(getGameStatus(redStalemate), {
    kind: "stalemate",
    sideToMove: "red",
    inCheck: false,
    winner: "black",
    isTerminal: true,
    legalActionCount: 0,
  });
  assert.equal(isDraw(redStalemate), false);
});

test("forged, stale, and extra-field Actions are rejected at the apply seam", () => {
  const position = newGame();
  const action = getLegalActions(position, "red-soldier-0").find((candidate) => candidate.to.y === 5);
  assert.throws(
    () => applyAction(position, { ...action, to: { x: 1, y: 5 } }),
    /not legal/,
  );
  const next = applyAction(position, action).position;
  assert.throws(() => applyAction(next, action), /not legal/);
  assert.throws(() => applyAction(position, { ...action, debug: true }), /not legal/);
});

test("repetition and quiet-ply draw policy are explicit and reset starts clean", () => {
  let position = customPosition([
    { id: "red-rook", side: "red", type: "rook", position: { x: 0, y: 8 } },
    { id: "black-rook", side: "black", type: "rook", position: { x: 8, y: 1 } },
  ]);
  const move = (current, id, x, y) => {
    const action = getLegalActions(current, id).find((candidate) => candidate.to.x === x && candidate.to.y === y);
    assert.ok(action, `${id} can move to ${x},${y}`);
    return applyAction(current, action).position;
  };
  for (let cycle = 0; cycle < 2; cycle += 1) {
    position = move(position, "red-rook", 0, cycle === 0 ? 7 : 7);
    position = move(position, "black-rook", 8, cycle === 0 ? 2 : 2);
    position = move(position, "red-rook", 0, 8);
    position = move(position, "black-rook", 8, 1);
  }
  assert.equal(getGameStatus(position).kind, "draw-repetition");
  assert.deepEqual(resetGame(), newGame());

  const quiet = customPosition([
    { id: "red-rook", side: "red", type: "rook", position: { x: 0, y: 8 } },
  ], "red", { halfmoveClock: 120 });
  assert.equal(getGameStatus(quiet).kind, "draw-quiet");

  const roundTrip = deserializePosition(serializePosition(position));
  assert.deepEqual(roundTrip, position);
});
