import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import sharp from "sharp";
import {
  getRenderedVisibleHeightCells,
  ROCKET_CANNON_SETTLED_METRICS,
  ROCKET_CANNON_SETTLED_WIDTH_CELLS,
  ROCKET_CANNON_WIDTH_CELLS,
} from "../app/components/rocketCannonMetrics.js";
import {
  commitCannonCapture,
  getCannonCaptureLegality,
} from "../app/components/rocketCannonRules.js";
import {
  getRocketArcTangentAngle,
  getRocketPoseRotation,
  getRocketTravelDirection,
} from "../app/components/rocketCannonTrajectory.js";
import { getRocketRenderContract } from "../app/components/rocketCannonRenderContract.js";

const at = (x, y, kind = "piece") => ({ position: { x, y }, kind });

test("derives left mirrored and right unmirrored travel from attacker to target", () => {
  assert.deepEqual(
    getRocketTravelDirection({ x: 4, y: 7 }, { x: 1, y: 7 }),
    { facing: "left", mirrorX: true, horizontalSign: -1, angle: Math.PI },
  );
  assert.deepEqual(
    getRocketTravelDirection({ x: 1, y: 7 }, { x: 4, y: 7 }),
    { facing: "right", mirrorX: false, horizontalSign: 1, angle: 0 },
  );
});

test("follows the parabolic tangent through ascent, apex and descent in Canvas coordinates", () => {
  const attacker = { x: 4, y: 7 };
  const target = { x: 1, y: 7 };
  const ascent = getRocketArcTangentAngle(attacker, target, 0);
  const apex = getRocketArcTangentAngle(attacker, target, 0.5);
  const descent = getRocketArcTangentAngle(attacker, target, 1);

  assert.ok(ascent < -Math.PI / 2 && ascent > -Math.PI, `ascent angle ${ascent}`);
  assert.ok(Math.abs(apex - Math.PI) < 1e-9, `apex angle ${apex}`);
  assert.ok(descent > Math.PI / 2 && descent < Math.PI, `descent angle ${descent}`);
  assert.ok(getRocketPoseRotation(attacker, target, 0) > 0, "mirrored pose tilts up-left on ascent");
  assert.ok(Math.abs(getRocketPoseRotation(attacker, target, 0.5)) < 1e-9, "mirrored pose is level at apex");
  assert.ok(getRocketPoseRotation(attacker, target, 1) < 0, "mirrored pose tilts down-left on descent");
});

test("committing a cannon capture removes only the target and keeps the ordinary pawn between", () => {
  const pieces = [
    { id: "red-cannon", position: { x: 4, y: 7 }, kind: "cannon" },
    { id: "front-pawn", position: { x: 3, y: 7 }, kind: "pawn" },
    { id: "target-pawn", position: { x: 1, y: 7 }, kind: "pawn" },
  ];

  const committed = commitCannonCapture(pieces, { x: 1, y: 7 });

  assert.deepEqual(committed.map((piece) => piece.id), ["red-cannon", "front-pawn"]);
});

test("keeps rocket cannon idle and landing alpha-visible height near peer pieces", () => {
  const frameWidthPx = 1881 / 4;
  const idleHeight = getRenderedVisibleHeightCells(ROCKET_CANNON_WIDTH_CELLS, frameWidthPx, 520);
  const landingHeight = getRenderedVisibleHeightCells(ROCKET_CANNON_WIDTH_CELLS, frameWidthPx, 521);

  assert.ok(idleHeight >= 1.2 && idleHeight <= 1.27, `idle height ${idleHeight.toFixed(4)} cells`);
  assert.ok(landingHeight >= 1.2 && landingHeight <= 1.27, `landing height ${landingHeight.toFixed(4)} cells`);
});

test("anchors settled cannon feet on the measured contact row without a transparent gap", () => {
  const approvedContactBottom = 1068;

  assert.equal(
    ROCKET_CANNON_SETTLED_METRICS.anchor.y,
    approvedContactBottom,
    "the board intersection must equal the last measured support pixel, not a padded row",
  );
  assert.equal(
    ROCKET_CANNON_SETTLED_METRICS.anchor.y,
    ROCKET_CANNON_SETTLED_METRICS.contactBand.bottom,
    "settled anchor y must use the contact-band bottom semantic shared by accepted anchors",
  );
});

test("counts an ordinary pawn between attacker and target as the temporary cannon screen", () => {
  const result = getCannonCaptureLegality(
    { x: 4, y: 7 },
    { x: 4, y: 5 },
    [at(4, 6, "pawn")],
  );

  assert.equal(result.legal, true);
  assert.equal(result.orientation, "column");
  assert.equal(result.betweenCount, 1);
  assert.equal(result.piecesBetween[0].kind, "pawn");
  assert.match(result.reason, /中間棋子/);
});

test("accepts a same-row capture with any ordinary piece between the endpoints", () => {
  const result = getCannonCaptureLegality(
    { x: 1, y: 7 },
    { x: 3, y: 7 },
    [at(2, 7, "knight")],
  );

  assert.equal(result.legal, true);
  assert.equal(result.orientation, "row");
});

