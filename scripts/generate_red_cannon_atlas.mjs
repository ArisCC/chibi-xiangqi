import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname);
const CELL_PX = 384;
const ATLAS_PX = CELL_PX * 4;
const CANONICAL_BODY_HEIGHT_PX = 343;
const TARGET_BODY_HEIGHT_CELLS = 1.23;
const GROUNDING_TARGET = Object.freeze({ x: 192, y: 369 });
const ALPHA_THRESHOLD = 32;
const CONTACT_THRESHOLD = 64;
const CONTACT_BAND_HEIGHT = 10;

const ROWS = Object.freeze([
  {
    name: "idle",
    source: "public/reviews/red-cannon-idle-row-v1.png",
    frameBounds: [0, 496, 992, 1488, 1983],
    referenceBodyHeightPx: 590,
    sourceFacing: "left",
  },
  {
    name: "walk",
    source: "public/reviews/red-cannon-walk-row-v1.png",
    frameBounds: [0, 496, 992, 1487, 1983],
    referenceBodyHeightPx: 571,
    sourceFacing: "left",
  },
  {
    name: "attack",
    source: "public/reviews/red-cannon-attack-row-v1.png",
    frameBounds: [0, 496, 992, 1487, 1983],
    referenceBodyHeightPx: 431,
    sourceFacing: "left",
  },
  {
    name: "defeat",
    source: "public/reviews/red-cannon-defeat-row-v1.png",
    frameBounds: [0, 496, 992, 1487, 1983],
    referenceBodyHeightPx: 496,
    sourceFacing: "left",
  },
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function measureFrame(data, info, left, right) {
  let visibleLeft = right;
  let visibleTop = info.height;
  let visibleRight = left - 1;
  let visibleBottom = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = left; x < right; x += 1) {
      const alpha = data[(y * info.width + x) * info.channels + 3];
      if (alpha > ALPHA_THRESHOLD) {
        visibleLeft = Math.min(visibleLeft, x);
        visibleTop = Math.min(visibleTop, y);
        visibleRight = Math.max(visibleRight, x);
        visibleBottom = Math.max(visibleBottom, y);
      }
    }
  }
  assert(visibleRight >= visibleLeft && visibleBottom >= visibleTop, `source frame ${left}:${right} has no visible pixels`);
  const contactTop = Math.max(0, visibleBottom - CONTACT_BAND_HEIGHT + 1);
  const contactXs = [];
  let contactBottom = -1;
  for (let y = contactTop; y <= visibleBottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const alpha = data[(y * info.width + x) * info.channels + 3];
      if (alpha > CONTACT_THRESHOLD) {
        contactXs.push(x);
        contactBottom = Math.max(contactBottom, y);
      }
    }
  }
  assert(contactXs.length > 0 && contactBottom >= 0, `source frame ${left}:${right} has no contact band`);
  return {
    visibleBounds: { left: visibleLeft - left, top: visibleTop, right: visibleRight - left + 1, bottom: visibleBottom + 1 },
    visibleHeightPx: visibleBottom - visibleTop + 1,
    contactBand: { rows: CONTACT_BAND_HEIGHT, left: Math.min(...contactXs) - left, right: Math.max(...contactXs) - left + 1, top: contactTop, bottom: contactBottom + 1 },
    contact: { x: mean(contactXs) - left, y: contactBottom },
  };
}

function renderScale(row) {
  return CANONICAL_BODY_HEIGHT_PX / row.referenceBodyHeightPx;
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}

