import assert from "node:assert/strict";
import test from "node:test";
import { createXiangqiRoomEngine } from "../app/onlineRoom/engineAdapter.js";
import { deserializePosition, getLegalActions } from "../app/domain/xiangqiEngine.js";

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
