/**
 * Compatibility adapters for the existing cannonGameEngine and
 * commanderGameEngine seams. The old modules remain untouched; callers can
 * migrate positions/actions one boundary at a time.
 */

import {
  applyAction,
  createPosition,
  getLegalActions,
} from "./xiangqiEngine.js";

const LEGACY_TO_FULL_TYPE = Object.freeze({
  commander: "general",
  pawn: "soldier",
});

const FULL_TO_LEGACY_TYPE = Object.freeze({
  general: "commander",
  soldier: "pawn",
});

function mapToFullType(type) {
  return LEGACY_TO_FULL_TYPE[type] ?? type;
}

function mapToLegacyType(type) {
  return FULL_TO_LEGACY_TYPE[type] ?? type;
}

function assertDomain(domain) {
  if (domain !== "cannon" && domain !== "commander" && domain !== "generic") {
    throw new TypeError(`Unknown legacy adapter domain: ${domain}`);
  }
}

function samePoint(first, second) {
  return Boolean(first)
    && Boolean(second)
    && first.x === second.x
    && first.y === second.y;
}

function screenPieceIds(position, action) {
  if (action.type !== "capture") return [];
  if (action.from.x !== action.to.x && action.from.y !== action.to.y) return [];
  const dx = Math.sign(action.to.x - action.from.x);
  const dy = Math.sign(action.to.y - action.from.y);
  const byIndex = new Map(position.pieces.map((piece) => [piece.position.y * 9 + piece.position.x, piece]));
  const screens = [];
  let point = { x: action.from.x + dx, y: action.from.y + dy };
  while (!samePoint(point, action.to)) {
    const occupant = byIndex.get(point.y * 9 + point.x);
    if (occupant) screens.push(occupant.id);
    point = { x: point.x + dx, y: point.y + dy };
  }
  return screens;
}

/** Converts a prototype Position to a full engine Position. Partial prototypes are supported. */
export function legacyPositionToFull(
  legacyPosition,
  { allowIncomplete = true, allowGeneralCapture = legacyPosition?.allowGeneralCapture === true } = {},
) {
  if (!legacyPosition || typeof legacyPosition !== "object") throw new TypeError("Legacy Position must be an object");
  return createPosition({
    ...legacyPosition,
    pieces: legacyPosition.pieces?.map((piece) => ({
      ...piece,
      type: mapToFullType(piece.type),
      position: { ...piece.position },
    })),
  }, { allowIncomplete, allowGeneralCapture });
}

/** Projects a full Position back to the original three-field prototype shape. */
export function toLegacyPosition(position) {
  return {
    board: { width: position.board.width, height: position.board.height },
    sideToMove: position.sideToMove,
    pieces: position.pieces.map((piece) => ({
      id: piece.id,
      side: piece.side,
      type: mapToLegacyType(piece.type),
      position: { ...piece.position },
    })),
  };
}

function actionMatches(candidate, received) {
  return candidate.actorId === received?.actorId
    && candidate.type === received?.type
    && samePoint(candidate.from, received?.from)
    && samePoint(candidate.to, received?.to)
    && (candidate.type !== "capture" || candidate.targetId === received.targetId);
}

/** Converts a prototype action into the current-position-bound full Action. */
export function legacyActionToFull(legacyAction, position) {
  const fullPosition = legacyPositionToFull(position);
  const candidate = getLegalActions(fullPosition, legacyAction?.actorId)
    .find((action) => actionMatches(action, legacyAction));
  if (!candidate) throw new Error("Legacy Action is not legal for the current Position");
  if (legacyAction.type === "capture" && Array.isArray(legacyAction.screenPieceIds)) {
    const expectedScreens = screenPieceIds(fullPosition, candidate);
    if (expectedScreens.length !== legacyAction.screenPieceIds.length
      || expectedScreens.some((id, index) => id !== legacyAction.screenPieceIds[index])) {
      throw new Error("Legacy cannon screen does not match the current Position");
    }
  }
  return candidate;
}

/** Projects a full Action to a cannon/commander prototype Action. */
export function fullActionToLegacy(action, position, domain = "generic") {
  assertDomain(domain);
  const result = {
    actorId: action.actorId,
    from: { ...action.from },
    to: { ...action.to },
    type: action.type,
  };
  if (action.type === "capture") {
    result.targetId = action.targetId;
    if (domain === "cannon") result.screenPieceIds = screenPieceIds(legacyPositionToFull(position), action);
  }
  return result;
}

/** Returns old-shape legal actions while the UI is still using its prototype schema. */
export function getLegacyLegalActions(legacyPosition, selectedPieceId, domain = "generic") {
  assertDomain(domain);
  const fullPosition = legacyPositionToFull(legacyPosition, { allowGeneralCapture: domain === "commander" });
  return getLegalActions(fullPosition, selectedPieceId)
    .map((action) => fullActionToLegacy(action, fullPosition, domain));
}

function legacyAnimationCommand(command, position, domain) {
  const result = {
    type: domain === "cannon" && command.type === "capture" ? "rocket-capture" : command.type,
    actorId: command.actorId,
    from: { ...command.from },
    to: { ...command.to },
    direction: { ...command.direction },
    capture: null,
  };
  if (command.capture) {
    if (domain === "cannon") {
      result.capture = {
        targetId: command.capture.targetId,
        screenPieceIds: screenPieceIds(legacyPositionToFull(position), {
          type: "capture",
          actorId: command.actorId,
          from: command.from,
          to: command.to,
          targetId: command.capture.targetId,
        }),
      };
    } else {
      result.capture = {
        targetId: command.capture.targetId,
        targetType: mapToLegacyType(command.capture.targetType),
      };
    }
  }
  return result;
}

/** Applies a prototype Action through the full engine and projects the result back. */
export function applyLegacyAction(legacyPosition, legacyAction, domain = "generic") {
  assertDomain(domain);
  const fullPosition = legacyPositionToFull(legacyPosition, { allowGeneralCapture: domain === "commander" });
  const fullAction = legacyActionToFull(legacyAction, fullPosition);
  const result = applyAction(fullPosition, fullAction);
  return {
    position: toLegacyPosition(result.position),
    animationCommand: legacyAnimationCommand(result.animationCommand, fullPosition, domain),
  };
}
