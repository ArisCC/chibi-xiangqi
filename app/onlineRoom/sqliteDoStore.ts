/**
 * SQLite-backed Durable Object room store (Cloudflare Workers Free Plan compatible).
 *
 * Wraps every multi-statement mutation inside synchronous `storage.transactionSync(...)`
 * so concurrent requests or constraint failures never leave partial writes or temporary
 * side values in SQLite.
 */

type RoomRow = {
  id: string;
  code: string;
  status: string;
  game_id: string;
  current_turn: string;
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
  side: string;
  token_hash: string;
  created_at: string;
};

type ActionRow = {
  event_id: string;
  room_id: string;
  game_id: string;
  version: number;
  action_id: string;
  side: string;
  event_type: string;
  action_json: string;
  state_json: string;
  created_at: string;
};

type RoomRecord = {
  id: string;
  code: string;
  status: string;
  gameId: string;
  currentTurn: string;
  version: number;
  stateJson: string;
  rematchRed: boolean;
  rematchBlack: boolean;
  openingRollJson: string | null;
  createdAt: string;
  updatedAt: string;
};

type PlayerRecord = {
  id: string;
  roomId: string;
  side: string;
  tokenHash: string;
  createdAt: string;
};

type ActionRecord = {
  eventId: string;
  roomId: string;
  gameId: string;
  version: number;
  actionId: string;
  side: string;
  eventType: string;
  action: unknown;
  state: unknown;
  createdAt: string;
};

