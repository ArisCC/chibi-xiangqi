import { createUnwiredRoomEngine, isRoomSide } from "./engineAdapter.js";
import { OnlineRoomError } from "./errors.js";
import { generateReconnectToken, generateRoomCode, hashReconnectToken, normalizeRoomCode, constantTimeEqual } from "./token.js";

const CODE_PATTERN = /^[A-Z2-9]{6}$/;
const ACTION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,96}$/;
const MAX_JSON_BYTES = 256 * 1024;

function now() {
  return new Date().toISOString();
}

function randomId(prefix) {
  return `${prefix}_${generateReconnectToken().slice(0, 24)}`;
}

function copy(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function toJson(value, label) {
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new OnlineRoomError("INVALID_ENGINE_STATE", `${label} must be JSON serializable.`, 500);
  }
  if (serialized === undefined || new TextEncoder().encode(serialized).byteLength > MAX_JSON_BYTES) {
    throw new OnlineRoomError("INVALID_ENGINE_STATE", `${label} must be valid JSON smaller than 256 KiB.`, 500);
  }
  return serialized;
}

function fromJson(serialized, label) {
  try {
    return JSON.parse(serialized);
  } catch {
    throw new OnlineRoomError("CORRUPT_ROOM_STATE", `${label} is not valid JSON.`, 500);
  }
}

function validateCode(code) {
  if (!CODE_PATTERN.test(code)) {
    throw new OnlineRoomError("INVALID_ROOM_CODE", "Room code must be six characters.", 400);
  }
}

function validateActionId(actionId) {
  if (typeof actionId !== "string" || !ACTION_ID_PATTERN.test(actionId)) {
    throw new OnlineRoomError("INVALID_ACTION_ID", "actionId must be 1–96 safe characters.", 400);
  }
}

function normalizeInitialResult(result) {
  if (!result || typeof result !== "object" || !("state" in result) || !isRoomSide(result.turn)) {
    throw new OnlineRoomError(
      "INVALID_ENGINE_RESULT",
      "createInitialState must return { state, turn }.",
      500,
    );
  }
  return { state: copy(result.state), turn: result.turn };
}

function normalizeApplyResult(result) {
  if (!result || typeof result !== "object" || !("state" in result) || !isRoomSide(result.nextTurn)) {
    throw new OnlineRoomError(
      "INVALID_ENGINE_RESULT",
      "applyAction must return { state, nextTurn, status? }.",
      500,
    );
  }
  const status = result.status ?? "active";
  if (status !== "active" && status !== "finished") {
    throw new OnlineRoomError("INVALID_ENGINE_RESULT", "applyAction returned an invalid status.", 500);
  }
  return { state: copy(result.state), nextTurn: result.nextTurn, status };
}

function playerView(player) {
  return { side: player.side, joinedAt: player.createdAt };
}

function actionView(action) {
  return {
    version: action.version,
    actionId: action.actionId,
    side: action.side,
    type: action.eventType,
    action: copy(action.action),
    createdAt: action.createdAt,
  };
}

function roomView(room, players, actions, selfSide) {
  return {
    code: room.code,
    status: room.status,
    gameId: room.gameId,
    version: room.version,
    currentTurn: room.currentTurn,
    state: fromJson(room.stateJson, "state_json"),
    players: players.map(playerView),
    you: selfSide ? { side: selfSide } : null,
    rematch: {
      red: Boolean(room.rematchRed),
      black: Boolean(room.rematchBlack),
    },
    actions: actions.map(actionView),
    updatedAt: room.updatedAt,
  };
}

function duplicateResult(room, players, action, selfSide) {
  return {
    duplicate: true,
    room: roomView(room, players, [action], selfSide),
    acceptedAction: actionView(action),
  };
}

/**
 * Application service for room lifecycle, authorization, optimistic versions,
 * idempotent moves, reconnect snapshots, and the rematch handshake.
 *
 * @param {{store: any, engine?: any, generateCode?: () => string, generateToken?: () => string, id?: (prefix: string) => string}} dependencies
 */
