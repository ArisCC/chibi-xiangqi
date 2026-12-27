/**
 * Pure, serializable Chinese chess (Xiangqi) rules engine.
 *
 * Coordinates use x=0..8 from left to right and y=0..9 from Black's back
 * rank to Red's back rank. Red therefore moves toward decreasing y; Black
 * moves toward increasing y.
 *
 * The public seams are plain JSON data: Position, Piece, Action and
 * AnimationCommand. No function, class instance, DOM object or mutable
 * board is returned from this module.
 */

export const BOARD = Object.freeze({ width: 9, height: 10 });
export const SIDES = Object.freeze(["red", "black"]);
export const PIECE_TYPES = Object.freeze([
  "rook",
  "horse",
  "elephant",
  "advisor",
  "general",
  "cannon",
  "soldier",
]);

/**
 * Supported draw policy:
 * - three occurrences of the same piece placement plus side to move;
 * - 120 consecutive reversible plies (no capture and no soldier move).
 * Checkmate/stalemate takes precedence if a position has no legal actions;
 * otherwise a reached draw policy is terminal before the next action.
 *
 * Perpetual-check and side-specific tournament adjudication are deliberately
 * not guessed here. They require a ruleset/hosting policy outside this pure
 * browser engine and remain `active` unless one of the two deterministic
 * policies above is reached.
 */
export const DRAW_POLICY = Object.freeze({
  repetitionLimit: 3,
  quietPlyLimit: 120,
  perpetualCheck: "unsupported",
});

const RED = "red";
const BLACK = "black";
const TYPE_ORDER = Object.freeze({
  general: 0,
  advisor: 1,
  elephant: 2,
  horse: 3,
  rook: 4,
  cannon: 5,
  soldier: 6,
});

const ORTHOGONAL_DIRECTIONS = Object.freeze([
  Object.freeze({ x: 0, y: -1 }),
  Object.freeze({ x: -1, y: 0 }),
  Object.freeze({ x: 1, y: 0 }),
  Object.freeze({ x: 0, y: 1 }),
]);

const HORSE_OFFSETS = Object.freeze([
  Object.freeze({ x: -2, y: -1 }),
  Object.freeze({ x: -2, y: 1 }),
  Object.freeze({ x: -1, y: -2 }),
  Object.freeze({ x: -1, y: 2 }),
  Object.freeze({ x: 1, y: -2 }),
  Object.freeze({ x: 1, y: 2 }),
  Object.freeze({ x: 2, y: -1 }),
  Object.freeze({ x: 2, y: 1 }),
]);

const DIAGONAL_DIRECTIONS = Object.freeze([
  Object.freeze({ x: -1, y: -1 }),
  Object.freeze({ x: -1, y: 1 }),
  Object.freeze({ x: 1, y: -1 }),
  Object.freeze({ x: 1, y: 1 }),
]);

const INITIAL_BACK_RANK = Object.freeze([
  "rook",
  "horse",
  "elephant",
  "advisor",
  "general",
  "advisor",
  "elephant",
  "horse",
  "rook",
]);

const INITIAL_SOLDIER_FILES = Object.freeze([0, 2, 4, 6, 8]);

function otherSide(side) {
  return side === RED ? BLACK : RED;
}

function isSide(value) {
  return value === RED || value === BLACK;
}

function isPieceType(value) {
  return PIECE_TYPES.includes(value);
}

function isPoint(value) {
  return Boolean(value)
    && Number.isInteger(value.x)
    && Number.isInteger(value.y);
}

function clonePoint(point) {
  return { x: point.x, y: point.y };
}

function clonePiece(piece) {
  return {
    id: piece.id,
    side: piece.side,
    type: piece.type,
    position: clonePoint(piece.position),
  };
}

function isInside(point) {
  return isPoint(point)
    && point.x >= 0
    && point.x < BOARD.width
    && point.y >= 0
    && point.y < BOARD.height;
}

function samePoint(first, second) {
  return isPoint(first)
    && isPoint(second)
    && first.x === second.x
    && first.y === second.y;
}

function palaceContains(side, point) {
  if (!isPoint(point) || point.x < 3 || point.x > 5) return false;
  return side === RED ? point.y >= 7 && point.y <= 9 : point.y >= 0 && point.y <= 2;
}

