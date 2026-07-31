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
  AI_DIFFICULTIES,
  AI_DIFFICULTY_LABELS,
  chooseAction,
  evaluatePosition,
  searchBestAction,
} from "../app/domain/xiangqiAi.js";

function poisonedCapturePosition() {
  return createPosition({
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 3, y: 0 } },
      { id: "red-rook", side: "red", type: "rook", position: { x: 0, y: 8 } },
      { id: "black-cannon", side: "black", type: "cannon", position: { x: 0, y: 5 } },
      { id: "black-rook", side: "black", type: "rook", position: { x: 0, y: 2 } },
      { id: "red-soldier", side: "red", type: "soldier", position: { x: 8, y: 7 } },
    ],
  });
}

test("AI exposes five difficulty levels with distinct product-facing labels and budgets", () => {
  assert.deepEqual(Object.keys(AI_DIFFICULTIES), ["beginner", "easy", "normal", "hard", "expert"]);
  assert.deepEqual(Object.values(AI_DIFFICULTY_LABELS), ["入門", "簡單", "普通", "困難", "高手"]);
  assert.ok(AI_DIFFICULTIES.beginner.maxNodes < AI_DIFFICULTIES.easy.maxNodes);
  assert.ok(AI_DIFFICULTIES.easy.depth < AI_DIFFICULTIES.normal.depth);
  assert.ok(AI_DIFFICULTIES.normal.depth < AI_DIFFICULTIES.hard.depth);
  assert.ok(AI_DIFFICULTIES.hard.maxNodes < AI_DIFFICULTIES.expert.maxNodes);
});

test("beginner stays legal and deterministic while deliberately avoiding search quality", () => {
  const position = newGame();
  const first = searchBestAction(position, { difficulty: "beginner" });
  const second = searchBestAction(position, { difficulty: "beginner" });
  assert.ok(first.action);
  assert.deepEqual(second.action, first.action);
  assert.equal(isLegalAction(position, first.action), true);
  assert.equal(first.strategy, "deterministic-legal");
  assert.equal(first.nodes, 0);
});

test("ordinary and stronger levels avoid a poisoned capture that easy greedily takes", () => {
  const position = poisonedCapturePosition();
  const easy = chooseAction(position, { difficulty: "easy" });
  const normal = chooseAction(position, { difficulty: "normal", maxNodes: 1000 });
  const hard = chooseAction(position, { difficulty: "hard", maxNodes: 3000 });
  const expert = chooseAction(position, { difficulty: "expert", maxNodes: 6000 });

  assert.equal(easy.actorId, "red-rook");
  assert.deepEqual(easy.to, { x: 0, y: 5 });
  for (const action of [normal, hard, expert]) {
    assert.ok(action);
    assert.equal(isLegalAction(position, action), true);
    assert.notDeepEqual(action.to, { x: 0, y: 5 });
  }
});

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
