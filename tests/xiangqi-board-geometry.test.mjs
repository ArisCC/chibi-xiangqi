import assert from "node:assert/strict";
import test from "node:test";

import {
  getXiangqiBoardGeometry,
  XIANGQI_BATTLEFIELD_SOURCE,
} from "../app/components/xiangqiBoardGeometry.js";

test("battlefield geometry uses the approved raster intersections", () => {
  const board = getXiangqiBoardGeometry(1190, 1322);
  assert.deepEqual(board.imageRect, { x: 0, y: 0, width: 1190, height: 1322 });
  assert.deepEqual(board.pointToCanvas({ x: 0, y: 0 }), { x: 190, y: 210 });
  assert.deepEqual(board.pointToCanvas({ x: 8, y: 9 }), { x: 1000, y: 1080 });
  assert.equal(board.cell, XIANGQI_BATTLEFIELD_SOURCE.normalCell);
});

test("all 90 intersections round-trip through pointer geometry", () => {
  const board = getXiangqiBoardGeometry(390, 438.75);
  for (let y = 0; y < 10; y += 1) {
    for (let x = 0; x < 9; x += 1) {
      const canvas = board.pointToCanvas({ x, y });
      assert.deepEqual(board.canvasToPoint(canvas), { x, y });
    }
  }
});

test("battlefield art reserves more than one full character cell around endpoint ranks", () => {
  const board = getXiangqiBoardGeometry(1190, 1322);
  const top = board.pointToCanvas({ x: 0, y: 0 });
  const bottom = board.pointToCanvas({ x: 8, y: 9 });
  assert.ok(top.y / board.cell > 1.23);
  assert.ok((1322 - bottom.y) / board.cell > 1.23);
  assert.ok(top.x / board.cell > 1.23);
  assert.ok((1190 - bottom.x) / board.cell > 1.23);
});

test("invalid viewports fail closed", () => {
  assert.throws(() => getXiangqiBoardGeometry(0, 100), RangeError);
  assert.throws(() => getXiangqiBoardGeometry(100, Number.NaN), RangeError);
});
