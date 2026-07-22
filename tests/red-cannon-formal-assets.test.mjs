import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import sharp from "sharp";
import {
  CANONICAL_BODY_HEIGHT_PX,
  TARGET_BODY_HEIGHT_CELLS,
  deriveAtlasRenderScale,
  getCanonicalAtlasRenderScale,
  getRenderedFrameBounds,
} from "../app/components/characterAssetContracts.js";
import {
  RED_CANNON_ACTION_ROWS,
  getRedCannonActionFrame,
  getRedCannonFacing,
} from "../app/components/redCannonRenderContract.js";

const atlasPath = "public/characters/red-cannon-fullbody-actions-v1.png";
const manifestPath = "character-assets/manifests/red-cannon.json";
const anchorsPath = "character-assets/anchors/red-cannon-actions-v1.json";
const opticalRegistryPath = "character-assets/size-profiles/optical-size-profiles-v1.json";

function readJson(path) {
  return JSON.parse(fs.readFileSync(path, "utf8"));
}

test("formal red cannon atlas is a 1536 RGBA 4×4 action atlas", async () => {
  assert.equal(fs.existsSync(atlasPath), true, "formal atlas must be versioned");
  const { info } = await sharp(atlasPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual(
    { width: info.width, height: info.height, channels: info.channels },
    { width: 1536, height: 1536, channels: 4 },
  );
});

test("manifest preserves the existing action-row and frame-grid contract", () => {
  const manifest = readJson(manifestPath);
  assert.equal(manifest.characterId, "red-cannon");
  assert.equal(manifest.faction, "red");
  assert.equal(manifest.pieceType, "cannon");
  const atlas = manifest.atlases.find((candidate) => candidate.atlasId === "red-cannon-actions-v1");
  assert.ok(atlas, "formal action atlas must be declared");
  assert.deepEqual(atlas.grid, { columns: 4, rows: 4 });
  assert.deepEqual(atlas.cell, { width: 384, height: 384 });
  assert.deepEqual(atlas.rowContract.map(({ name }) => name), ["idle", "walk", "attack", "defeat"]);
  assert.deepEqual(Object.keys(atlas.fps).sort(), ["attack", "defeat", "idle", "walk"]);
  assert.equal(atlas.anchors.path, anchorsPath);
  assert.equal(atlas.anchors.sourceKind, "generated");
  const directional = manifest.atlases.find((candidate) => candidate.kind === "directional_walk");
  assert.equal(directional.orientationContract.notFourDirectionAtlas, true);
  assert.equal(directional.orientationContract.verticalBehavior, "front-facing-walk-row");
  assert.equal(manifest.sizeContract.targetBodyHeightCells, TARGET_BODY_HEIGHT_CELLS);
  assert.equal(manifest.sizeContract.canonicalBodyHeightPx, CANONICAL_BODY_HEIGHT_PX);
  assert.equal(
    atlas.renderScale,
    deriveAtlasRenderScale(TARGET_BODY_HEIGHT_CELLS, CANONICAL_BODY_HEIGHT_PX, 384),
  );
  const registry = readJson(opticalRegistryPath);
  const profile = registry.characters.find((candidate) => candidate.characterId === "red-cannon");
  assert.ok(profile, "red cannon must have a generated optical profile");
  assert.equal(atlas.runtimeDisplayScale, profile.recommendedRuntimeDisplayScale);
  assert.ok(Math.abs(profile.recommendedRuntimeDisplayScale - 1.28) <= 0.015);
  assert.equal(atlas.opticalSizeProfile.profileId, profile.characterId);
  assert.ok(atlas.runtimeDisplayScale < atlas.renderScale, "runtime optical calibration must not inflate the measured atlas");
});

test("generated anchors contain four measured foot-contact anchors per action row", () => {
  const anchors = readJson(anchorsPath);
  assert.equal(anchors.schemaVersion, "1.0.0");
  assert.equal(anchors.source.kind, "generated");
  assert.equal(anchors.canonicalBody.heightPx, CANONICAL_BODY_HEIGHT_PX);
  assert.equal(anchors.canonicalBody.targetHeightCells, TARGET_BODY_HEIGHT_CELLS);
  assert.deepEqual(Object.keys(anchors.frames).sort(), ["0", "1", "2", "3"]);
  for (const row of Object.values(anchors.frames)) {
    assert.equal(row.length, 4);
    for (const frame of row) {
      assert.ok(Number.isFinite(frame.x));
      assert.ok(Number.isFinite(frame.y));
      assert.ok(frame.y >= 0 && frame.y < 384);
      assert.ok(frame.x >= 0 && frame.x < 384);
      assert.equal(frame.semantic, "foot-contact");
    }
  }
});

test("each action row uses one reference-body scale for all four frames", () => {
  const anchors = readJson(anchorsPath);
  for (const [row, measurements] of Object.entries(anchors.measurements)) {
    assert.equal(new Set(measurements.map((frame) => frame.rowScale)).size, 1, `row ${row} must not per-frame rescale`);
    assert.equal(new Set(measurements.map((frame) => frame.rowReferenceBodyHeightPx)).size, 1);
  }
  assert.notEqual(
    anchors.measurements["2"][0].visibleHeightPx,
    anchors.measurements["2"][2].visibleHeightPx,
    "attack pose body/VFX differences must remain measurements, not be normalized per frame",
  );
});

test("formal red cannon and accepted black pawn share the 1.23-cell size rule", () => {
  assert.equal(getCanonicalAtlasRenderScale("red-cannon-actions-v1"), getCanonicalAtlasRenderScale("black-pawn-actions-v1"));
  const blackPawn = readJson("character-assets/manifests/black-pawn.json");
  const blackAction = blackPawn.atlases.find((atlas) => atlas.atlasId === "black-pawn-actions-v1");
  assert.ok(blackAction);
  assert.ok(Math.abs(blackAction.renderScale - getCanonicalAtlasRenderScale("black-pawn-actions-v1")) < 0.01);
});

test("each frame remains inside its own cell and adjacent rendered bounds stay separated", async () => {
  const anchors = readJson(anchorsPath);
  const { data, info } = await sharp(atlasPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alpha = (x, y) => data[(y * info.width + x) * info.channels + 3];
  const atlas = { cell: 384, renderScale: deriveAtlasRenderScale(TARGET_BODY_HEIGHT_CELLS, CANONICAL_BODY_HEIGHT_PX, 384) };
  for (let row = 0; row < 4; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      const measurement = anchors.measurements[String(row)][column];
      const bounds = measurement.visibleBounds;
      const cellBounds = {
        left: column * 384,
        top: row * 384,
        right: (column + 1) * 384,
        bottom: (row + 1) * 384,
      };
      assert.ok(bounds.left >= cellBounds.left, `row ${row} frame ${column} left bound spills`);
      assert.ok(bounds.right <= cellBounds.right, `row ${row} frame ${column} right bound spills`);
      assert.ok(bounds.top >= cellBounds.top, `row ${row} frame ${column} top bound spills`);
      assert.ok(bounds.bottom <= cellBounds.bottom, `row ${row} frame ${column} bottom bound spills`);
      const rendered = getRenderedFrameBounds(
        { anchor: anchors.frames[String(row)][column], visibleBounds: { left: bounds.left - cellBounds.left, top: bounds.top - cellBounds.top, right: bounds.right - cellBounds.left, bottom: bounds.bottom - cellBounds.top } },
        { x: 0, y: 0 },
        { cellPx: atlas.cell, renderScale: atlas.renderScale },
      );
      assert.ok(Number.isFinite(rendered.left));
      let visible = 0;
      for (let y = row * 384; y < (row + 1) * 384; y += 1) {
        for (let x = column * 384; x < (column + 1) * 384; x += 1) visible += alpha(x, y) > 32 ? 1 : 0;
      }
      assert.ok(visible > 1000, `row ${row} frame ${column} must contain visible artwork`);
    }
  }
  const idle = anchors.measurements["0"][0];
  const idleBounds = getRenderedFrameBounds(
    { anchor: anchors.frames["0"][0], visibleBounds: idle.visibleBounds },
    { x: 0, y: 0 },
    { cellPx: atlas.cell, renderScale: atlas.renderScale },
  );
  const adjacentIdleBounds = getRenderedFrameBounds(
    { anchor: anchors.frames["0"][0], visibleBounds: idle.visibleBounds },
    { x: atlas.cell, y: 0 },
    { cellPx: atlas.cell, renderScale: atlas.renderScale },
  );
  assert.ok(idleBounds.right <= adjacentIdleBounds.left, "adjacent idle red cannons must not overlap");
});

test("red cannon action rows keep four frames and committed state is clean idle", () => {
  assert.deepEqual(RED_CANNON_ACTION_ROWS, { idle: 0, walk: 1, attack: 2, defeat: 3 });
  assert.deepEqual(getRedCannonActionFrame("idle", 0), { row: 0, column: 0, effects: false });
  assert.deepEqual(getRedCannonActionFrame("walk", 0.99), { row: 1, column: 3, effects: false });
  assert.deepEqual(getRedCannonActionFrame("attack", 0.5), { row: 2, column: 2, effects: true });
  assert.deepEqual(getRedCannonActionFrame("committed", 1), { row: 0, column: 0, effects: false });
});

test("source-facing-left red cannon mirror is derived from AnimationCommand direction", () => {
  assert.deepEqual(getRedCannonFacing({ axis: "row", dx: -1, dy: 0, facing: "left" }), { facing: "left", mirrorX: false });
  assert.deepEqual(getRedCannonFacing({ axis: "row", dx: 1, dy: 0, facing: "right" }), { facing: "right", mirrorX: true });
  assert.deepEqual(getRedCannonFacing({ axis: "column", dx: 0, dy: -1, facing: "up" }), { facing: "up", mirrorX: false });
});

test("CannonPlayground uses formal red cannon action atlas and never prototype cannon assets", () => {
  const source = fs.readFileSync("app/components/CannonPlayground.tsx", "utf8");
  assert.match(source, /RED_CANNON_OPTICAL_PROFILE/);
  assert.match(source, /getOpticalAtlasUrl\(RED_CANNON_OPTICAL_PROFILE\)/);
  assert.doesNotMatch(source, /rocket-cannon-(poses|settled)-v1\.png/);
  assert.match(source, /getRedCannonFacing\(.*command\.direction/s);
  assert.match(source, /getRedCannonActionFrame\("attack"/);
  assert.match(source, /RED_CANNON_OPTICAL_PROFILE\.recommendedRuntimeDisplayScale/);
  assert.match(source, /BLACK_PAWN_OPTICAL_PROFILE\.recommendedRuntimeDisplayScale/);
});