function crossedRiver(side, point) {
  return side === RED ? point.y <= 4 : point.y >= 5;
}

function boardIndex(point) {
  return point.y * BOARD.width + point.x;
}

function buildOccupancy(pieces) {
  const occupancy = new Map();
  for (const piece of pieces) occupancy.set(boardIndex(piece.position), piece);
  return occupancy;
}

function getPieceAt(occupancy, point) {
  return occupancy.get(boardIndex(point)) ?? null;
}

function comparePieces(first, second) {
  return first.position.y - second.position.y
    || first.position.x - second.position.x
    || (TYPE_ORDER[first.type] - TYPE_ORDER[second.type])
    || first.side.localeCompare(second.side)
    || first.id.localeCompare(second.id);
}

function compareActions(first, second) {
  return (first.type === "capture" ? 0 : 1) - (second.type === "capture" ? 0 : 1)
    || first.from.y - second.from.y
    || first.from.x - second.from.x
    || first.to.y - second.to.y
    || first.to.x - second.to.x
    || first.actorId.localeCompare(second.actorId)
    || (first.targetId ?? "").localeCompare(second.targetId ?? "");
}

function canonicalPieceValue(piece) {
  return `${piece.side[0]}${TYPE_ORDER[piece.type]}${piece.position.x},${piece.position.y}`;
}

function positionKeyFromParts(pieces, sideToMove) {
  return `${sideToMove}|${pieces.slice().sort(comparePieces).map(canonicalPieceValue).join("/")}`;
}

function assertInteger(value, label, minimum = 0) {
  if (!Number.isInteger(value) || value < minimum) {
    throw new TypeError(`${label} must be an integer >= ${minimum}`);
  }
}

function validatePieces(pieces, allowIncomplete, allowGeneralCapture) {
  if (!Array.isArray(pieces)) throw new TypeError("Position.pieces must be an array");
  const ids = new Set();
  const points = new Set();
  const generals = { red: 0, black: 0 };

  for (const piece of pieces) {
    if (!piece || typeof piece.id !== "string" || piece.id.length === 0) {
      throw new TypeError("Every Piece must have a non-empty string id");
    }
    if (ids.has(piece.id)) throw new TypeError(`Duplicate Piece id: ${piece.id}`);
    ids.add(piece.id);
    if (!isSide(piece.side)) throw new TypeError(`Unknown Piece side: ${piece.side}`);
    if (!isPieceType(piece.type)) throw new TypeError(`Unknown Piece type: ${piece.type}`);
    if (!isInside(piece.position)) throw new TypeError(`Piece ${piece.id} is outside the 9x10 board`);
    const pointKey = boardIndex(piece.position);
    if (points.has(pointKey)) throw new TypeError(`Two pieces occupy (${piece.position.x},${piece.position.y})`);
    points.add(pointKey);
    if (piece.type === "general") generals[piece.side] += 1;
  }

  if (generals.red > 1 || generals.black > 1) throw new TypeError("A Position can contain only one General per side");
  if (!allowIncomplete && !allowGeneralCapture && (generals.red !== 1 || generals.black !== 1)) {
    throw new TypeError("A complete Position must contain one General per side");
  }
}

function cloneRepetition(repetition) {
  const result = {};
  for (const [key, count] of Object.entries(repetition ?? {})) {
    assertInteger(count, `repetition[${key}]`, 1);
    result[key] = count;
  }
  return result;
}

function normalizeHistory(history, currentKey, repetition) {
  if (history !== undefined && (!Array.isArray(history) || history.some((key) => typeof key !== "string"))) {
    throw new TypeError("Position.history must be an array of string position keys");
  }
  const normalized = Array.isArray(history) && history.length > 0
    ? history.slice()
    : [currentKey];
  if (normalized.at(-1) !== currentKey) normalized.push(currentKey);
  if (Object.keys(repetition).length === 0) {
    for (const key of normalized) repetition[key] = (repetition[key] ?? 0) + 1;
  } else if (!Number.isInteger(repetition[currentKey])) {
    repetition[currentKey] = 1;
  }
  return normalized;
}

