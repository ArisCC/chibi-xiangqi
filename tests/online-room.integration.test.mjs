import test from "node:test";
import assert from "node:assert/strict";
import { MemoryRoomStore } from "../app/onlineRoom/memoryStore.js";
import { OnlineRoomError } from "../app/onlineRoom/errors.js";
import { createOnlineRoomService } from "../app/onlineRoom/service.js";

const RED_TOKEN = "red-token-012345678901234567890123456789";
const BLACK_TOKEN = "black-token-012345678901234567890123456";

function createFakeEngine() {
  let initialCalls = 0;
  return {
    createInitialState() {
      initialCalls += 1;
      return {
        state: { moves: [], initialCall: initialCalls },
        turn: "red",
      };
    },
    validateAction({ state, action, side }) {
      if (action.kind !== "move" || action.side !== side) {
        return { ok: false, code: "INVALID_MOVE", message: "A move must identify its own side." };
      }
      if (action.expectedMoveCount !== state.moves.length) {
        return { ok: false, code: "INVALID_MOVE", message: "The fake engine detected a stale position." };
      }
      return { ok: true };
    },
    applyAction({ state, action, side }) {
      const moves = [...state.moves, `${side}:${action.label}`];
      return {
        state: { moves, initialCall: state.initialCall },
        nextTurn: side === "red" ? "black" : "red",
        status: moves.length >= 2 ? "finished" : "active",
      };
    },
  };
}

function createHarness({ dieRolls = [6, 2] } = {}) {
  const store = new MemoryRoomStore();
  let nextId = 0;
  const ids = (prefix) => `${prefix}-${++nextId}`;
  const tokens = [RED_TOKEN, BLACK_TOKEN];
  const service = createOnlineRoomService({
    store,
    engine: createFakeEngine(),
    generateCode: () => "A2B3C4",
    generateToken: () => tokens.shift(),
    id: ids,
    rollDie: () => dieRolls.shift(),
  });
  return { service, store };
}

async function expectRoomError(promise, code, status) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof OnlineRoomError);
    assert.equal(error.code, code);
    assert.equal(error.status, status);
    return true;
  });
}

