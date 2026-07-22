/**
 * Deterministic public boundary for the playable cannon slice.
 * Position, Action and AnimationCommand are plain serializable data.
 */

const RAY_DIRECTIONS = Object.freeze([
  Object.freeze({ x: 0, y: -1 }),
  Object.freeze({ x: -1, y: 0 }),
  Object.freeze({ x: 1, y: 0 }),
  Object.freeze({ x: 0, y: 1 }),
]);

function isPoint(value) {
  return Boolean(value)
    && Number.isInteger(value.x)
    && Number.isInteger(value.y);
}

function isInside(position, point) {
  return isPoint(point)
    && point.x >= 0
    && point.x < position.board.width
    && point.y >= 0
    && point.y < position.board.height;
}

function samePoint(first, second) {
  return isPoint(first) && isPoint(second) && first.x === second.x && first.y === second.y;
}

function getPieceAt(position, point) {
  return position.pieces.find((piece) => samePoint(piece.position, point));
}

function getSelectedCannon(position, selectedPieceId) {
  const piece = position.pieces.find((candidate) => candidate.id === selectedPieceId);
  if (!piece || piece.side !== position.sideToMove || piece.type !== "cannon") return null;
  return piece;
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function sameAction(expected, received) {
  if (!received || expected.actorId !== received.actorId || expected.type !== received.type) return false;
  if (!samePoint(expected.from, received.from) || !samePoint(expected.to, received.to)) return false;
  const expectedKeys = expected.type === "capture"
    ? ["actorId", "from", "to", "type", "targetId", "screenPieceIds"]
    : ["actorId", "from", "to", "type"];
  if (Object.keys(received).sort().join("|") !== expectedKeys.sort().join("|")) return false;
  if (expected.type === "capture") {
    return expected.targetId === received.targetId
      && Array.isArray(received.screenPieceIds)
      && expected.screenPieceIds.length === received.screenPieceIds.length
      && expected.screenPieceIds.every((id, index) => id === received.screenPieceIds[index]);
  }
  return !hasOwn(received, "targetId") && !hasOwn(received, "screenPieceIds");
}

function getDirection(from, to) {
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

/**
 * Returns unobstructed orthogonal MoveAction and one-Screen CaptureAction
 * values for the selected cannon.
 *
 * @param {Readonly<{board:{width:number,height:number},sideToMove:string,pieces:ReadonlyArray<object>}>} position
 * @param {string} selectedPieceId
 * @returns {Array<object>}
 */
export function getLegalActions(position, selectedPieceId) {
  const cannon = getSelectedCannon(position, selectedPieceId);
  if (!cannon) return [];

  const actions = [];
  for (const direction of RAY_DIRECTIONS) {
    let screen = null;
    let point = {
      x: cannon.position.x + direction.x,
      y: cannon.position.y + direction.y,
    };
    while (isInside(position, point)) {
      const piece = getPieceAt(position, point);
      if (!piece) {
        if (!screen) {
          actions.push({
            actorId: cannon.id,
            from: { ...cannon.position },
            to: { ...point },
            type: "move",
          });
        }
      } else if (!screen) {
        screen = piece;
      } else {
        if (piece.side !== cannon.side) {
          actions.push({
            actorId: cannon.id,
            from: { ...cannon.position },
            to: { ...point },
            type: "capture",
            targetId: piece.id,
            screenPieceIds: [screen.id],
          });
        }
        break;
      }
      point = { x: point.x + direction.x, y: point.y + direction.y };
    }
  }
  return actions;
}

/**
 * Applies only an action that is legal for this exact current Position.
 * The returned Position and AnimationCommand share no mutable containers with
 * the input or the received action.
 *
 * @param {Readonly<object>} position
 * @param {Readonly<object>} action
 * @returns {{position: object, animationCommand: object}}
 */
export function applyAction(position, action) {
  const legalAction = getLegalActions(position, action?.actorId)
    .find((candidate) => sameAction(candidate, action));
  if (!legalAction) throw new Error("Action is not legal for the current position");

  const targetId = legalAction.type === "capture" ? legalAction.targetId : null;
  const pieces = position.pieces
    .filter((piece) => piece.id !== targetId)
    .map((piece) => piece.id === legalAction.actorId
      ? { ...piece, position: { ...legalAction.to } }
      : { ...piece, position: { ...piece.position } });
  const direction = getDirection(legalAction.from, legalAction.to);
  return {
    position: {
      board: { ...position.board },
      sideToMove: position.sideToMove === "red" ? "black" : "red",
      pieces,
    },
    animationCommand: {
      type: legalAction.type === "capture" ? "rocket-capture" : "move",
      actorId: legalAction.actorId,
      from: { ...legalAction.from },
      to: { ...legalAction.to },
      direction,
      capture: legalAction.type === "capture"
        ? {
          targetId: legalAction.targetId,
          screenPieceIds: [...legalAction.screenPieceIds],
        }
        : null,
    },
  };
}
