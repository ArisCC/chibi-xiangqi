import assert from "node:assert/strict";
import test from "node:test";
import { performance } from "node:perf_hooks";

import {
  applyAction,
  createPosition,
  getGameStatus,
  getLegalActions,
  newGame,
} from "../app/domain/xiangqiEngine.js";
import { generateFastLegalMoves } from "../app/domain/xiangqiFastSearch.js";
import {
  AI_DIFFICULTIES,
  AI_WORKER_PROFILES,
  searchBestAction,
} from "../app/domain/xiangqiAi.js";

function deterministicRandom(seed = 20261228) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function actionSignature(a) {
  return `${a.from.x},${a.from.y}->${a.to.x},${a.to.y}:${a.type === "capture" || a.isCapture ? "c" : "m"}`;
}

test("fast move generator matches xiangqiEngine.getLegalActions 100% across 500 random playout positions", () => {
  const rand = deterministicRandom(42);
  let checked = 0;

  while (checked < 500) {
    let pos = newGame();
    for (let step = 0; step < 60 && checked < 500; step++) {
      const refActions = getLegalActions(pos);
      const fastActions = generateFastLegalMoves(pos);

      const refSet = refActions.map(actionSignature).sort();
      const fastSet = fastActions.map(actionSignature).sort();
      assert.deepEqual(
        fastSet,
        refSet,
        `Move mismatch at checked=${checked}, ply=${pos.ply}, side=${pos.sideToMove}`,
      );
      checked += 1;

      if (refActions.length === 0) break;
      const pick = refActions[Math.floor(rand() * refActions.length)];
      pos = applyAction(pos, pick).position;
    }
  }
  assert.equal(checked, 500);
});

test("fast search finds immediate stalemate/checkmate wins with mate score", () => {
  const stalemateNear = createPosition({
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 4, y: 0 } },
      { id: "black-advisor", side: "black", type: "advisor", position: { x: 4, y: 1 } },
      { id: "red-rook-l", side: "red", type: "rook", position: { x: 3, y: 2 } },
      { id: "red-rook-r", side: "red", type: "rook", position: { x: 5, y: 1 } },
    ],
  });
  const res = searchBestAction(stalemateNear, { difficulty: "normal" });
  assert.ok(res.action);
  const after = applyAction(stalemateNear, res.action).position;
  const status = getGameStatus(after);
  assert.equal(status.winner, "red");
  assert.ok(res.score > 900_000);
  assert.equal(res.completed, true);
});

test("fast search detects pure stalemate (not in check) at depth=1 horizon", () => {
  // Pure stalemate after moving red-rook-l from (3,2) to (3,1): black is NOT in check but has 0 legal moves
  const pureStalemateNear = createPosition({
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 4, y: 0 } },
      { id: "black-advisor", side: "black", type: "advisor", position: { x: 4, y: 1 } },
      { id: "red-rook-l", side: "red", type: "rook", position: { x: 3, y: 2 } },
      { id: "red-rook-r", side: "red", type: "rook", position: { x: 5, y: 2 } },
      { id: "red-cannon", side: "red", type: "cannon", position: { x: 5, y: 1 } },
    ],
  });
  // At depth=2, leaf is at ply=1 after red's move if black has no moves
  const res = searchBestAction(pureStalemateNear, { difficulty: "hard", depth: 2 });
  assert.ok(res.action);
  assert.ok(res.score > 900_000, `Expected forced stalemate win score > 900000, got ${res.score}`);
  assert.equal(res.completed, true);
});

test("fast search respects cross-history 3-fold repetition draw", () => {
  // Red is up a full rook; moving rook to (0,7) would trigger 3rd repetition draw
  const base = createPosition({
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 3, y: 0 } },
      { id: "red-rook", side: "red", type: "rook", position: { x: 0, y: 8 } },
    ],
  });
  const repeatMove = getLegalActions(base, "red-rook").find((a) => a.to.x === 0 && a.to.y === 7);
  const afterRepeat = applyAction(base, repeatMove).position;
  const repeatKey = afterRepeat.history.at(-1);

  const posWithPriorRepeats = createPosition({
    ...base,
    repetition: {
      ...base.repetition,
      [repeatKey]: 2,
    },
  });
  const res = searchBestAction(posWithPriorRepeats, { difficulty: "normal" });
  assert.ok(res.action);
  // Winning side must avoid moving to (0,7) which would score 0 (3-fold draw)
  assert.notDeepEqual(res.action.to, { x: 0, y: 7 });
  assert.ok(res.score > 500);
});

test("fast search achieves >= 100x speedup on expert depth=3 vs legacy 3439ms baseline", () => {
  const opening = newGame();
  const t0 = performance.now();
  const expert = searchBestAction(opening, { difficulty: "expert" });
  const elapsed = performance.now() - t0;

  assert.ok(expert.action);
  assert.equal(expert.completed, true);
  // Must complete far faster than 34ms (100x faster than 3439ms)
  assert.ok(elapsed < 34, `Expected expert depth=3 < 34ms (100x faster), got ${elapsed.toFixed(2)}ms`);

  // Also test worker profile (depth 5-6 within 260ms budget)
  const t1 = performance.now();
  const deep = searchBestAction(opening, {
    difficulty: "expert",
    ...AI_WORKER_PROFILES.expert,
  });
  const deepMs = performance.now() - t1;
  assert.ok(deep.action);
  assert.ok(deep.depth >= 4, `Expected worker expert depth >= 4, got ${deep.depth}`);
  assert.ok(deepMs < 400, `Expected worker budget bounded, got ${deepMs.toFixed(1)}ms`);
});

test("AI_DIFFICULTIES normal/hard/expert all complete cleanly on opening", () => {
  const pos = newGame();
  for (const diff of ["easy", "normal", "hard", "expert"]) {
    const res = searchBestAction(pos, { difficulty: diff });
    assert.ok(res.action, `${diff} must return an action`);
    assert.ok(res.nodes <= AI_DIFFICULTIES[diff].maxNodes);
  }
});
