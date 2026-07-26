import assert from "node:assert/strict";
import test from "node:test";

import {
  applyAction,
  createPosition,
  getLegalActions,
  isLegalAction,
  newGame,
} from "../app/domain/xiangqiEngine.js";
import {
  chooseAction,
  evaluatePosition,
  searchBestAction,
} from "../app/domain/xiangqiAi.js";

test("easy and normal AI return a legal deterministic Action", () => {
  const position = newGame();
  const easy = chooseAction(position, { difficulty: "easy" });
  const easyAgain = chooseAction(position, { difficulty: "easy" });
  const normal = chooseAction(position, { difficulty: "normal", maxNodes: 40 });

  assert.ok(easy);
  assert.ok(normal);
  assert.equal(isLegalAction(position, easy), true);
  assert.equal(isLegalAction(position, normal), true);
  assert.deepEqual(easyAgain, easy);
});

test("bounded search stops at its node budget and still supplies the first legal fallback", () => {
  const position = newGame();
  const result = searchBestAction(position, { difficulty: "normal", maxNodes: 1 });
  const legal = getLegalActions(position);

  assert.ok(result.action);
  assert.equal(result.nodes, 1);
  assert.equal(result.completed, false);
  assert.ok(legal.some((action) => action.actorId === result.action.actorId
    && action.to.x === result.action.to.x
    && action.to.y === result.action.to.y));
});

test("material and positional evaluation rewards a winning capture from the side to move", () => {
  const position = createPosition({
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 3, y: 0 } },
      { id: "red-rook", side: "red", type: "rook", position: { x: 0, y: 8 } },
      { id: "black-rook", side: "black", type: "rook", position: { x: 0, y: 5 } },
      { id: "red-soldier", side: "red", type: "soldier", position: { x: 8, y: 6 } },
    ],
  });
  const action = chooseAction(position, { difficulty: "easy", maxNodes: 100 });
  assert.equal(action.actorId, "red-rook");
  assert.deepEqual(action.to, { x: 0, y: 5 });
  const capture = getLegalActions(position, "red-rook").find((candidate) => candidate.to.y === 5);
  const after = applyAction(position, capture).position;
  assert.ok(evaluatePosition(after, "red") > evaluatePosition(position, "red"));
});

test("AI returns null for an already terminal position", () => {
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
  assert.equal(chooseAction(checkmate), null);
});

test("AI preserves the stalemate winner instead of scoring it as a draw", () => {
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

  assert.equal(chooseAction(stalemate), null);
  assert.ok(evaluatePosition(stalemate, "red") > 900_000);
  assert.ok(evaluatePosition(stalemate, "black") < -900_000);
});
