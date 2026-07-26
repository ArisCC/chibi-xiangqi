import assert from "node:assert/strict";
import test from "node:test";

import { createPosition, getGameStatus } from "../app/domain/xiangqiEngine.js";
import { formatXiangqiStatus } from "../app/components/xiangqiStatusText.js";

function stalematePosition(sideToMove) {
  return createPosition({
    board: { width: 9, height: 10 },
    sideToMove,
    pieces: sideToMove === "black"
      ? [
        { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
        { id: "black-general", side: "black", type: "general", position: { x: 4, y: 0 } },
        { id: "black-blocker", side: "black", type: "advisor", position: { x: 4, y: 1 } },
        { id: "red-rook-left", side: "red", type: "rook", position: { x: 3, y: 1 } },
        { id: "red-rook-right", side: "red", type: "rook", position: { x: 5, y: 1 } },
      ]
      : [
        { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
        { id: "black-general", side: "black", type: "general", position: { x: 4, y: 0 } },
        { id: "red-blocker", side: "red", type: "advisor", position: { x: 4, y: 8 } },
        { id: "black-rook-left", side: "black", type: "rook", position: { x: 3, y: 8 } },
        { id: "black-rook-right", side: "black", type: "rook", position: { x: 5, y: 8 } },
      ],
  });
}

test("status text names the winner for black stalemate", () => {
  assert.equal(formatXiangqiStatus(getGameStatus(stalematePosition("black"))), "困斃：紅方勝");
});

test("status text names the winner for red stalemate", () => {
  assert.equal(formatXiangqiStatus(getGameStatus(stalematePosition("red"))), "困斃：黑方勝");
});
