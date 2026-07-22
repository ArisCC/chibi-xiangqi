/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ position: Point, kind?: string }} CannonPiece
 * @typedef {{ legal: boolean, orientation: "row" | "column" | null, betweenCount: number, piecesBetween: CannonPiece[], reason: string }} CannonCaptureLegality
 */

function isStrictlyBetween(value, first, second) {
  return value > Math.min(first, second) && value < Math.max(first, second);
}

function isSamePoint(first, second) {
  return first.x === second.x && first.y === second.y;
}

/**
 * Commits a capture by removing only the piece on the target endpoint.
 * Ordinary pieces between attacker and target remain part of the position.
 *
 * @param {readonly CannonPiece[]} pieces
 * @param {Point} target
 * @returns {CannonPiece[]}
 */
export function commitCannonCapture(pieces, target) {
  return pieces.filter((piece) => !isSamePoint(piece.position, target));
}

/**
 * Chinese chess cannon capture legality for one attacker and one target.
 * Endpoint pieces are intentionally excluded by the strict-between checks.
 *
 * @param {Point} attacker
 * @param {Point} target
 * @param {readonly CannonPiece[]} pieces
 * @returns {CannonCaptureLegality}
 */
export function getCannonCaptureLegality(attacker, target, pieces) {
  const sameRow = attacker.y === target.y;
  const sameColumn = attacker.x === target.x;

  if (!sameRow && !sameColumn) {
    return {
      legal: false,
      orientation: null,
      betweenCount: 0,
      piecesBetween: [],
      reason: "炮口與目標必須同行或同列",
    };
  }

  const orientation = sameRow ? "row" : "column";
  const piecesBetween = pieces.filter((piece) => {
    const { x, y } = piece.position;
    return sameRow
      ? y === attacker.y && isStrictlyBetween(x, attacker.x, target.x)
      : x === attacker.x && isStrictlyBetween(y, attacker.y, target.y);
  });
  const betweenCount = piecesBetween.length;

  if (betweenCount === 1) {
    return {
      legal: true,
      orientation,
      betweenCount,
      piecesBetween,
      reason: "合法：兩者之間恰好一枚中間棋子（本步作為炮架）",
    };
  }

  if (betweenCount === 0) {
    return {
      legal: false,
      orientation,
      betweenCount,
      piecesBetween,
      reason: "兩者之間沒有中間棋子（需要恰好一枚作為炮架）",
    };
  }

  return {
    legal: false,
    orientation,
    betweenCount,
    piecesBetween,
    reason: `兩者之間有 ${betweenCount} 枚中間棋子（需要恰好一枚作為炮架）`,
  };
}