function validateBasePosition(input) {
  if (!input || typeof input !== "object") throw new TypeError("Position must be an object");
  if (!input.board || input.board.width !== BOARD.width || input.board.height !== BOARD.height) {
    throw new TypeError("Xiangqi requires a 9x10 board");
  }
  if (!isSide(input.sideToMove)) throw new TypeError(`Unknown sideToMove: ${input.sideToMove}`);
}

function makePosition(input, { allowIncomplete = false, allowGeneralCapture = false } = {}) {
  validateBasePosition(input);
  validatePieces(input.pieces, allowIncomplete, allowGeneralCapture);
  assertInteger(input.ply ?? 0, "Position.ply");
  assertInteger(input.halfmoveClock ?? 0, "Position.halfmoveClock");

  const pieces = input.pieces.map(clonePiece);
  const positionKey = positionKeyFromParts(pieces, input.sideToMove);
  const repetition = cloneRepetition(input.repetition);
  const history = normalizeHistory(input.history, positionKey, repetition);
  const result = {
    board: { width: BOARD.width, height: BOARD.height },
    sideToMove: input.sideToMove,
    pieces,
    ply: input.ply ?? 0,
    halfmoveClock: input.halfmoveClock ?? 0,
    history,
    repetition,
  };
  if (allowIncomplete) result.allowIncomplete = true;
  if (allowGeneralCapture) result.allowGeneralCapture = true;
  return result;
}

/**
 * Creates a validated Position from serialized plain data. Custom positions
 * must contain one General per side unless `options.allowIncomplete` is true;
 * those escape hatches exist only for migrating the old partial prototypes.
 * `allowGeneralCapture` is intentionally compatibility-only; normal Xiangqi
 * positions never capture a General because checkmate ends the game.
 */
/** @param {import("./xiangqiTypes.js").PositionInput} input
 * @param {{allowIncomplete?: boolean, allowGeneralCapture?: boolean}} [options]
 * @returns {import("./xiangqiTypes.js").Position} */
export function createPosition(input, options = {}) {
  return makePosition(input, options);
}

function normalizePosition(input) {
  return makePosition(input, {
    allowIncomplete: input?.allowIncomplete === true,
    allowGeneralCapture: input?.allowGeneralCapture === true,
  });
}

/** Creates the standard 32-piece Xiangqi starting position. */
/** @param {{sideToMove?: import("./xiangqiTypes.js").Side}} [options]
 * @returns {import("./xiangqiTypes.js").Position} */
export function newGame({ sideToMove = RED } = {}) {
  if (!isSide(sideToMove)) throw new TypeError(`Unknown sideToMove: ${sideToMove}`);
  const pieces = [];
  for (const side of [BLACK, RED]) {
    const backRankY = side === BLACK ? 0 : 9;
    const soldierY = side === BLACK ? 3 : 6;
    const cannonY = side === BLACK ? 2 : 7;
    const label = side === BLACK ? "black" : "red";
    INITIAL_BACK_RANK.forEach((type, x) => {
      pieces.push({ id: `${label}-${type}-${x}`, side, type, position: { x, y: backRankY } });
    });
    pieces.push(
      { id: `${label}-cannon-0`, side, type: "cannon", position: { x: 1, y: cannonY } },
      { id: `${label}-cannon-1`, side, type: "cannon", position: { x: 7, y: cannonY } },
    );
    INITIAL_SOLDIER_FILES.forEach((x, index) => {
      pieces.push({ id: `${label}-soldier-${index}`, side, type: "soldier", position: { x, y: soldierY } });
    });
  }
  return makePosition({ board: BOARD, sideToMove, pieces });
}

/** Resets an existing game to a fresh standard position. */
/** @param {{sideToMove?: import("./xiangqiTypes.js").Side}} [options]
 * @returns {import("./xiangqiTypes.js").Position} */
export function resetGame({ sideToMove = RED } = {}) {
  return newGame({ sideToMove });
}

export function getPositionKey(position) {
  const normalized = normalizePosition(position);
  return positionKeyFromParts(normalized.pieces, normalized.sideToMove);
}

export function serializePosition(position) {
  return JSON.stringify(normalizePosition(position));
}