export function createOnlineRoomService({
  store,
  engine = createUnwiredRoomEngine(),
  generateCode = generateRoomCode,
  generateToken = generateReconnectToken,
  id = randomId,
}) {
  if (!store) throw new TypeError("A room store is required.");

  async function findRoom(code) {
    const normalizedCode = normalizeRoomCode(code);
    validateCode(normalizedCode);
    const room = await store.getRoomByCode(normalizedCode);
    if (!room) throw new OnlineRoomError("ROOM_NOT_FOUND", "That room does not exist.", 404);
    return room;
  }

  async function authenticate(room, token) {
    if (typeof token !== "string" || token.length < 32) {
      throw new OnlineRoomError("ROOM_AUTH_REQUIRED", "A reconnect token is required.", 401);
    }
    const tokenHash = await hashReconnectToken(token);
    const player = await store.getPlayerByTokenHash(room.id, tokenHash);
    if (!player || !constantTimeEqual(player.tokenHash, tokenHash)) {
      throw new OnlineRoomError("ROOM_AUTH_FAILED", "The reconnect token is invalid.", 401);
    }
    return player;
  }

  async function createRoom() {
    const gameId = id("game");
    const initial = normalizeInitialResult(await engine.createInitialState({ gameId }));
    const stateJson = toJson(initial.state, "Initial engine state");
    let code = "";
    let roomId = "";
    for (let attempt = 0; attempt < 8; attempt += 1) {
      code = normalizeRoomCode(generateCode());
      if (CODE_PATTERN.test(code) && !(await store.getRoomByCode(code))) break;
      code = "";
    }
    if (!code) throw new OnlineRoomError("ROOM_CODE_UNAVAILABLE", "A room code could not be allocated.", 503);
    roomId = id("room");
    const reconnectToken = generateToken();
    const tokenHash = await hashReconnectToken(reconnectToken);
    const createdAt = now();
    const room = {
      id: roomId,
      code,
      status: "waiting",
      gameId,
      currentTurn: initial.turn,
      version: 0,
      stateJson,
      rematchRed: false,
      rematchBlack: false,
      createdAt,
      updatedAt: createdAt,
    };
    const player = { id: id("player"), roomId, side: "red", tokenHash, createdAt };
    await store.createRoom(room, player);
    return {
      room: roomView(room, [player], [], "red"),
      player: { side: "red", reconnectToken },
    };
  }

  async function joinRoom({ code, reconnectToken = undefined }) {
    const room = await findRoom(code);
    if (reconnectToken) {
      const existingPlayer = await authenticate(room, reconnectToken);
      const players = await store.listPlayers(room.id);
      const actions = await store.listActionsAfter(room.id, -1);
      return {
        room: roomView(room, players, actions, existingPlayer.side),
        player: { side: existingPlayer.side, reconnectToken },
        reconnected: true,
      };
    }
    if (room.status === "finished") {
      throw new OnlineRoomError("ROOM_FINISHED", "This room is finished; use its reconnect token for a rematch.", 409);
    }
    const black = await store.getPlayerBySide(room.id, "black");
    if (black) throw new OnlineRoomError("ROOM_FULL", "That room already has two players.", 409);
    const token = generateToken();
    const tokenHash = await hashReconnectToken(token);
    const player = { id: id("player"), roomId: room.id, side: "black", tokenHash, createdAt: now() };
    const updatedRoom = await store.addPlayer(room.id, player);
    if (!updatedRoom) {
      const latestRoom = await store.getRoomById(room.id);
      const latestBlack = latestRoom ? await store.getPlayerBySide(room.id, "black") : null;
      if (latestBlack) throw new OnlineRoomError("ROOM_FULL", "That room already has two players.", 409);
      throw new OnlineRoomError("ROOM_JOIN_RACE", "The room changed while joining; refresh and try again.", 409);
    }
    const players = await store.listPlayers(room.id);
    const actions = await store.listActionsAfter(room.id, -1);
    return {
      room: roomView(updatedRoom, players, actions, "black"),
      player: { side: "black", reconnectToken: token },
      reconnected: false,
    };
  }

  async function getState({ code, reconnectToken, afterVersion = -1 }) {
    const room = await findRoom(code);
    const player = await authenticate(room, reconnectToken);
    if (!Number.isInteger(afterVersion) || afterVersion < -1) {
      throw new OnlineRoomError("INVALID_VERSION", "afterVersion must be an integer >= -1.", 400);
    }
    const players = await store.listPlayers(room.id);
    const actions = await store.listActionsAfter(room.id, afterVersion);
    return {
      room: roomView(room, players, actions, player.side),
      changed: room.version > afterVersion,
    };
  }

  async function move({ code, reconnectToken, expectedVersion, actionId, action }) {
    const room = await findRoom(code);
    const player = await authenticate(room, reconnectToken);
    validateActionId(actionId);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
      throw new OnlineRoomError("INVALID_VERSION", "expectedVersion must be a non-negative integer.", 400);
    }
    if (action === null || typeof action !== "object" || Array.isArray(action)) {
      throw new OnlineRoomError("INVALID_ACTION", "action must be a JSON object.", 400);
    }
    const existing = await store.getActionById(room.id, actionId);
    if (existing) {
      const existingJson = toJson(existing.action, "action");
      const requestedJson = toJson(action, "action");
      if (existing.side !== player.side || existingJson !== requestedJson) {
        throw new OnlineRoomError("ACTION_ID_REUSED", "actionId is already bound to another action.", 409);
      }
      const players = await store.listPlayers(room.id);
      return duplicateResult(room, players, existing, player.side);
    }
    if (room.status !== "active") {
      throw new OnlineRoomError(
        room.status === "waiting" ? "ROOM_WAITING" : "ROOM_FINISHED",
        room.status === "waiting" ? "Waiting for the second player to join." : "The game is finished; request a rematch.",
        409,
      );
    }
    if (expectedVersion !== room.version) {
      throw new OnlineRoomError("STALE_VERSION", "The room changed; refresh before sending this move.", 409, {
        currentVersion: room.version,
      });
    }
    if (typeof action.side === "string" && action.side !== player.side) {
      throw new OnlineRoomError("WRONG_SIDE", "The action side does not match the reconnect token.", 403);
    }
    if (player.side !== room.currentTurn) {
      throw new OnlineRoomError("TURN_MISMATCH", "It is not this player’s turn.", 409, {
        currentTurn: room.currentTurn,
      });
    }
    const state = fromJson(room.stateJson, "state_json");
    let validation;
    try {
      validation = await engine.validateAction({ state, action: copy(action), side: player.side, version: room.version });
    } catch (error) {
      throw new OnlineRoomError("ENGINE_VALIDATION_FAILED", error instanceof Error ? error.message : "The game engine rejected the action.", 422);
    }
    if (!validation || validation.ok !== true) {
      throw new OnlineRoomError(
        validation?.code ?? "INVALID_ACTION",
        validation?.message ?? "The game engine rejected the action.",
        422,
      );
    }
    let applied;
    try {
      applied = normalizeApplyResult(await engine.applyAction({ state, action: copy(action), side: player.side, version: room.version }));
    } catch (error) {
      if (error instanceof OnlineRoomError) throw error;
      throw new OnlineRoomError("ENGINE_APPLY_FAILED", error instanceof Error ? error.message : "The game engine could not apply the action.", 422);
    }
    const nextVersion = room.version + 1;
    const nextRoom = {
      ...room,
      status: applied.status,
      currentTurn: applied.nextTurn,
      version: nextVersion,
      stateJson: toJson(applied.state, "Applied engine state"),
      updatedAt: now(),
    };
    const actionRecord = {
      eventId: id("event"),
      roomId: room.id,
      gameId: room.gameId,
      version: nextVersion,
      actionId,
      side: player.side,
      eventType: "move",
      action: copy(action),
      state: copy(applied.state),
      createdAt: nextRoom.updatedAt,
    };
    const committed = await store.commitMove({
      roomId: room.id,
      expectedVersion,
      expectedTurn: player.side,
      room: nextRoom,
      action: actionRecord,
    });
    if (!committed) {
      throw new OnlineRoomError("STALE_VERSION", "The room changed while this move was being committed; refresh and retry.", 409);
    }
    const players = await store.listPlayers(room.id);
    return {
      duplicate: false,
      room: roomView(committed, players, [actionRecord], player.side),
      acceptedAction: actionView(actionRecord),
    };
  }

  async function requestRematch({ code, reconnectToken }) {
    const room = await findRoom(code);
    const player = await authenticate(room, reconnectToken);
    if (room.status !== "finished") {
      throw new OnlineRoomError("REMATCH_NOT_READY", "A rematch is available after the game finishes.", 409);
    }
    const requestedRoom = await store.requestRematch(room.id, player.side);
    if (!requestedRoom) throw new OnlineRoomError("REMATCH_NOT_READY", "A rematch is no longer available.", 409);
    if (!(requestedRoom.rematchRed && requestedRoom.rematchBlack)) {
      const players = await store.listPlayers(room.id);
      return {
        started: false,
        room: roomView(requestedRoom, players, [], player.side),
      };
    }
    const gameId = id("game");
    const initial = normalizeInitialResult(await engine.createInitialState({ gameId }));
    const nextVersion = requestedRoom.version + 1;
    const resetRoom = {
      ...requestedRoom,
      status: "active",
      gameId,
      currentTurn: initial.turn,
      version: nextVersion,
      stateJson: toJson(initial.state, "Rematch initial engine state"),
      rematchRed: false,
      rematchBlack: false,
      updatedAt: now(),
    };
    const resetAction = {
      eventId: id("event"),
      roomId: requestedRoom.id,
      gameId,
      version: nextVersion,
      actionId: `rematch:${gameId}`,
      side: player.side,
      eventType: "rematch",
      action: { type: "rematch", gameId },
      state: copy(initial.state),
      createdAt: resetRoom.updatedAt,
    };
    const committed = await store.resetAfterRematch({ roomId: room.id, room: resetRoom, action: resetAction });
    if (!committed) {
      const current = await store.getRoomById(room.id);
      if (current?.status === "active" && current.version >= nextVersion) {
        const players = await store.listPlayers(room.id);
        return { started: true, room: roomView(current, players, [], player.side) };
      }
      throw new OnlineRoomError("REMATCH_RACE", "The rematch changed while it was starting; refresh the room.", 409);
    }
    const players = await store.listPlayers(room.id);
    return {
      started: true,
      room: roomView(committed, players, [resetAction], player.side),
    };
  }

  return Object.freeze({ createRoom, joinRoom, getState, move, requestRematch });
}
