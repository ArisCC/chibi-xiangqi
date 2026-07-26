import assert from "node:assert/strict";
import test from "node:test";
import { createXiangqiRoomEngine } from "../app/onlineRoom/engineAdapter.js";
import {
  createPosition,
  deserializePosition,
  getGameStatus,
  getLegalActions,
  serializePosition,
} from "../app/domain/xiangqiEngine.js";

test("online production adapter uses the full serialized engine and rejects stale/wrong-side actions", async () => {
  const engine = createXiangqiRoomEngine();
  const initial = await engine.createInitialState({ gameId: "adapter-test" });
  const position = deserializePosition(initial.state);
  assert.equal(position.pieces.length, 32);
  const action = getLegalActions(position, "red-soldier-2")[0];
  assert.ok(action);
  assert.deepEqual(await engine.validateAction({ state: initial.state, action, side: "red", version: 0 }), { ok: true });
  assert.equal((await engine.validateAction({ state: initial.state, action, side: "black", version: 0 })).code, "STALE_POSITION");
  assert.equal((await engine.validateAction({ state: initial.state, action, side: "red", version: 1 })).code, "STALE_POSITION");
  const applied = await engine.applyAction({ state: initial.state, action, side: "red", version: 0 });
  assert.equal(applied.nextTurn, "black");
  assert.equal(deserializePosition(applied.state).ply, 1);
  assert.equal(applied.status, "active");
});

test("online adapter finishes on stalemate and preserves the winner in serialized state", async () => {
  const engine = createXiangqiRoomEngine();
  const before = createPosition({
    board: { width: 9, height: 10 },
    sideToMove: "red",
    pieces: [
      { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
      { id: "black-general", side: "black", type: "general", position: { x: 4, y: 0 } },
      { id: "black-blocker", side: "black", type: "advisor", position: { x: 4, y: 1 } },
      { id: "red-rook-left", side: "red", type: "rook", position: { x: 3, y: 1 } },
      { id: "red-rook-right", side: "red", type: "rook", position: { x: 5, y: 2 } },
    ],
  });
  const action = getLegalActions(before, "red-rook-right").find(
    (candidate) => candidate.to.x === 5 && candidate.to.y === 1,
  );
  assert.ok(action);

  const applied = await engine.applyAction({
    state: serializePosition(before),
    action,
    side: "red",
    version: 0,
  });
  const after = deserializePosition(applied.state);

  assert.equal(applied.status, "finished");
  assert.equal(applied.nextTurn, "black");
  assert.deepEqual(getGameStatus(after), {
    kind: "stalemate",
    sideToMove: "black",
    inCheck: false,
    winner: "red",
    isTerminal: true,
    legalActionCount: 0,
  });
});