/** @param {string} serialized
 * @returns {import("./xiangqiTypes.js").Position} */
export function deserializePosition(serialized) {
  if (typeof serialized !== "string") throw new TypeError("Serialized Position must be a string");
  let parsed;
  try {
    parsed = JSON.parse(serialized);
  } catch (error) {
    throw new TypeError(`Invalid serialized Position: ${error.message}`);
  }
  return normalizePosition(parsed);
}

export function serializeAction(action) {
  if (!action || typeof action !== "object") throw new TypeError("Action must be an object");
  return JSON.stringify(action);
}

export function deserializeAction(serialized) {
  if (typeof serialized !== "string") throw new TypeError("Serialized Action must be a string");
  let parsed;
  try {
    parsed = JSON.parse(serialized);
  } catch (error) {
    throw new TypeError(`Invalid serialized Action: ${error.message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new TypeError("Serialized Action must contain an object");
  }
  return parsed;
}

function isClearOrthogonal(occupancy, from, to) {
  if (from.x !== to.x && from.y !== to.y) return false;
  const dx = Math.sign(to.x - from.x);
  const dy = Math.sign(to.y - from.y);
  let point = { x: from.x + dx, y: from.y + dy };
  while (!samePoint(point, to)) {
    if (getPieceAt(occupancy, point)) return false;
    point = { x: point.x + dx, y: point.y + dy };
  }
  return true;
}

function countBetweenOrthogonal(occupancy, from, to) {
  if (from.x !== to.x && from.y !== to.y) return -1;
  const dx = Math.sign(to.x - from.x);
  const dy = Math.sign(to.y - from.y);
  let count = 0;
  let point = { x: from.x + dx, y: from.y + dy };
  while (!samePoint(point, to)) {
    if (getPieceAt(occupancy, point)) count += 1;
    point = { x: point.x + dx, y: point.y + dy };
  }
  return count;
}

function horseLeg(piece, target) {
  const dx = target.x - piece.position.x;
  const dy = target.y - piece.position.y;
  if (Math.abs(dx) === 2 && Math.abs(dy) === 1) return { x: piece.position.x + Math.sign(dx), y: piece.position.y };
  if (Math.abs(dx) === 1 && Math.abs(dy) === 2) return { x: piece.position.x, y: piece.position.y + Math.sign(dy) };
  return null;
}

function isPiecePseudoAttack(piece, target, occupancy) {
  if (!isInside(target) || samePoint(piece.position, target)) return false;
  const dx = target.x - piece.position.x;
  const dy = target.y - piece.position.y;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  switch (piece.type) {
    case "rook":
      return isClearOrthogonal(occupancy, piece.position, target);
    case "horse": {
      const leg = horseLeg(piece, target);
      return leg !== null && !getPieceAt(occupancy, leg);
    }
    case "elephant":
      return absX === 2
        && absY === 2
        && !getPieceAt(occupancy, { x: piece.position.x + dx / 2, y: piece.position.y + dy / 2 })
        && (piece.side === RED ? target.y >= 5 : target.y <= 4);
    case "advisor":
      return absX === 1 && absY === 1 && palaceContains(piece.side, target);
    case "general":
      return absX + absY === 1 && palaceContains(piece.side, target);
    case "cannon":
      return countBetweenOrthogonal(occupancy, piece.position, target) === 1;
    case "soldier":
      return (dx === 0 && dy === (piece.side === RED ? -1 : 1))
        || (crossedRiver(piece.side, piece.position) && dy === 0 && absX === 1);
    default:
      return false;
  }
}

function hasFlyingGeneralAttack(position, targetGeneral, occupancy) {
  const enemyGeneral = position.pieces.find(
    (piece) => piece.type === "general" && piece.side !== targetGeneral.side,
  );
  return Boolean(enemyGeneral)
    && enemyGeneral.position.x === targetGeneral.position.x
    && countBetweenOrthogonal(occupancy, enemyGeneral.position, targetGeneral.position) === 0;
}

/** Returns whether the requested side's General is attacked in this Position. */
export function isInCheck(position, side) {
  const normalized = normalizePosition(position);
  if (!isSide(side)) throw new TypeError(`Unknown side: ${side}`);
  const general = normalized.pieces.find((piece) => piece.side === side && piece.type === "general");
  if (!general) return false;
  const occupancy = buildOccupancy(normalized.pieces);
  if (hasFlyingGeneralAttack(normalized, general, occupancy)) return true;
  return normalized.pieces.some(
    (piece) => piece.side !== side
      && piece.type !== "general"
      && isPiecePseudoAttack(piece, general.position, occupancy),
  ) || normalized.pieces.some(
    (piece) => piece.side !== side
      && piece.type === "general"
      && isPiecePseudoAttack(piece, general.position, occupancy),
  );
}

function makeAction(piece, target, occupant, positionKey, ply) {
  const action = {
    actorId: piece.id,
    from: clonePoint(piece.position),
    to: clonePoint(target),
    type: occupant ? "capture" : "move",
    positionKey,
    ply,
  };
  if (occupant) action.targetId = occupant.id;
  return action;
}

function canLandOn(piece, target, occupancy, allowGeneralCapture) {
  if (!isInside(target)) return false;
  const occupant = getPieceAt(occupancy, target);
  return !occupant
    || (occupant.side !== piece.side && (allowGeneralCapture || occupant.type !== "general"));
}

function pseudoActionsForPiece(position, piece, occupancy, positionKey) {
  const actions = [];
  const add = (target) => {
    if (!canLandOn(piece, target, occupancy, position.allowGeneralCapture === true)) return;
    actions.push(makeAction(piece, target, getPieceAt(occupancy, target), positionKey, position.ply));
  };

  if (piece.type === "rook" || piece.type === "cannon") {
    for (const direction of ORTHOGONAL_DIRECTIONS) {
      let point = { x: piece.position.x + direction.x, y: piece.position.y + direction.y };
      let screenCount = 0;
      while (isInside(point)) {
        const occupant = getPieceAt(occupancy, point);
        if (!occupant) {
          if (piece.type === "rook" || screenCount === 0) add(point);
        } else if (piece.type === "rook") {
          if (occupant.side !== piece.side
            && (position.allowGeneralCapture === true || occupant.type !== "general")) add(point);
          break;
        } else if (screenCount === 0) {
          screenCount = 1;
        } else {
          if (occupant.side !== piece.side
            && (position.allowGeneralCapture === true || occupant.type !== "general")) add(point);
          break;
        }
        point = { x: point.x + direction.x, y: point.y + direction.y };
      }
    }
    return actions;
  }

  if (piece.type === "horse") {
    for (const offset of HORSE_OFFSETS) {
      const target = { x: piece.position.x + offset.x, y: piece.position.y + offset.y };
      const leg = horseLeg(piece, target);
      if (leg && !getPieceAt(occupancy, leg)) add(target);
    }
    return actions;
  }

  if (piece.type === "elephant") {
    for (const direction of DIAGONAL_DIRECTIONS) {
      const target = { x: piece.position.x + direction.x * 2, y: piece.position.y + direction.y * 2 };
      const eye = { x: piece.position.x + direction.x, y: piece.position.y + direction.y };
      if (isInside(target)
        && (piece.side === RED ? target.y >= 5 : target.y <= 4)
        && !getPieceAt(occupancy, eye)) add(target);
    }
    return actions;
  }

  if (piece.type === "advisor") {
    for (const direction of DIAGONAL_DIRECTIONS) {
      const target = { x: piece.position.x + direction.x, y: piece.position.y + direction.y };
      if (palaceContains(piece.side, target)) add(target);
    }
    return actions;
  }

  if (piece.type === "general") {
    for (const direction of ORTHOGONAL_DIRECTIONS) {
      const target = { x: piece.position.x + direction.x, y: piece.position.y + direction.y };
      if (palaceContains(piece.side, target)) add(target);
    }
    return actions;
  }

  if (piece.type === "soldier") {
    const forward = { x: piece.position.x, y: piece.position.y + (piece.side === RED ? -1 : 1) };
    add(forward);
    if (crossedRiver(piece.side, piece.position)) {
      add({ x: piece.position.x - 1, y: piece.position.y });
      add({ x: piece.position.x + 1, y: piece.position.y });
    }
  }
  return actions;
}

function positionAfterPieces(position, pieces, sideToMove = position.sideToMove) {
  return {
    board: { width: BOARD.width, height: BOARD.height },
    sideToMove,
    pieces,
    ply: position.ply,
    halfmoveClock: position.halfmoveClock,
    history: position.history,
    repetition: position.repetition,
    ...(position.allowIncomplete ? { allowIncomplete: true } : {}),
    ...(position.allowGeneralCapture ? { allowGeneralCapture: true } : {}),
  };
}

function movePieces(position, action) {
  return position.pieces
    .filter((piece) => piece.id !== action.targetId)
    .map((piece) => piece.id === action.actorId
      ? { ...clonePiece(piece), position: clonePoint(action.to) }
      : clonePiece(piece));
}

function generateLegalActions(normalized, selectedPieceId, { respectDraw = true } = {}) {
  if (respectDraw && isDrawState(normalized)) return [];
  const occupancy = buildOccupancy(normalized.pieces);
  const key = positionKeyFromParts(normalized.pieces, normalized.sideToMove);
  const candidates = normalized.pieces
    .filter((piece) => piece.side === normalized.sideToMove)
    .filter((piece) => selectedPieceId === undefined || piece.id === selectedPieceId)
    .sort(comparePieces)
    .flatMap((piece) => pseudoActionsForPiece(normalized, piece, occupancy, key));
  return candidates
    .filter((action) => {
      const pieces = movePieces(normalized, action);
      const candidate = positionAfterPieces(normalized, pieces, otherSide(normalized.sideToMove));
      return !isInCheck(candidate, normalized.sideToMove);
    })
    .sort(compareActions);
}

function isDrawState(normalized) {
  const key = positionKeyFromParts(normalized.pieces, normalized.sideToMove);
  return (normalized.repetition[key] ?? 0) >= DRAW_POLICY.repetitionLimit
    || normalized.halfmoveClock >= DRAW_POLICY.quietPlyLimit;
}

/**
 * Returns legal actions for the current side. Passing a Piece id preserves
 * the old cannon/commander selection seam; omitting it returns the whole move
 * list for AI, replay and network callers.
 */
/** @param {import("./xiangqiTypes.js").Position} position
 * @param {string | null} [selectedPieceId]
 * @returns {import("./xiangqiTypes.js").Action[]} */
export function getLegalActions(position, selectedPieceId) {
  return generateLegalActions(normalizePosition(position), selectedPieceId);
}

export function isLegalAction(position, action) {
  const normalized = normalizePosition(position);
  return generateLegalActions(normalized, action?.actorId).some((candidate) => sameAction(candidate, action));
}

function sameAction(expected, received) {
  if (!received || typeof received !== "object") return false;
  const expectedKeys = expected.type === "capture"
    ? ["actorId", "from", "to", "type", "positionKey", "ply", "targetId"]
    : ["actorId", "from", "to", "type", "positionKey", "ply"];
  if (Object.keys(received).sort().join("|") !== expectedKeys.slice().sort().join("|")) return false;
  return expected.actorId === received.actorId
    && expected.type === received.type
    && expected.positionKey === received.positionKey
    && expected.ply === received.ply
    && samePoint(expected.from, received.from)
    && samePoint(expected.to, received.to)
    && (expected.type !== "capture" || expected.targetId === received.targetId);
}

function directionBetween(from, to) {
  const dx = Math.sign(to.x - from.x);
  const dy = Math.sign(to.y - from.y);
  const horizontal = dx !== 0;
  return {
    axis: horizontal ? "row" : "column",
    dx,
    dy,
    facing: horizontal ? (dx < 0 ? "left" : "right") : (dy < 0 ? "up" : "down"),
    mirrorX: horizontal && dx < 0,
    angle: Math.atan2(dy, dx),
  };
}

function nextPosition(normalized, legalAction) {
  const target = normalized.pieces.find((piece) => piece.id === legalAction.targetId) ?? null;
  const pieces = movePieces(normalized, legalAction);
  const nextSide = otherSide(normalized.sideToMove);
  const nextKey = positionKeyFromParts(pieces, nextSide);
  const repetition = { ...normalized.repetition, [nextKey]: (normalized.repetition[nextKey] ?? 0) + 1 };
  return makePosition({
    board: BOARD,
    sideToMove: nextSide,
    pieces,
    ply: normalized.ply + 1,
    halfmoveClock: target || normalized.pieces.find((piece) => piece.id === legalAction.actorId)?.type === "soldier"
      ? 0
      : normalized.halfmoveClock + 1,
    history: [...normalized.history, nextKey],
    repetition,
    ...(normalized.allowIncomplete ? { allowIncomplete: true } : {}),
    ...(normalized.allowGeneralCapture ? { allowGeneralCapture: true } : {}),
  }, {
    allowIncomplete: normalized.allowIncomplete === true,
    allowGeneralCapture: normalized.allowGeneralCapture === true,
  });
}

/** Applies an exact current legal Action and returns the next Position plus renderer data. */
/** @param {import("./xiangqiTypes.js").Position} position
 * @param {import("./xiangqiTypes.js").Action} action
 * @returns {import("./xiangqiTypes.js").AppliedAction} */
export function applyAction(position, action) {
  const normalized = normalizePosition(position);
  const legalAction = generateLegalActions(normalized, action?.actorId)
    .find((candidate) => sameAction(candidate, action));
  if (!legalAction) throw new Error("Action is not legal for the current Position");

  const target = normalized.pieces.find((piece) => piece.id === legalAction.targetId) ?? null;
  return {
    position: nextPosition(normalized, legalAction),
    animationCommand: {
      type: legalAction.type,
      actorId: legalAction.actorId,
      from: clonePoint(legalAction.from),
      to: clonePoint(legalAction.to),
      direction: directionBetween(legalAction.from, legalAction.to),
      capture: target ? { targetId: target.id, targetType: target.type } : null,
    },
  };
}

/** Returns a stable terminal/check status for UI, replay and AI callers. */
/** @param {import("./xiangqiTypes.js").Position} position
 * @returns {import("./xiangqiTypes.js").GameStatus} */
export function getGameStatus(position) {
  const normalized = normalizePosition(position);
  const inCheck = isInCheck(normalized, normalized.sideToMove);
  const legalActions = generateLegalActions(normalized, undefined, { respectDraw: false });
  if (legalActions.length === 0) {
    return {
      kind: inCheck ? "checkmate" : "stalemate",
      sideToMove: normalized.sideToMove,
      inCheck,
      winner: otherSide(normalized.sideToMove),
      isTerminal: true,
      legalActionCount: 0,
    };
  }
  const key = positionKeyFromParts(normalized.pieces, normalized.sideToMove);
  const repetitionCount = normalized.repetition[key] ?? 0;
  if (repetitionCount >= DRAW_POLICY.repetitionLimit) {
    return {
      kind: "draw-repetition",
      sideToMove: normalized.sideToMove,
      inCheck,
      winner: null,
      isTerminal: true,
      legalActionCount: legalActions.length,
    };
  }
  if (normalized.halfmoveClock >= DRAW_POLICY.quietPlyLimit) {
    return {
      kind: "draw-quiet",
      sideToMove: normalized.sideToMove,
      inCheck,
      winner: null,
      isTerminal: true,
      legalActionCount: legalActions.length,
    };
  }
  return {
    kind: inCheck ? "check" : "active",
    sideToMove: normalized.sideToMove,
    inCheck,
    winner: null,
    isTerminal: false,
    legalActionCount: legalActions.length,
  };
}

export function isGameOver(position) {
  return getGameStatus(position).isTerminal;
}

export function isCheckmate(position) {
  return getGameStatus(position).kind === "checkmate";
}

export function isStalemate(position) {
  return getGameStatus(position).kind === "stalemate";
}

export function isDraw(position) {
  const kind = getGameStatus(position).kind;
  return kind === "draw-repetition" || kind === "draw-quiet";
}

export const XIANGQI_RULES = Object.freeze({
  board: BOARD,
  palace: Object.freeze({ x: Object.freeze([3, 5]), redY: Object.freeze([7, 9]), blackY: Object.freeze([0, 2]) }),
  river: 4.5,
  draw: DRAW_POLICY,
});