async function readRow(row) {
  const sourcePath = path.join(ROOT, row.source);
  const { data, info } = await sharp(sourcePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert(info.width === 1983 && info.height === 793 && info.channels === 4, `${row.source} must remain 1983×793 RGBA`);
  const frames = [];
  for (let column = 0; column < 4; column += 1) {
    const left = row.frameBounds[column];
    const right = row.frameBounds[column + 1];
    const measured = measureFrame(data, info, left, right);
    const scale = renderScale(row);
    const width = right - left;
    const height = info.height;
    const anchor = {
      x: round(GROUNDING_TARGET.x - measured.contact.x * scale),
      y: round(GROUNDING_TARGET.y - measured.contact.y * scale),
    };
    frames.push({
      column,
      source: { left, top: 0, width, height },
      measured,
      scale,
      anchor,
    });
  }
  return { row, frames };
}

async function main() {
  const atlasPath = path.join(ROOT, "public/characters/red-cannon-fullbody-actions-v1.png");
  const anchorsPath = path.join(ROOT, "character-assets/anchors/red-cannon-actions-v1.json");
  const provisionalAnchorsPath = path.join(ROOT, "character-assets/anchors/red-cannon-directional-walk-provisional-v1.json");
  const manifestPath = path.join(ROOT, "character-assets/manifests/red-cannon.json");
  const measuredRows = [];
  for (const row of ROWS) measuredRows.push(await readRow(row));

  const composites = [];
  for (let rowIndex = 0; rowIndex < measuredRows.length; rowIndex += 1) {
    const measuredRow = measuredRows[rowIndex];
    const sourcePath = path.join(ROOT, measuredRow.row.source);
    const sourceMeta = await sharp(sourcePath).metadata();
    for (const frame of measuredRow.frames) {
      const scale = frame.scale;
      const resizedWidth = Math.round(frame.source.width * scale);
      const resizedHeight = Math.round(frame.source.height * scale);
      const left = Math.round(GROUNDING_TARGET.x - frame.measured.contact.x * scale);
      const top = Math.round(GROUNDING_TARGET.y - frame.measured.contact.y * scale);
      composites.push({
        input: await sharp(sourcePath)
          .extract(frame.source)
          .resize(resizedWidth, resizedHeight, { fit: "fill" })
          .png()
          .toBuffer(),
        left,
        top,
      });
      frame.composite = { left, top, width: resizedWidth, height: resizedHeight, sourceWidth: sourceMeta.width, sourceHeight: sourceMeta.height };
    }
  }

  const atlas = await sharp({
    create: { width: ATLAS_PX, height: ATLAS_PX, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(composites.map((item, index) => ({
      input: item.input,
      left: index % 4 === 0 ? item.left : item.left + (index % 4) * CELL_PX,
      top: Math.floor(index / 4) * CELL_PX + item.top,
    })))
    .png()
    .toBuffer();
  await fs.writeFile(atlasPath, atlas);

  const { data: outputData, info: outputInfo } = await sharp(atlas).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const outputRows = { 0: [], 1: [], 2: [], 3: [] };
  for (let rowIndex = 0; rowIndex < 4; rowIndex += 1) {
    for (let column = 0; column < 4; column += 1) {
      const left = column * CELL_PX;
      const top = rowIndex * CELL_PX;
      let minX = left + CELL_PX;
      let minY = top + CELL_PX;
      let maxX = left - 1;
      let maxY = top - 1;
      for (let y = top; y < top + CELL_PX; y += 1) {
        for (let x = left; x < left + CELL_PX; x += 1) {
          const alpha = outputData[(y * outputInfo.width + x) * outputInfo.channels + 3];
          if (alpha > ALPHA_THRESHOLD) {
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
          }
        }
      }
      assert(maxX >= minX && maxY >= minY, `generated row ${rowIndex} frame ${column} has no visible pixels`);
      const contactXs = [];
      const contactTop = Math.max(top, maxY - CONTACT_BAND_HEIGHT + 1);
      let contactBottom = -1;
      for (let y = contactTop; y <= maxY; y += 1) {
        for (let x = left; x < left + CELL_PX; x += 1) {
          const alpha = outputData[(y * outputInfo.width + x) * outputInfo.channels + 3];
          if (alpha > CONTACT_THRESHOLD) {
            contactXs.push(x);
            contactBottom = Math.max(contactBottom, y);
          }
        }
      }
      assert(contactXs.length > 0 && contactBottom >= 0, `generated row ${rowIndex} frame ${column} has no contact band`);
      const anchor = {
        x: round(mean(contactXs) - left),
        y: contactBottom - top,
        semantic: "foot-contact",
      };
      const measurement = measuredRows[rowIndex].frames[column];
      outputRows[String(rowIndex)].push(anchor);
      if (!measurement.output) measurement.output = [];
      measurement.output.push({
        visibleBounds: { left: minX, top: minY, right: maxX + 1, bottom: maxY + 1 },
        visibleHeightPx: maxY - minY + 1,
        contactBand: { rows: CONTACT_BAND_HEIGHT, left: Math.min(...contactXs), right: Math.max(...contactXs) + 1, top: contactTop, bottom: contactBottom + 1 },
      });
    }
  }

  const measurements = Object.fromEntries(measuredRows.map((row, rowIndex) => [String(rowIndex), row.frames.map((frame) => ({
    source: frame.source,
    sourceVisibleBounds: frame.measured.visibleBounds,
    sourceContactBand: frame.measured.contactBand,
    rowReferenceBodyHeightPx: row.row.referenceBodyHeightPx,
    rowScale: frame.scale,
    visibleBounds: frame.output[0].visibleBounds,
    visibleHeightPx: frame.output[0].visibleHeightPx,
    contactBand: frame.output[0].contactBand,
  }))]));
  const anchorsDocument = {
    schemaVersion: "1.0.0",
    atlasId: "red-cannon-actions-v1",
    source: {
      kind: "generated",
      path: "scripts/generate_red_cannon_atlas.mjs",
      script: "scripts/generate_red_cannon_atlas.mjs",
      method: "sharp-row-level-reference-body-scale-and-alpha-contact-band",
      evidence: "generator output measured from four accepted review strips",
      alphaThreshold: ALPHA_THRESHOLD,
      contactThreshold: CONTACT_THRESHOLD,
      contactBandHeight: CONTACT_BAND_HEIGHT,
      groundingTarget: GROUNDING_TARGET,
      provenance: ROWS.map(({ name, source, frameBounds, referenceBodyHeightPx }) => ({ name, source, frameBounds, referenceBodyHeightPx })),
    },
    canonicalBody: {
      heightPx: CANONICAL_BODY_HEIGHT_PX,
      targetHeightCells: TARGET_BODY_HEIGHT_CELLS,
      excludesFromScale: ["back-cannon", "handheld-cannon", "rocket-flame", "impact-vfx", "dizzy-vfx"],
    },
    frames: outputRows,
    measurements,
  };
  const formalAtlas = {
    atlasId: "red-cannon-actions-v1",
    kind: "action",
    path: "public/characters/red-cannon-fullbody-actions-v1.png",
    grid: { columns: 4, rows: 4 },
    cell: { width: CELL_PX, height: CELL_PX },
    rowContract: ROWS.map((row, index) => ({ row: index, name: row.name, semantic: { idle: "待機", walk: "走路", attack: "攻擊", defeat: "被吃" }[row.name] })),
    fps: { idle: 4.17, walk: 9.52, attack: 5, defeat: 3.5 },
    renderScale: TARGET_BODY_HEIGHT_CELLS * CELL_PX / CANONICAL_BODY_HEIGHT_PX,
    anchors: { path: "character-assets/anchors/red-cannon-actions-v1.json", format: "frame-grid-v1", sourceKind: "generated" },
    source: { kind: "generated", script: "scripts/generate_red_cannon_atlas.mjs", rows: ROWS.map(({ name, source }) => ({ name, source })) },
    edgeContactAllowances: [],
    validation: { png: { colorType: 6, bitDepth: 8, interlace: 0 }, alphaThreshold: ALPHA_THRESHOLD, contactThreshold: CONTACT_THRESHOLD, contactBandHeight: CONTACT_BAND_HEIGHT, cornerTransparentSize: 4, cornerAlphaMax: 0, minOpaquePixels: 1000, anchorTolerance: 0.75, safeBounds: { left: 4, top: 4, right: 380, bottom: 370 } },
  };
  const provisionalDirectionalWalk = {
    ...formalAtlas,
    atlasId: "red-cannon-directional-walk-provisional-v1",
    kind: "directional_walk",
    anchors: { ...formalAtlas.anchors, path: "character-assets/anchors/red-cannon-directional-walk-provisional-v1.json" },
    orientationContract: {
      status: "provisional_front_facing_only",
      sourceFacing: "left",
      horizontalMirror: true,
      verticalBehavior: "front-facing-walk-row",
      notFourDirectionAtlas: true,
    },
  };
  const provisionalAnchorsDocument = {
    ...anchorsDocument,
    atlasId: "red-cannon-directional-walk-provisional-v1",
    source: { ...anchorsDocument.source, aliasOf: "red-cannon-actions-v1", evidence: "same formal front-facing walk row; not a four-direction atlas" },
  };
  const manifestDocument = {
    schemaVersion: "1.0.0",
    characterId: "red-cannon",
    displayName: "紅炮",
    faction: "red",
    pieceType: "cannon",
    version: "1.0.0",
    identity: {
      status: "accepted_visual_identity",
      known: ["紅方炮的 Q 版全身角色", "四列正式 action atlas 來源為已驗收 review strips"],
      notEstablished: ["背景故事、姓名、個性與年齡未在本階段定義"],
    },
    visualConstraints: {
      preserve: ["同一套紅炮資產家族的頭身比例", "逐幀腳底接觸位置與攻擊朝向"],
      doNotInfer: ["不得用裝備或 VFX alpha bbox 決定 body scale", "不得以固定格中心取代逐幀接觸 anchor"],
    },
    weaponHand: {
      value: "character_right",
      status: "observed",
      note: "面向觀者的既有素材中，手持炮口位於畫面左側；此欄只記錄視覺觀察，不延伸為角色設定。",
    },
    sizeContract: {
      contract: "character-body-height-v1",
      canonicalBodyHeightPx: CANONICAL_BODY_HEIGHT_PX,
      targetBodyHeightCells: TARGET_BODY_HEIGHT_CELLS,
      renderScaleFormula: "targetBodyHeightCells * cell.height / canonicalBodyHeightPx",
      excludesFromScale: anchorsDocument.canonicalBody.excludesFromScale,
    },
    atlases: [formalAtlas, provisionalDirectionalWalk],
    validation: { contract: "rgba-atlas-v1", validator: "scripts/validate_character_assets.py", generator: "scripts/generate_red_cannon_atlas.mjs", runtimeBehavior: "formal atlas and generated per-frame anchors are authoritative for CannonPlayground" },
  };
  await fs.writeFile(anchorsPath, `${JSON.stringify(anchorsDocument, null, 2)}\n`);
  await fs.writeFile(provisionalAnchorsPath, `${JSON.stringify(provisionalAnchorsDocument, null, 2)}\n`);
  await fs.writeFile(manifestPath, `${JSON.stringify(manifestDocument, null, 2)}\n`);
  console.log(JSON.stringify({ atlasPath, width: ATLAS_PX, height: ATLAS_PX, cellPx: CELL_PX, canonicalBodyHeightPx: CANONICAL_BODY_HEIGHT_PX, targetBodyHeightCells: TARGET_BODY_HEIGHT_CELLS, renderScale: manifestDocument.atlases[0].renderScale, anchorsPath, manifestPath }, null, 2));
}

await main();
