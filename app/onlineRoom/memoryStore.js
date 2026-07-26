function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function cloneRoom(room) {
  return room ? { ...room } : null;
}

function clonePlayer(player) {
  return player ? { ...player } : null;
}

function cloneAction(action) {
  return action ? { ...action, action: clone(action.action), state: clone(action.state) } : null;
}

/** A deterministic store seam for tests, local route harnesses, and examples. */
export class MemoryRoomStore {
  constructor() {
    this.rooms = new Map();
    this.players = new Map();
    this.actions = new Map();
  }

  async createRoom(room, player) {
    this.rooms.set(room.id, { ...room });
    this.players.set(player.id, { ...player });
    return cloneRoom(room);
  }

  async getRoomByCode(code) {
    for (const room of this.rooms.values()) {
      if (room.code === code) return cloneRoom(room);
    }
    return null;
  }

  async getRoomById(id) {
    return cloneRoom(this.rooms.get(id));
  }

  async listPlayers(roomId) {
    return [...this.players.values()].filter((player) => player.roomId === roomId).map(clonePlayer);
  }

  async getPlayerByTokenHash(roomId, tokenHash) {
    for (const player of this.players.values()) {
      if (player.roomId === roomId && player.tokenHash === tokenHash) return clonePlayer(player);
    }
    return null;
  }

  async getPlayerBySide(roomId, side) {
    for (const player of this.players.values()) {
      if (player.roomId === roomId && player.side === side) return clonePlayer(player);
    }
    return null;
  }

  async addPlayer(roomId, player, openingRollJson) {
    const room = this.rooms.get(roomId);
    const hasBlack = [...this.players.values()].some(
      (candidate) => candidate.roomId === roomId && candidate.side === "black",
    );
    if (!room || room.status !== "waiting" || hasBlack) return null;
    this.players.set(player.id, { ...player, roomId });
    room.status = "rolling";
    room.openingRollJson = openingRollJson;
    room.updatedAt = new Date().toISOString();
    return cloneRoom(room);
  }

  async updateOpeningRoll(roomId, expectedOpeningRollJson, openingRollJson) {
    const room = this.rooms.get(roomId);
    if (!room || room.status !== "rolling" || room.openingRollJson !== expectedOpeningRollJson) return null;
    room.openingRollJson = openingRollJson;
    room.updatedAt = new Date().toISOString();
    return cloneRoom(room);
  }

  async finishOpeningRoll({ roomId, expectedOpeningRollJson, openingRollJson, redPlayerId, updatedAt }) {
    const room = this.rooms.get(roomId);
    if (!room || room.status !== "rolling" || room.openingRollJson !== expectedOpeningRollJson) return null;
    const players = [...this.players.values()].filter((player) => player.roomId === roomId);
    const redPlayer = players.find((player) => player.id === redPlayerId);
    const otherPlayer = players.find((player) => player.id !== redPlayerId);
    if (!redPlayer || !otherPlayer) return null;
    redPlayer.side = "red";
    otherPlayer.side = "black";
    room.status = "active";
    room.openingRollJson = openingRollJson;
    room.updatedAt = updatedAt;
    return cloneRoom(room);
  }

  async getActionById(roomId, actionId) {
    for (const action of this.actions.values()) {
      if (action.roomId === roomId && action.actionId === actionId) return cloneAction(action);
    }
    return null;
  }

  async listActionsAfter(roomId, version) {
    return [...this.actions.values()]
      .filter((action) => action.roomId === roomId && action.version > version)
      .sort((first, second) => first.version - second.version)
      .map(cloneAction);
  }

  async commitMove({ roomId, expectedVersion, expectedTurn, room, action }) {
    const current = this.rooms.get(roomId);
    if (
      !current ||
      current.version !== expectedVersion ||
      current.currentTurn !== expectedTurn ||
      current.status !== "active"
    ) {
      return null;
    }
    if (this.actions.has(`${roomId}:${action.version}`)) return null;
    this.rooms.set(roomId, { ...room });
    this.actions.set(`${roomId}:${action.version}`, cloneAction(action));
    return cloneRoom(room);
  }

  async requestRematch(roomId, side) {
    const room = this.rooms.get(roomId);
    if (!room || room.status !== "finished") return null;
    room.rematchRed = room.rematchRed || side === "red";
    room.rematchBlack = room.rematchBlack || side === "black";
    room.updatedAt = new Date().toISOString();
    return cloneRoom(room);
  }

  async resetAfterRematch({ roomId, room, action }) {
    const current = this.rooms.get(roomId);
    if (
      !current ||
      current.status !== "finished" ||
      !current.rematchRed ||
      !current.rematchBlack
    ) {
      return null;
    }
    const players = [...this.players.values()].filter((player) => player.roomId === roomId);
    if (players.length !== 2) return null;
    for (const player of players) player.side = player.side === "red" ? "black" : "red";
    this.rooms.set(roomId, { ...room });
    this.actions.set(`${roomId}:${action.version}`, cloneAction(action));
    return cloneRoom(room);
  }
}