test("two clients create, join, sync, reject stale/wrong-side/invalid moves, reconnect, and rematch", async () => {
  const { service, store } = createHarness();
  const created = await service.createRoom();
  assert.match(created.room.code, /^[A-Z2-9]{6}$/);
  assert.equal(created.room.status, "waiting");
  assert.equal(created.room.you.side, null);
  assert.equal(created.player.reconnectToken, RED_TOKEN);

  const joined = await service.joinRoom({ code: created.room.code });
  assert.equal(joined.room.status, "rolling");
  assert.equal(joined.room.you.side, null);
  assert.equal(joined.player.reconnectToken, BLACK_TOKEN);
  assert.notEqual(created.player.reconnectToken, joined.player.reconnectToken);
  assert.equal(joined.room.players.length, 2);

  const creatorRoll = await service.rollOpeningDie({
    code: created.room.code,
    reconnectToken: created.player.reconnectToken,
  });
  assert.equal(creatorRoll.room.status, "rolling");
  assert.deepEqual(creatorRoll.room.openingRoll, {
    round: 1,
    yourRoll: 6,
    opponentRoll: null,
    tied: false,
    red: null,
    black: null,
  });

  const joinedRoll = await service.rollOpeningDie({
    code: created.room.code,
    reconnectToken: joined.player.reconnectToken,
  });
  assert.equal(joinedRoll.room.status, "active");
  assert.equal(joinedRoll.room.you.side, "black");
  assert.deepEqual(joinedRoll.room.openingRoll, {
    round: 1,
    yourRoll: 2,
    opponentRoll: 6,
    tied: false,
    red: 6,
    black: 2,
  });
  const refreshedBlack = await service.joinRoom({
    code: created.room.code,
    reconnectToken: joined.player.reconnectToken,
  });
  assert.equal(refreshedBlack.reconnected, true);
  assert.equal(refreshedBlack.room.you.side, "black");
  assert.equal(refreshedBlack.player.reconnectToken, BLACK_TOKEN);
  const persistedPlayers = [...store.players.values()];
  const persistedTokenFields = JSON.stringify(persistedPlayers);
  assert.doesNotMatch(persistedTokenFields, new RegExp(RED_TOKEN));
  assert.doesNotMatch(persistedTokenFields, new RegExp(BLACK_TOKEN));
  assert.ok(persistedPlayers.every((player) => /^[a-f0-9]{64}$/.test(player.tokenHash)));

  const redMove = {
    kind: "move",
    side: "red",
    label: "red-1",
    expectedMoveCount: 0,
  };
  const acceptedRed = await service.move({
    code: created.room.code,
    reconnectToken: created.player.reconnectToken,
    expectedVersion: 0,
    actionId: "red-1",
    action: redMove,
  });
  assert.equal(acceptedRed.duplicate, false);
  assert.equal(acceptedRed.room.version, 1);
  assert.equal(acceptedRed.room.currentTurn, "black");
  assert.deepEqual(acceptedRed.room.state.moves, ["red:red-1"]);

  const duplicateRed = await service.move({
    code: created.room.code,
    reconnectToken: created.player.reconnectToken,
    expectedVersion: 0,
    actionId: "red-1",
    action: redMove,
  });
  assert.equal(duplicateRed.duplicate, true);
  assert.equal(duplicateRed.room.version, 1);

  await expectRoomError(
    service.move({
      code: created.room.code,
      reconnectToken: joined.player.reconnectToken,
      expectedVersion: 0,
      actionId: "black-stale",
      action: { kind: "move", side: "black", label: "stale", expectedMoveCount: 1 },
    }),
    "STALE_VERSION",
    409,
  );

  await expectRoomError(
    service.move({
      code: created.room.code,
      reconnectToken: created.player.reconnectToken,
      expectedVersion: 1,
      actionId: "black-wrong-turn",
      action: { kind: "move", side: "red", label: "wrong-turn", expectedMoveCount: 1 },
    }),
    "TURN_MISMATCH",
    409,
  );

  await expectRoomError(
    service.move({
      code: created.room.code,
      reconnectToken: created.player.reconnectToken,
      expectedVersion: 1,
      actionId: "red-wrong-side",
      action: { kind: "move", side: "black", label: "wrong-side", expectedMoveCount: 1 },
    }),
    "WRONG_SIDE",
    403,
  );

  await expectRoomError(
    service.move({
      code: created.room.code,
      reconnectToken: joined.player.reconnectToken,
      expectedVersion: 1,
      actionId: "black-invalid",
      action: { kind: "teleport", side: "black", label: "invalid", expectedMoveCount: 1 },
    }),
    "INVALID_MOVE",
    422,
  );

  const acceptedBlack = await service.move({
    code: created.room.code,
    reconnectToken: joined.player.reconnectToken,
    expectedVersion: 1,
    actionId: "black-1",
    action: { kind: "move", side: "black", label: "black-1", expectedMoveCount: 1 },
  });
  assert.equal(acceptedBlack.room.status, "finished");
  assert.equal(acceptedBlack.room.version, 2);
  assert.deepEqual(acceptedBlack.room.state.moves, ["red:red-1", "black:black-1"]);

  const resumed = await service.getState({
    code: created.room.code,
    reconnectToken: created.player.reconnectToken,
    afterVersion: 1,
  });
  assert.equal(resumed.changed, true);
  assert.equal(resumed.room.you.side, "red");
  assert.deepEqual(resumed.room.actions.map((action) => action.version), [2]);

  const pendingRematch = await service.requestRematch({
    code: created.room.code,
    reconnectToken: created.player.reconnectToken,
  });
  assert.equal(pendingRematch.started, false);
  assert.equal(pendingRematch.room.rematch.red, true);

  const restarted = await service.requestRematch({
    code: created.room.code,
    reconnectToken: joined.player.reconnectToken,
  });
  assert.equal(restarted.started, true);
  assert.equal(restarted.room.status, "active");
  assert.equal(restarted.room.version, 3);
  assert.equal(restarted.room.currentTurn, "red");
  assert.equal(restarted.room.gameId, "game-7");
  assert.deepEqual(restarted.room.state.moves, []);
  assert.equal(restarted.room.you.side, "red");

  const creatorAfterRematch = await service.getState({
    code: created.room.code,
    reconnectToken: created.player.reconnectToken,
    afterVersion: 2,
  });
  assert.equal(creatorAfterRematch.room.you.side, "black");

  await expectRoomError(
    service.move({
      code: created.room.code,
      reconnectToken: created.player.reconnectToken,
      expectedVersion: 2,
      actionId: "old-game-action",
      action: { kind: "move", side: "red", label: "old", expectedMoveCount: 2 },
    }),
    "STALE_VERSION",
    409,
  );

  const events = await service.getState({
    code: created.room.code,
    reconnectToken: joined.player.reconnectToken,
    afterVersion: -1,
  });
  assert.deepEqual(events.room.actions.map((action) => action.type), ["move", "move", "rematch"]);
  assert.deepEqual(events.room.actions.map((action) => action.version), [1, 2, 3]);
});

