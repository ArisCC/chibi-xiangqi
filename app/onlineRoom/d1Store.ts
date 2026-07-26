type RoomSide = "red" | "black";
type RoomStatus = "waiting" | "rolling" | "active" | "finished";

export type StoredRoom = {
  id: string;
  code: string;
  status: RoomStatus;
  gameId: string;
  currentTurn: RoomSide;
  version: number;
  stateJson: string;
  rematchRed: boolean;
  rematchBlack: boolean;
  openingRollJson: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StoredPlayer = {
  id: string;
  roomId: string;
  side: RoomSide;
  tokenHash: string;
  createdAt: string;
};

export type StoredAction = {
  eventId: string;
  roomId: string;
  gameId: string;
  version: number;
  actionId: string;
  side: RoomSide;
  eventType: "move" | "rematch";
  action: unknown;
  state: unknown;
  createdAt: string;
};

type RoomRow = {
  id: string;
  code: string;
  status: RoomStatus;
  game_id: string;
  current_turn: RoomSide;
  version: number;
  state_json: string;
  rematch_red: number;
  rematch_black: number;
  opening_roll_json: string | null;
  created_at: string;
  updated_at: string;
};

type PlayerRow = {
  id: string;
  room_id: string;
  side: RoomSide;
  token_hash: string;
  created_at: string;
};

type ActionRow = {
  event_id: string;
  room_id: string;
  game_id: string;
  version: number;
  action_id: string;
  side: RoomSide;
  event_type: "move" | "rematch";
  action_json: string;
  state_json: string;
  created_at: string;
};

type D1Result<TRow> = {
  meta: { changes?: number };
  results: TRow[];
};

function mapRoom(row: RoomRow | null): StoredRoom | null {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    gameId: row.game_id,
    currentTurn: row.current_turn,
    version: row.version,
    stateJson: row.state_json,
    rematchRed: row.rematch_red === 1,
    rematchBlack: row.rematch_black === 1,
    openingRollJson: row.opening_roll_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPlayer(row: PlayerRow | null): StoredPlayer | null {
  if (!row) return null;
  return {
    id: row.id,
    roomId: row.room_id,
    side: row.side,
    tokenHash: row.token_hash,
    createdAt: row.created_at,
  };
}

function parseJson(value: string): unknown {
  return JSON.parse(value);
}

function mapAction(row: ActionRow | null): StoredAction | null {
  if (!row) return null;
  return {
    eventId: row.event_id,
    roomId: row.room_id,
    gameId: row.game_id,
    version: row.version,
    actionId: row.action_id,
    side: row.side,
    eventType: row.event_type,
    action: parseJson(row.action_json),
    state: parseJson(row.state_json),
    createdAt: row.created_at,
  };
}

function changes(result: D1Result<unknown>): number {
  return result.meta.changes ?? 0;
}

/**
 * D1 persistence adapter. The service performs all authorization and engine
 * work; this adapter only maps the room model to the versioned SQLite schema.
 */
export function createD1RoomStore(database: D1Database): {
  createRoom(room: StoredRoom, player: StoredPlayer): Promise<StoredRoom>;
  getRoomByCode(code: string): Promise<StoredRoom | null>;
  getRoomById(id: string): Promise<StoredRoom | null>;
  listPlayers(roomId: string): Promise<StoredPlayer[]>;
  getPlayerByTokenHash(roomId: string, tokenHash: string): Promise<StoredPlayer | null>;
  getPlayerBySide(roomId: string, side: RoomSide): Promise<StoredPlayer | null>;
  addPlayer(roomId: string, player: StoredPlayer, openingRollJson: string): Promise<StoredRoom | null>;
  updateOpeningRoll(roomId: string, expectedOpeningRollJson: string, openingRollJson: string): Promise<StoredRoom | null>;
  finishOpeningRoll(input: { roomId: string; expectedOpeningRollJson: string; openingRollJson: string; redPlayerId: string; updatedAt: string }): Promise<StoredRoom | null>;
  getActionById(roomId: string, actionId: string): Promise<StoredAction | null>;
  listActionsAfter(roomId: string, version: number): Promise<StoredAction[]>;
  commitMove(input: { roomId: string; expectedVersion: number; expectedTurn: RoomSide; room: StoredRoom; action: StoredAction }): Promise<StoredRoom | null>;
  requestRematch(roomId: string, side: RoomSide): Promise<StoredRoom | null>;
  resetAfterRematch(input: { roomId: string; room: StoredRoom; action: StoredAction }): Promise<StoredRoom | null>;
} {
  async function createRoom(room: StoredRoom, player: StoredPlayer) {
    await database.batch([
      database
        .prepare(
          `INSERT INTO online_rooms
            (id, code, status, game_id, current_turn, version, state_json, rematch_red, rematch_black, opening_roll_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          room.id,
          room.code,
          room.status,
          room.gameId,
          room.currentTurn,
          room.version,
          room.stateJson,
          room.rematchRed ? 1 : 0,
          room.rematchBlack ? 1 : 0,
          room.openingRollJson,
          room.createdAt,
          room.updatedAt,
        ),
      database
        .prepare(
          `INSERT INTO online_room_players
            (id, room_id, side, token_hash, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(player.id, player.roomId, player.side, player.tokenHash, player.createdAt),
    ]);
    return room;
  }

  async function getRoomByCode(code: string) {
    const row = await database
      .prepare("SELECT * FROM online_rooms WHERE code = ? LIMIT 1")
      .bind(code)
      .first<RoomRow>();
    return mapRoom(row);
  }

  async function getRoomById(id: string) {
    const row = await database
      .prepare("SELECT * FROM online_rooms WHERE id = ? LIMIT 1")
      .bind(id)
      .first<RoomRow>();
    return mapRoom(row);
  }

  async function listPlayers(roomId: string) {
    const result = await database
      .prepare("SELECT * FROM online_room_players WHERE room_id = ? ORDER BY side ASC")
      .bind(roomId)
      .all<PlayerRow>();
    return result.results.map((row) => mapPlayer(row)).filter((row): row is StoredPlayer => row !== null);
  }

  async function getPlayerByTokenHash(roomId: string, tokenHash: string) {
    const row = await database
      .prepare("SELECT * FROM online_room_players WHERE room_id = ? AND token_hash = ? LIMIT 1")
      .bind(roomId, tokenHash)
      .first<PlayerRow>();
    return mapPlayer(row);
  }

  async function getPlayerBySide(roomId: string, side: RoomSide) {
    const row = await database
      .prepare("SELECT * FROM online_room_players WHERE room_id = ? AND side = ? LIMIT 1")
      .bind(roomId, side)
      .first<PlayerRow>();
    return mapPlayer(row);
  }

  async function addPlayer(roomId: string, player: StoredPlayer, openingRollJson: string) {
    const result = await database.batch([
      database
        .prepare(
          `INSERT INTO online_room_players
            (id, room_id, side, token_hash, created_at)
           SELECT ?, ?, ?, ?, ?
           WHERE EXISTS (
             SELECT 1 FROM online_rooms WHERE id = ? AND status = 'waiting'
           )
           AND NOT EXISTS (
             SELECT 1 FROM online_room_players WHERE room_id = ? AND side = 'black'
           )`,
        )
        .bind(player.id, roomId, player.side, player.tokenHash, player.createdAt, roomId, roomId),
      database
        .prepare(
          `UPDATE online_rooms
           SET status = 'rolling', opening_roll_json = ?, updated_at = ?
           WHERE id = ? AND status = 'waiting'
             AND EXISTS (SELECT 1 FROM online_room_players WHERE id = ?)`,
        )
        .bind(openingRollJson, player.createdAt, roomId, player.id),
    ]);
    if (changes(result[0]) !== 1 || changes(result[1]) !== 1) return null;
    return getRoomById(roomId);
  }

  async function updateOpeningRoll(roomId: string, expectedOpeningRollJson: string, openingRollJson: string) {
    const result = await database
      .prepare(
        `UPDATE online_rooms
         SET opening_roll_json = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'rolling' AND opening_roll_json = ?`,
      )
      .bind(openingRollJson, roomId, expectedOpeningRollJson)
      .run();
    if (changes(result) !== 1) return null;
    return getRoomById(roomId);
  }

  async function finishOpeningRoll({ roomId, expectedOpeningRollJson, openingRollJson, redPlayerId, updatedAt }: {
    roomId: string;
    expectedOpeningRollJson: string;
    openingRollJson: string;
    redPlayerId: string;
    updatedAt: string;
  }) {
    const redPlayer = await database
      .prepare("SELECT * FROM online_room_players WHERE room_id = ? AND side = 'red' LIMIT 1")
      .bind(roomId)
      .first<PlayerRow>();
    if (!redPlayer) return null;
    const needsSwap = redPlayer.id !== redPlayerId;
    const temporarySide = `opening-roll:${redPlayerId}`;
    const statements = [];
    if (needsSwap) {
      statements.push(
        database.prepare(
          `UPDATE online_room_players SET side = ?
           WHERE room_id = ? AND side = 'red'
             AND EXISTS (SELECT 1 FROM online_rooms WHERE id = ? AND status = 'rolling' AND opening_roll_json = ?)`,
        ).bind(temporarySide, roomId, roomId, expectedOpeningRollJson),
        database.prepare(
          `UPDATE online_room_players SET side = 'red'
           WHERE room_id = ? AND id = ?
             AND EXISTS (SELECT 1 FROM online_room_players WHERE room_id = ? AND side = ?)`,
        ).bind(roomId, redPlayerId, roomId, temporarySide),
        database.prepare(
          `UPDATE online_room_players SET side = 'black' WHERE room_id = ? AND side = ?`,
        ).bind(roomId, temporarySide),
      );
    }
    statements.push(
      database.prepare(
        `UPDATE online_rooms
         SET status = 'active', opening_roll_json = ?, updated_at = ?
         WHERE id = ? AND status = 'rolling' AND opening_roll_json = ?`,
      ).bind(openingRollJson, updatedAt, roomId, expectedOpeningRollJson),
    );
    const result = await database.batch(statements);
    if (result.some((entry) => changes(entry) !== 1)) return null;
    return getRoomById(roomId);
  }

  async function getActionById(roomId: string, actionId: string) {
    const row = await database
      .prepare("SELECT * FROM online_room_actions WHERE room_id = ? AND action_id = ? LIMIT 1")
      .bind(roomId, actionId)
      .first<ActionRow>();
    return mapAction(row);
  }

  async function listActionsAfter(roomId: string, version: number) {
    const result = await database
      .prepare(
        `SELECT * FROM online_room_actions
         WHERE room_id = ? AND version > ?
         ORDER BY version ASC`,
      )
      .bind(roomId, version)
      .all<ActionRow>();
    return result.results.map((row) => mapAction(row)).filter((row): row is StoredAction => row !== null);
  }

  async function commitMove({ roomId, expectedVersion, expectedTurn, room, action }: {
    roomId: string;
    expectedVersion: number;
    expectedTurn: RoomSide;
    room: StoredRoom;
    action: StoredAction;
  }) {
    const result = await database.batch([
      database
        .prepare(
          `UPDATE online_rooms
           SET status = ?, game_id = ?, current_turn = ?, version = ?, state_json = ?,
               rematch_red = ?, rematch_black = ?, updated_at = ?
           WHERE id = ? AND status = 'active' AND version = ? AND current_turn = ?`,
        )
        .bind(
          room.status,
          room.gameId,
          room.currentTurn,
          room.version,
          room.stateJson,
          room.rematchRed ? 1 : 0,
          room.rematchBlack ? 1 : 0,
          room.updatedAt,
          roomId,
          expectedVersion,
          expectedTurn,
        ),
      database
        .prepare(
          `INSERT INTO online_room_actions
            (event_id, room_id, game_id, version, action_id, side, event_type, action_json, state_json, created_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
           WHERE EXISTS (
             SELECT 1 FROM online_rooms
             WHERE id = ? AND version = ? AND status = ? AND current_turn = ?
           )`,
        )
        .bind(
          action.eventId,
          action.roomId,
          action.gameId,
          action.version,
          action.actionId,
          action.side,
          action.eventType,
          JSON.stringify(action.action),
          JSON.stringify(action.state),
          action.createdAt,
          roomId,
          room.version,
          room.status,
          room.currentTurn,
        ),
    ]);
    if (changes(result[0]) !== 1 || changes(result[1]) !== 1) return null;
    return room;
  }

  async function requestRematch(roomId: string, side: RoomSide) {
    const column = side === "red" ? "rematch_red" : "rematch_black";
    await database
      .prepare(
        `UPDATE online_rooms
         SET ${column} = 1, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'finished'`,
      )
      .bind(roomId)
      .run();
    return getRoomById(roomId);
  }

  async function resetAfterRematch({ roomId, room, action }: { roomId: string; room: StoredRoom; action: StoredAction }) {
    const temporarySide = `rematch:${room.gameId}`;
    const result = await database.batch([
      database
        .prepare(
          `UPDATE online_room_players SET side = ?
           WHERE room_id = ? AND side = 'red'
             AND EXISTS (SELECT 1 FROM online_rooms WHERE id = ? AND status = 'finished' AND rematch_red = 1 AND rematch_black = 1)`,
        )
        .bind(temporarySide, roomId, roomId),
      database
        .prepare(
          `UPDATE online_room_players SET side = 'red'
           WHERE room_id = ? AND side = 'black'
             AND EXISTS (SELECT 1 FROM online_room_players WHERE room_id = ? AND side = ?)`,
        )
        .bind(roomId, roomId, temporarySide),
      database
        .prepare("UPDATE online_room_players SET side = 'black' WHERE room_id = ? AND side = ?")
        .bind(roomId, temporarySide),
      database
        .prepare(
          `UPDATE online_rooms
           SET status = 'active', game_id = ?, current_turn = ?, version = ?, state_json = ?,
               rematch_red = 0, rematch_black = 0, updated_at = ?
           WHERE id = ? AND status = 'finished' AND rematch_red = 1 AND rematch_black = 1`,
        )
        .bind(
          room.gameId,
          room.currentTurn,
          room.version,
          room.stateJson,
          room.updatedAt,
          roomId,
        ),
      database
        .prepare(
          `INSERT INTO online_room_actions
            (event_id, room_id, game_id, version, action_id, side, event_type, action_json, state_json, created_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
           WHERE EXISTS (
             SELECT 1 FROM online_rooms WHERE id = ? AND status = 'active' AND version = ? AND game_id = ?
           )
           AND NOT EXISTS (
             SELECT 1 FROM online_room_actions WHERE room_id = ? AND version = ?
           )`,
        )
        .bind(
          action.eventId,
          action.roomId,
          action.gameId,
          action.version,
          action.actionId,
          action.side,
          action.eventType,
          JSON.stringify(action.action),
          JSON.stringify(action.state),
          action.createdAt,
          roomId,
          room.version,
          room.gameId,
          roomId,
          room.version,
        ),
    ]);
    if (result.some((entry) => changes(entry) !== 1)) return null;
    return room;
  }

  return {
    createRoom,
    getRoomByCode,
    getRoomById,
    listPlayers,
    getPlayerByTokenHash,
    getPlayerBySide,
    addPlayer,
    updateOpeningRoll,
    finishOpeningRoll,
    getActionById,
    listActionsAfter,
    commitMove,
    requestRematch,
    resetAfterRematch,
  };
}
