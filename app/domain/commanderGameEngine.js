/**
 * Public, serializable action boundary for the commander verification slice.
 * The UI consumes only getLegalActions/applyAction/explainAction; it does not
 * duplicate palace or pawn movement rules.
 */

const ORTHOGONAL_DIRECTIONS = Object.freeze([
  Object.freeze({ x: -1, y: 0 }),
  Object.freeze({ x: 1, y: 0 }),
  Object.freeze({ x: 0, y: -1 }),
  Object.freeze({ x: 0, y: 1 }),
]);

function isPoint(value) {
  return Boolean(value) && Number.isInteger(value.x) && Number.isInteger(value.y);
}

function samePoint(first, second) {
  return isPoint(first) && isPoint(second) && first.x === second.x && first.y === second.y;
}

function isInside(position, point) {
  return isPoint(point)
    && point.x >= 0
    && point.x < position.board.width
    && point.y >= 0
    && point.y < position.board.height;
}

function isRedPalace(point) {
  return point.x >= 3 && point.x <= 5 && point.y >= 7 && point.y <= 9;
}

function getPieceAt(position, point) {
  return position.pieces.find((piece) => samePoint(piece.position, point));
}

function getSelectedPiece(position, selectedPieceId) {
  const piece = position.pieces.find((candidate) => candidate.id === selectedPieceId);
  if (!piece || piece.side !== position.sideToMove) return null;
  if (piece.type !== "commander" && piece.type !== "pawn") return null;
  return piece;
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

function actionFor(piece, target, targetPiece) {
  const base = {
    actorId: piece.id,
    from: { ...piece.position },
    to: { ...target },
  };
  return targetPiece
    ? { ...base, type: "capture", targetId: targetPiece.id }
    : { ...base, type: "move" };
}

function canCommanderReach(target) {
  return isRedPalace(target);
}

function pawnCanReach(piece, target) {
  const dx = target.x - piece.position.x;
  const dy = target.y - piece.position.y;
  if (dy === 1 && dx === 0) return "forward";
  if (piece.position.y >= 5 && dy === 0 && Math.abs(dx) === 1) return "side";
  return null;
}

function getCandidateTargets(piece) {
  if (piece.type === "commander") {
    return ORTHOGONAL_DIRECTIONS.map((direction) => ({
      x: piece.position.x + direction.x,
      y: piece.position.y + direction.y,
    }));
  }
  const targets = [{ x: piece.position.x, y: piece.position.y + 1 }];
  if (piece.position.y >= 5) {
    targets.push(
      { x: piece.position.x - 1, y: piece.position.y },
      { x: piece.position.x + 1, y: piece.position.y },
    );
  }
  return targets;
}

function buildLegalActions(position, piece) {
  const actions = [];
  for (const target of getCandidateTargets(piece)) {
    if (!isInside(position, target)) continue;
    if (piece.type === "commander" && !canCommanderReach(target)) continue;
    if (piece.type === "pawn" && !pawnCanReach(piece, target)) continue;
    const occupant = getPieceAt(position, target);
    if (occupant?.side === piece.side) continue;
    actions.push(actionFor(piece, target, occupant));
  }
  return actions;
}

/**
 * Returns only legal one-step commander or black-pawn actions for the exact
 * side-to-move Position.
 */
export function getLegalActions(position, selectedPieceId) {
  const piece = getSelectedPiece(position, selectedPieceId);
  return piece ? buildLegalActions(position, piece) : [];
}

/**
 * Gives the UI a domain-owned Traditional Chinese explanation for a requested
 * destination. It is deliberately separate from rendering so invalid points
 * cannot acquire a second rule implementation in React.
 */
export function explainAction(position, selectedPieceId, target) {
  const piece = getSelectedPiece(position, selectedPieceId);
  if (!piece) return "目前沒有可操作的己方棋子。";
  if (!isInside(position, target)) return "落點不在 9×10 棋盤內。";
  const occupant = getPieceAt(position, target);
  if (occupant?.side === piece.side) return "不能吃己方棋子；請選擇空交叉點或敵方棋子。";
  if (piece.type === "commander" && !canCommanderReach(target)) return "紅帥不能離開紅方九宮（x=3..5、y=7..9）。";
  if (piece.type === "commander") return "紅帥只能走一格正交。";
  if (!pawnCanReach(piece, target)) {
    return target.y < piece.position.y
      ? "卒不能後退。"
      : piece.position.y < 5
        ? "卒未過河不能橫走。"
        : "黑卒只能向前或過河後左右走一格。";
  }
  return occupant ? "這個敵方棋子可以被吃。" : "這個交叉點可以移動。";
}

function sameAction(expected, received) {
  if (!received || expected.actorId !== received.actorId || expected.type !== received.type) return false;
  if (!samePoint(expected.from, received.from) || !samePoint(expected.to, received.to)) return false;
  const expectedKeys = expected.type === "capture"
    ? ["actorId", "from", "to", "type", "targetId"]
    : ["actorId", "from", "to", "type"];
  if (Object.keys(received).sort().join("|") !== expectedKeys.sort().join("|")) return false;
  return expected.type !== "capture" || expected.targetId === received.targetId;
}

/**
 * Applies only a legal action from this exact Position and emits the command
 * that the shared renderer uses to select action rows and target timing.
 */
export function applyAction(position, action) {
  const legalAction = getLegalActions(position, action?.actorId)
    .find((candidate) => sameAction(candidate, action));
  if (!legalAction) {
    throw new Error(`Action is not legal for the current position: ${explainAction(position, action?.actorId, action?.to)}`);
  }

  const target = legalAction.type === "capture"
    ? position.pieces.find((piece) => piece.id === legalAction.targetId)
    : null;
  const pieces = position.pieces
    .filter((piece) => piece.id !== target?.id)
    .map((piece) => piece.id === legalAction.actorId
      ? { ...piece, position: { ...legalAction.to } }
      : { ...piece, position: { ...piece.position } });
  return {
    position: {
      board: { ...position.board },
      sideToMove: position.sideToMove === "red" ? "black" : "red",
      pieces,
    },
    animationCommand: {
      type: legalAction.type,
      actorId: legalAction.actorId,
      from: { ...legalAction.from },
      to: { ...legalAction.to },
      direction: getDirection(legalAction.from, legalAction.to),
      capture: target
        ? { targetId: target.id, targetType: target.type }
        : null,
    },
  };
}

export const COMMANDER_RULES = Object.freeze({
  palace: Object.freeze({ x: [3, 5], y: [7, 9] }),
  step: "one orthogonal point",
});