function mapRoom(row: RoomRow | null): RoomRecord | null {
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
    openingRollJson: row.opening_roll_json ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPlayer(row: PlayerRow | null): PlayerRecord | null {
  if (!row) return null;
  return {
    id: row.id,
    roomId: row.room_id,
    side: row.side,
    tokenHash: row.token_hash,
    createdAt: row.created_at,
  };
}

function mapAction(row: ActionRow | null): ActionRecord | null {
  if (!row) return null;
  return {
    eventId: row.event_id,
    roomId: row.room_id,
    gameId: row.game_id,
    version: row.version,
    actionId: row.action_id,
    side: row.side,
    eventType: row.event_type,
    action: JSON.parse(row.action_json),
    state: JSON.parse(row.state_json),
    createdAt: row.created_at,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message);
}

export class SqliteDoRoomStore {
  private storage: DurableObjectStorage;
  private sql: SqlStorage;

  constructor(storage: DurableObjectStorage) {
    this.storage = storage;
    this.sql = storage.sql;
    this.ensureSchema();
  }

  private ensureSchema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY NOT NULL,
        code TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL,
        game_id TEXT NOT NULL,
        current_turn TEXT NOT NULL,
        version INTEGER NOT NULL,
        state_json TEXT NOT NULL,
        rematch_red INTEGER NOT NULL DEFAULT 0,
        rematch_black INTEGER NOT NULL DEFAULT 0,
        opening_roll_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS room_players (
        id TEXT PRIMARY KEY NOT NULL,
        room_id TEXT NOT NULL,
        side TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(room_id, side),
        UNIQUE(room_id, token_hash)
      );
      CREATE TABLE IF NOT EXISTS room_actions (
        event_id TEXT PRIMARY KEY NOT NULL,
        room_id TEXT NOT NULL,
        game_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        action_id TEXT NOT NULL,
        side TEXT NOT NULL,
        event_type TEXT NOT NULL,
        action_json TEXT NOT NULL,
        state_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(room_id, version),
        UNIQUE(room_id, action_id)
      );
    `);
  }

  private first<T extends Record<string, SqlStorageValue>>(query: string, ...bindings: unknown[]): T | null {
    const rows = this.sql.exec<T>(query, ...bindings).toArray();
    return rows.length > 0 ? rows[0] : null;
  }

  private all<T extends Record<string, SqlStorageValue>>(query: string, ...bindings: unknown[]): T[] {
    return this.sql.exec<T>(query, ...bindings).toArray();
  }

  private getRoomByIdSync(id: string) {
    return mapRoom(this.first<RoomRow>(`SELECT * FROM rooms WHERE id = ?`, id));
  }

  private listPlayersSync(roomId: string) {
    return this.all<PlayerRow>(`SELECT * FROM room_players WHERE room_id = ?`, roomId)
      .map((row) => mapPlayer(row)!);
  }

  async createRoom(room: RoomRecord, player: PlayerRecord) {
    return this.storage.transactionSync(() => {
      this.sql.exec(
        `INSERT INTO rooms (id, code, status, game_id, current_turn, version, state_json, rematch_red, rematch_black, opening_roll_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        room.id, room.code, room.status, room.gameId, room.currentTurn, room.version,
        room.stateJson, room.rematchRed ? 1 : 0, room.rematchBlack ? 1 : 0,
        room.openingRollJson ?? null, room.createdAt, room.updatedAt,
      );
      this.sql.exec(
        `INSERT INTO room_players (id, room_id, side, token_hash, created_at) VALUES (?, ?, ?, ?, ?)`,
        player.id, player.roomId, player.side, player.tokenHash, player.createdAt,
      );
      return this.getRoomByIdSync(room.id);
    });
  }

  async getRoomByCode(code: string) {
    return mapRoom(this.first<RoomRow>(`SELECT * FROM rooms WHERE code = ?`, code));
  }

  async getRoomById(id: string) {
    return this.getRoomByIdSync(id);
  }

  async listPlayers(roomId: string) {
    return this.listPlayersSync(roomId);
  }

  async getPlayerByTokenHash(roomId: string, tokenHash: string) {
    return mapPlayer(
      this.first<PlayerRow>(`SELECT * FROM room_players WHERE room_id = ? AND token_hash = ?`, roomId, tokenHash),
    );
  }

  async getPlayerBySide(roomId: string, side: string) {
    return mapPlayer(
      this.first<PlayerRow>(`SELECT * FROM room_players WHERE room_id = ? AND side = ?`, roomId, side),
    );
  }

  async addPlayer(roomId: string, player: PlayerRecord, openingRollJson: string) {
    try {
      return this.storage.transactionSync(() => {
        const room = this.getRoomByIdSync(roomId);
        const hasBlack = this.first<PlayerRow>(`SELECT * FROM room_players WHERE room_id = ? AND side = 'black'`, roomId);
        if (!room || room.status !== "waiting" || hasBlack) return null;
        const updatedAt = new Date().toISOString();
        this.sql.exec(
          `INSERT INTO room_players (id, room_id, side, token_hash, created_at) VALUES (?, ?, ?, ?, ?)`,
          player.id, roomId, player.side, player.tokenHash, player.createdAt,
        );
        this.sql.exec(
          `UPDATE rooms SET status = 'rolling', opening_roll_json = ?, updated_at = ? WHERE id = ?`,
          openingRollJson, updatedAt, roomId,
        );
        return this.getRoomByIdSync(roomId);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) return null;
      throw error;
    }
  }

  async updateOpeningRoll(roomId: string, expectedOpeningRollJson: string, openingRollJson: string) {
    return this.storage.transactionSync(() => {
      const room = this.getRoomByIdSync(roomId);
      if (!room || room.status !== "rolling" || room.openingRollJson !== expectedOpeningRollJson) return null;
      const updatedAt = new Date().toISOString();
      this.sql.exec(
        `UPDATE rooms SET opening_roll_json = ?, updated_at = ? WHERE id = ?`,
        openingRollJson, updatedAt, roomId,
      );
      return this.getRoomByIdSync(roomId);
    });
  }

  async finishOpeningRoll({
    roomId,
    expectedOpeningRollJson,
    openingRollJson,
    redPlayerId,
    updatedAt,
  }: {
    roomId: string;
    expectedOpeningRollJson: string;
    openingRollJson: string;
    redPlayerId: string;
    updatedAt: string;
  }) {
    return this.storage.transactionSync(() => {
      const room = this.getRoomByIdSync(roomId);
      if (!room || room.status !== "rolling" || room.openingRollJson !== expectedOpeningRollJson) return null;
      const players = this.listPlayersSync(roomId);
      const redPlayer = players.find((p) => p.id === redPlayerId);
      const otherPlayer = players.find((p) => p.id !== redPlayerId);
      if (!redPlayer || !otherPlayer) return null;

      this.sql.exec(`UPDATE room_players SET side = 'tmp_red' WHERE id = ?`, redPlayer.id);
      this.sql.exec(`UPDATE room_players SET side = 'black' WHERE id = ?`, otherPlayer.id);
      this.sql.exec(`UPDATE room_players SET side = 'red' WHERE id = ?`, redPlayer.id);
      this.sql.exec(
        `UPDATE rooms SET status = 'active', opening_roll_json = ?, updated_at = ? WHERE id = ?`,
        openingRollJson, updatedAt, roomId,
      );
      return this.getRoomByIdSync(roomId);
    });
  }

  async getActionById(roomId: string, actionId: string) {
    return mapAction(
      this.first<ActionRow>(`SELECT * FROM room_actions WHERE room_id = ? AND action_id = ?`, roomId, actionId),
    );
  }

  async listActionsAfter(roomId: string, version: number) {
    return this.all<ActionRow>(
      `SELECT * FROM room_actions WHERE room_id = ? AND version > ? ORDER BY version ASC`,
      roomId, version,
    ).map((row) => mapAction(row)!);
  }

  async commitMove({
    roomId,
    expectedVersion,
    expectedTurn,
    room,
    action,
  }: {
    roomId: string;
    expectedVersion: number;
    expectedTurn: string;
    room: RoomRecord;
    action: ActionRecord;
  }) {
    try {
      return this.storage.transactionSync(() => {
        const current = this.getRoomByIdSync(roomId);
        if (
          !current ||
          current.version !== expectedVersion ||
          current.currentTurn !== expectedTurn ||
          current.status !== "active"
        ) {
          return null;
        }
        const existingVersion = this.first<{ event_id: string }>(
          `SELECT event_id FROM room_actions WHERE room_id = ? AND version = ?`,
          roomId, action.version,
        );
        if (existingVersion) return null;

        this.sql.exec(
          `UPDATE rooms SET status = ?, current_turn = ?, version = ?, state_json = ?, rematch_red = ?, rematch_black = ?, updated_at = ? WHERE id = ?`,
          room.status, room.currentTurn, room.version, room.stateJson,
          room.rematchRed ? 1 : 0, room.rematchBlack ? 1 : 0, room.updatedAt, roomId,
        );
        this.sql.exec(
          `INSERT INTO room_actions (event_id, room_id, game_id, version, action_id, side, event_type, action_json, state_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          action.eventId, roomId, action.gameId, action.version, action.actionId, action.side, action.eventType,
          JSON.stringify(action.action), JSON.stringify(action.state), action.createdAt,
        );
        return this.getRoomByIdSync(roomId);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) return null;
      throw error;
    }
  }

  async requestRematch(roomId: string, side: string) {
    return this.storage.transactionSync(() => {
      const room = this.getRoomByIdSync(roomId);
      if (!room || room.status !== "finished") return null;
      const rematchRed = room.rematchRed || side === "red" ? 1 : 0;
      const rematchBlack = room.rematchBlack || side === "black" ? 1 : 0;
      const updatedAt = new Date().toISOString();
      this.sql.exec(
        `UPDATE rooms SET rematch_red = ?, rematch_black = ?, updated_at = ? WHERE id = ?`,
        rematchRed, rematchBlack, updatedAt, roomId,
      );
      return this.getRoomByIdSync(roomId);
    });
  }

  async resetAfterRematch({
    roomId,
    room,
    action,
  }: {
    roomId: string;
    room: RoomRecord;
    action: ActionRecord;
  }) {
    try {
      return this.storage.transactionSync(() => {
        const current = this.getRoomByIdSync(roomId);
        if (!current || current.status !== "finished" || !current.rematchRed || !current.rematchBlack) {
          return null;
        }
        const players = this.listPlayersSync(roomId);
        if (players.length !== 2) return null;
        const red = players.find((p) => p.side === "red");
        const black = players.find((p) => p.side === "black");
        if (!red || !black) return null;

        this.sql.exec(`UPDATE room_players SET side = 'tmp_swap' WHERE id = ?`, red.id);
        this.sql.exec(`UPDATE room_players SET side = 'red' WHERE id = ?`, black.id);
        this.sql.exec(`UPDATE room_players SET side = 'black' WHERE id = ?`, red.id);
        this.sql.exec(
          `UPDATE rooms SET status = ?, game_id = ?, current_turn = ?, version = ?, state_json = ?, rematch_red = 0, rematch_black = 0, opening_roll_json = ?, updated_at = ? WHERE id = ?`,
          room.status, room.gameId, room.currentTurn, room.version, room.stateJson,
          room.openingRollJson ?? null, room.updatedAt, roomId,
        );
        this.sql.exec(
          `INSERT INTO room_actions (event_id, room_id, game_id, version, action_id, side, event_type, action_json, state_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          action.eventId, roomId, action.gameId, action.version, action.actionId, action.side, action.eventType,
          JSON.stringify(action.action), JSON.stringify(action.state), action.createdAt,
        );
        return this.getRoomByIdSync(roomId);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) return null;
      throw error;
    }
  }
}