test("rejects diagonal attacker and target", () => {
  const result = getCannonCaptureLegality(
    { x: 1, y: 7 },
    { x: 3, y: 5 },
    [at(2, 6, "pawn")],
  );

  assert.equal(result.legal, false);
  assert.equal(result.betweenCount, 0);
  assert.match(result.reason, /同行或同列/);
});

test("rejects a capture with no ordinary piece between the endpoints", () => {
  const result = getCannonCaptureLegality(
    { x: 4, y: 7 },
    { x: 4, y: 5 },
    [],
  );

  assert.equal(result.legal, false);
  assert.equal(result.betweenCount, 0);
  assert.match(result.reason, /沒有中間棋子/);
});

test("rejects a capture with two ordinary pieces between the endpoints", () => {
  const result = getCannonCaptureLegality(
    { x: 4, y: 7 },
    { x: 4, y: 2 },
    [at(4, 6, "pawn"), at(4, 4, "knight")],
  );

  assert.equal(result.legal, false);
  assert.equal(result.betweenCount, 2);
  assert.match(result.reason, /有 2 枚中間棋子/);
});

test("does not count attacker or target when they are included in the piece list", () => {
  const attacker = { x: 4, y: 7 };
  const target = { x: 4, y: 5 };
  const result = getCannonCaptureLegality(attacker, target, [
    at(attacker.x, attacker.y, "cannon"),
    at(4, 6, "pawn"),
    at(target.x, target.y, "pawn"),
  ]);

  assert.equal(result.legal, true);
  assert.equal(result.betweenCount, 1);
  assert.deepEqual(result.piecesBetween.map((piece) => piece.kind), ["pawn"]);
});

test("keeps persistent rocket states on settled base art and transient VFX in landing", () => {
  const idle = getRocketRenderContract("idle");
  const landing = getRocketRenderContract("landing");
  const committed = getRocketRenderContract("committed");

  assert.equal(idle.asset, "settled");
  assert.equal(idle.effects, false);
  assert.equal(idle.transient, false);
  assert.deepEqual(landing, { asset: "rocket-strip", pose: 3, effects: true, transient: true });
  assert.deepEqual(committed, { asset: "settled", pose: null, effects: false, transient: false });
  assert.notEqual(committed.pose, 3, "committed must never select the VFX-baked landing pose");
});

test("validates the settled cutout alpha and measured contact anchor contract", async () => {
  const assetPath = "public/prototypes/rocket-cannon-v1/rocket-cannon-settled-v1.png";
  assert.equal(fs.existsSync(assetPath), true, "settled asset must be versioned in the project");
  const { data, info } = await sharp(assetPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  assert.equal(info.width, ROCKET_CANNON_SETTLED_METRICS.sourceWidthPx);
  assert.equal(info.height, ROCKET_CANNON_SETTLED_METRICS.sourceHeightPx);
  assert.equal(info.channels, 4);
  for (const [x, y] of [[0, 0], [info.width - 1, 0], [0, info.height - 1], [info.width - 1, info.height - 1]]) {
    assert.equal(data[(y * info.width + x) * info.channels + 3], 0, `corner ${x},${y} must be transparent`);
  }

  const { visibleBounds, contactBand, anchor, alphaThreshold, contactThreshold } = ROCKET_CANNON_SETTLED_METRICS;
  assert.equal(visibleBounds.right - visibleBounds.left, 562);
  assert.equal(visibleBounds.bottom - visibleBounds.top, ROCKET_CANNON_SETTLED_METRICS.visibleHeightPx);
  assert.equal(contactBand.bottom, visibleBounds.bottom - 1);
  assert.equal(contactBand.bottom - contactBand.top + 1, contactBand.rows);
  assert.equal(anchor.x, 771.1, "anchor x is the measured contact-pixel centroid");
  assert.equal(anchor.y, contactBand.bottom, "anchor y is the measured contact row");
  assert.ok(anchor.x >= visibleBounds.left && anchor.x <= visibleBounds.right);
  assert.ok(anchor.y >= visibleBounds.top && anchor.y < visibleBounds.bottom);
  assert.ok(Math.abs(
    getRenderedVisibleHeightCells(
      ROCKET_CANNON_SETTLED_WIDTH_CELLS,
      ROCKET_CANNON_SETTLED_METRICS.sourceWidthPx,
      ROCKET_CANNON_SETTLED_METRICS.visibleHeightPx,
    ),
  ) - ROCKET_CANNON_SETTLED_METRICS.targetVisibleHeightCells < 1e-9);

  let opaqueGreenPixels = 0;
  for (let offset = 0; offset < data.length; offset += info.channels) {
    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    const alpha = data[offset + 3];
    if (alpha > 220 && green > 100 && green > red * 1.25 && green > blue * 1.25) opaqueGreenPixels += 1;
  }
  assert.equal(opaqueGreenPixels, 0, `settled cutout has ${opaqueGreenPixels} opaque chroma-key fringe pixels`);
  assert.equal(alphaThreshold, 64);
  assert.equal(contactThreshold, 64);
});