test("each player rolls once and the higher roller receives red across reconnects", async () => {
  const { service } = createHarness({ dieRolls: [1, 5] });
  const created = await service.createRoom();
  const joined = await service.joinRoom({ code: created.room.code });

  await service.rollOpeningDie({
    code: created.room.code,
    reconnectToken: created.player.reconnectToken,
  });
  const resolved = await service.rollOpeningDie({
    code: created.room.code,
    reconnectToken: joined.player.reconnectToken,
  });

  assert.deepEqual(resolved.room.openingRoll, {
    round: 1,
    yourRoll: 5,
    opponentRoll: 1,
    tied: false,
    red: 5,
    black: 1,
  });
  assert.equal(resolved.room.you.side, "red");

  const creator = await service.getState({
    code: created.room.code,
    reconnectToken: created.player.reconnectToken,
    afterVersion: -1,
  });
  assert.equal(creator.room.you.side, "black");

  const reconnectedJoiner = await service.joinRoom({
    code: created.room.code,
    reconnectToken: joined.player.reconnectToken,
  });
  assert.equal(reconnectedJoiner.room.you.side, "red");
});

test("a tied opening roll requires both players to click and roll again", async () => {
  const { service } = createHarness({ dieRolls: [3, 3, 4, 2] });
  const created = await service.createRoom();
  const joined = await service.joinRoom({ code: created.room.code });

  await service.rollOpeningDie({ code: created.room.code, reconnectToken: created.player.reconnectToken });
  const tie = await service.rollOpeningDie({ code: created.room.code, reconnectToken: joined.player.reconnectToken });
  assert.equal(tie.room.status, "rolling");
  assert.equal(tie.room.openingRoll.tied, true);

  const creatorReroll = await service.rollOpeningDie({ code: created.room.code, reconnectToken: created.player.reconnectToken });
  assert.deepEqual(creatorReroll.room.openingRoll, {
    round: 2,
    yourRoll: 4,
    opponentRoll: null,
    tied: false,
    red: null,
    black: null,
  });
  const resolved = await service.rollOpeningDie({ code: created.room.code, reconnectToken: joined.player.reconnectToken });
  assert.equal(resolved.room.status, "active");
  assert.equal(resolved.room.you.side, "black");
  assert.equal(resolved.room.openingRoll.red, 4);
  assert.equal(resolved.room.openingRoll.black, 2);
});

test("invalid and missing reconnect tokens never expose room state", async () => {
  const { service } = createHarness();
  const created = await service.createRoom();
  await expectRoomError(
    service.getState({ code: created.room.code, reconnectToken: "not-a-token" }),
    "ROOM_AUTH_REQUIRED",
    401,
  );
  await expectRoomError(
    service.getState({ code: created.room.code, reconnectToken: "x".repeat(64) }),
    "ROOM_AUTH_FAILED",
    401,
  );
});
