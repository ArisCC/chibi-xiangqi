/**
 * The authoritative game boundary used by the online room service.
 *
 * The room layer deliberately does not implement Xiangqi rules. The full game
 * engine must provide this interface when the integrator wires the routes.
 * Every method may return a value or a Promise of that value.
 *
 * @typedef {"red" | "black"} RoomSide
 * @typedef {"active" | "finished"} GameStatus
 *
 * @typedef {Object} RoomEngine
 * @property {(input: {gameId: string}) => Promise<{state: unknown, turn: RoomSide}>|{state: unknown, turn: RoomSide}} createInitialState
 * @property {(input: {state: unknown, action: unknown, side: RoomSide, version: number}) => Promise<{ok: true}|{ok: false, code?: string, message?: string}>|{ok: true}|{ok: false, code?: string, message?: string}} validateAction
 * @property {(input: {state: unknown, action: unknown, side: RoomSide, version: number}) => Promise<{state: unknown, nextTurn: RoomSide, status?: GameStatus}>|{state: unknown, nextTurn: RoomSide, status?: GameStatus}} applyAction
 */

export const ROOM_SIDES = Object.freeze(["red", "black"]);
export const ROOM_STATUSES = Object.freeze(["waiting", "active", "finished"]);

/**
 * A safe server default. It makes lifecycle and persistence endpoints usable
 * before the full board engine is wired, while failing closed for moves.
 */
export function createUnwiredRoomEngine() {
  return {
    createInitialState() {
      return {
        state: {
          kind: "xiangqi-online-room",
          status: "engine-not-configured",
        },
        turn: "red",
      };
    },
    validateAction() {
      return {
        ok: false,
        code: "ENGINE_NOT_CONFIGURED",
        message: "The authoritative Xiangqi engine has not been wired to this room API.",
      };
    },
    applyAction() {
      throw new Error("The authoritative Xiangqi engine has not been wired to this room API.");
    },
  };
}

/**
 * Production room adapter. The room service owns authentication, versions and
 * persistence; this adapter owns every Xiangqi legality decision by delegating
 * to the same pure engine used by the browser.
 */
export function createXiangqiRoomEngine() {
  return {
    createInitialState() {
      return import("../domain/xiangqiEngine.js").then(({ newGame, serializePosition }) => ({
        state: serializePosition(newGame()),
        turn: "red",
      }));
    },
    async validateAction({ state, action, side, version }) {
      const { deserializePosition, isLegalAction } = await import("../domain/xiangqiEngine.js");
      let position;
      try {
        position = typeof state === "string" ? deserializePosition(state) : state;
      } catch {
        return { ok: false, code: "INVALID_STATE", message: "The room position is invalid." };
      }
      if (position.ply !== version || position.sideToMove !== side) {
        return { ok: false, code: "STALE_POSITION", message: "The move belongs to an older position." };
      }
      const actor = position.pieces.find((piece) => piece.id === action?.actorId);
      if (!actor || actor.side !== side) {
        return { ok: false, code: "WRONG_SIDE", message: "That piece belongs to the other side." };
      }
      return isLegalAction(position, action)
        ? { ok: true }
        : { ok: false, code: "INVALID_MOVE", message: "That move is not legal in the current position." };
    },
    async applyAction({ state, action, side, version }) {
      const { deserializePosition, applyAction, getGameStatus, serializePosition } = await import("../domain/xiangqiEngine.js");
      const position = typeof state === "string" ? deserializePosition(state) : state;
      if (position.ply !== version || position.sideToMove !== side) throw new Error("The move is stale or out of turn.");
      const applied = applyAction(position, action);
      const status = getGameStatus(applied.position);
      return {
        state: serializePosition(applied.position),
        nextTurn: applied.position.sideToMove,
        status: status.isTerminal ? "finished" : "active",
      };
    },
  };
}

export function isRoomSide(value) {
  return value === "red" || value === "black";
}

export function oppositeRoomSide(side) {
  return side === "red" ? "black" : "red";
}
