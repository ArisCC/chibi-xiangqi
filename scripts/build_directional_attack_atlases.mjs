import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const SOURCE_CELL = 384;
const OUTPUT_CELL = 512;
const GROUND_Y = 496;
const PADDING = 8;
const ALPHA_THRESHOLD = 8;
const CONTACT_THRESHOLD = 64;
const SOURCE_DIR = "character-assets/generated-sources/directional-attack-v1";
const OUTPUT_DIR = "public/characters/directional-attack-v1";
const REGISTRY_PATH = "character-assets/contracts/directional-attack-v1.json";

const characterIds = [
  "red-commander", "red-advisor", "red-elephant", "red-horse", "red-chariot", "red-cannon", "red-pawn",
  "black-commander", "black-advisor", "black-elephant", "black-horse", "black-chariot", "black-cannon", "black-pawn",
];

function pixelQualifiesAsBackdrop(data, offset, mode) {
  const red = data[offset];
  const green = data[offset + 1];
  const blue = data[offset + 2];
  if (mode === "green") return green >= 80 && green >= red * 1.18 && green >= blue * 1.18;
  return Math.min(red, green, blue) >= 180 && Math.max(red, green, blue) - Math.min(red, green, blue) <= 18;
}

async function transparentSource(sourcePath) {
  const image = sharp(sourcePath);
  const metadata = await image.metadata();
  if (metadata.hasAlpha) return image.ensureAlpha().png().toBuffer();
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const cornerOffsets = [0, (info.width - 1) * 4, (info.height - 1) * info.width * 4, (info.width * info.height - 1) * 4];
  const greenCorners = cornerOffsets.filter((offset) => data[offset + 1] > data[offset] * 1.4 && data[offset + 1] > data[offset + 2] * 1.4).length;
  const mode = greenCorners >= 3 ? "green" : "neutral";
  const count = info.width * info.height;
  const visited = new Uint8Array(count);
  const queue = new Uint32Array(count);
  let head = 0;
  let tail = 0;
  const enqueue = (x, y) => {
    if (x < 0 || x >= info.width || y < 0 || y >= info.height) return;
    const index = y * info.width + x;
    if (visited[index] || !pixelQualifiesAsBackdrop(data, index * 4, mode)) return;
    visited[index] = 1;
    queue[tail] = index;
    tail += 1;
  };
  for (let x = 0; x < info.width; x += 1) {
    enqueue(x, 0);
    enqueue(x, info.height - 1);
  }
  for (let y = 0; y < info.height; y += 1) {
    enqueue(0, y);
    enqueue(info.width - 1, y);
  }
  while (head < tail) {
    const index = queue[head];
    head += 1;
    const x = index % info.width;
    const y = Math.floor(index / info.width);
    enqueue(x - 1, y);
    enqueue(x + 1, y);
    enqueue(x, y - 1);
    enqueue(x, y + 1);
  }
  for (let index = 0; index < count; index += 1) {
    if (visited[index]) data[index * 4 + 3] = 0;
  }
  if (mode === "green") {
    const fringe = new Uint8Array(count);
    for (let index = 0; index < count; index += 1) {
      if (data[index * 4 + 3] !== 0) continue;
      const x = index % info.width;
      const y = Math.floor(index / info.width);
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < info.width && ny >= 0 && ny < info.height) fringe[ny * info.width + nx] = 1;
        }
      }
    }
    for (let index = 0; index < count; index += 1) {
      if (!fringe[index] || data[index * 4 + 3] === 0) continue;
      const offset = index * 4;
      data[offset + 1] = Math.min(data[offset + 1], Math.max(data[offset], data[offset + 2]));
    }
  }
  return sharp(data, { raw: info }).png().toBuffer();
}

async function alphaBounds(buffer) {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let left = info.width;
  let top = info.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if (data[(y * info.width + x) * 4 + 3] <= ALPHA_THRESHOLD) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (bottom < 0) throw new Error("directional attack frame is empty");
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

async function dominantAlphaBounds(buffer) {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const count = info.width * info.height;
  const visited = new Uint8Array(count);
  let largest = null;
  for (let origin = 0; origin < count; origin += 1) {
    if (visited[origin] || data[origin * 4 + 3] <= ALPHA_THRESHOLD) continue;
    const queue = [origin];
    let head = 0;
    let area = 0;
    let left = info.width;
    let top = info.height;
    let right = -1;
    let bottom = -1;
    visited[origin] = 1;
    while (head < queue.length) {
      const index = queue[head++];
      const x = index % info.width;
      const y = Math.floor(index / info.width);
      area += 1;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
      for (const neighbor of [index - 1, index + 1, index - info.width, index + info.width]) {
        if (neighbor < 0 || neighbor >= count || visited[neighbor]) continue;
        if (Math.abs((neighbor % info.width) - x) > 1) continue;
        if (data[neighbor * 4 + 3] <= ALPHA_THRESHOLD) continue;
        visited[neighbor] = 1;
        queue.push(neighbor);
      }
    }
    const component = { left, top, width: right - left + 1, height: bottom - top + 1, area };
    if (!largest || component.area > largest.area) largest = component;
  }
  if (!largest) throw new Error("directional attack frame has no connected body");
  return largest;
}

async function bodyContact(buffer, bounds) {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let bottom = -1;
  for (let y = bounds.top + Math.floor(bounds.height * 0.45); y < bounds.top + bounds.height; y += 1) {
    for (let x = bounds.left; x < bounds.left + bounds.width; x += 1) {
      const offset = (y * info.width + x) * 4;
      if (data[offset + 3] <= CONTACT_THRESHOLD) continue;
      const luminance = data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114;
      if (luminance < 190) bottom = Math.max(bottom, y);
    }
  }
  if (bottom < 0) bottom = bounds.top + bounds.height - 1;
  const xs = [];
  for (let y = Math.max(bounds.top, bottom - 9); y <= bottom; y += 1) {
    for (let x = bounds.left; x < bounds.left + bounds.width; x += 1) {
      const offset = (y * info.width + x) * 4;
      if (data[offset + 3] <= CONTACT_THRESHOLD) continue;
      const luminance = data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114;
      if (luminance < 190) xs.push(x);
    }
  }
  return { x: xs.length ? xs.reduce((sum, x) => sum + x, 0) / xs.length : bounds.left + bounds.width / 2, y: bottom };
}

function fitBodyScale(bodyBounds, contact, targetHeight) {
  return Math.min(
    targetHeight / bodyBounds.height,
    (OUTPUT_CELL - PADDING * 2) / bodyBounds.width,
    (GROUND_Y - PADDING) / Math.max(1, contact.y - bodyBounds.top),
    (OUTPUT_CELL - GROUND_Y - PADDING) / Math.max(1, bodyBounds.top + bodyBounds.height - contact.y),
  );
}

function anchorXForBody(bodyBounds, contact, scale) {
  const minimum = PADDING + (contact.x - bodyBounds.left) * scale;
  const maximum = OUTPUT_CELL - PADDING - (bodyBounds.left + bodyBounds.width - contact.x) * scale;
  return Math.max(minimum, Math.min(maximum, OUTPUT_CELL / 2));
}

function cropEffectsAroundContact(bounds, contact, scale, anchorX) {
  const left = Math.max(bounds.left, Math.floor(contact.x - (anchorX - PADDING) / scale));
  const right = Math.min(bounds.left + bounds.width, Math.ceil(contact.x + (OUTPUT_CELL - PADDING - anchorX) / scale));
  const top = Math.max(bounds.top, Math.floor(contact.y - (GROUND_Y - PADDING) / scale));
  const bottom = Math.min(bounds.top + bounds.height, Math.ceil(contact.y + (OUTPUT_CELL - GROUND_Y - PADDING) / scale));
  return { left, top, width: right - left, height: bottom - top };
}

async function extractSourceFrames(sourceBuffer) {
  const metadata = await sharp(sourceBuffer).metadata();
  const frames = [];
  for (let row = 0; row < 2; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      const left = Math.round(column * metadata.width / 4);
      const right = Math.round((column + 1) * metadata.width / 4);
      const top = Math.round(row * metadata.height / 2);
      const bottom = Math.round((row + 1) * metadata.height / 2);
      const cell = await sharp(sourceBuffer).extract({ left, top, width: right - left, height: bottom - top }).png().toBuffer();
      const bounds = await alphaBounds(cell);
      const bodyBounds = await dominantAlphaBounds(cell);
      const contact = await bodyContact(cell, bodyBounds);
      frames.push({ row, column, cell, bounds, bodyBounds, contact });
    }
  }
  return frames;
}

async function actionContract(characterId, manifests, overrides) {
  const override = overrides.characters.find((entry) => entry.characterId === characterId);
  if (override) {
    return {
      path: `public${override.atlasPath}`,
      targetHeight: override.idleVisibleHeight,
      anchors: override.frames.filter((frame) => frame.row === 2).map((frame) => frame.anchor),
    };
  }
  const manifest = manifests.get(characterId);
  const atlas = manifest.atlases.find((entry) => entry.kind === "action");
  const anchorDocument = JSON.parse(await readFile(atlas.anchors.path, "utf8"));
  const idleCell = await sharp(atlas.path).extract({ left: 0, top: 0, width: SOURCE_CELL, height: SOURCE_CELL }).png().toBuffer();
  return {
    path: atlas.path,
    targetHeight: (await alphaBounds(idleCell)).height,
    anchors: anchorDocument.frames["2"],
  };
}

async function normalizeVerticalFrames(frames, targetHeight) {
  const normalized = [];
  for (const frame of frames) {
    const scale = fitBodyScale(frame.bodyBounds, frame.contact, targetHeight);
    const anchorX = anchorXForBody(frame.bodyBounds, frame.contact, scale);
    const cropBounds = cropEffectsAroundContact(frame.bounds, frame.contact, scale, anchorX);
    const contactX = frame.contact.x - cropBounds.left;
    const contactY = frame.contact.y - cropBounds.top;
    const crop = await sharp(frame.cell).extract(cropBounds).png().toBuffer();
    const width = Math.max(1, Math.round(cropBounds.width * scale));
    const height = Math.max(1, Math.round(cropBounds.height * scale));
    const resized = await sharp(crop).resize(width, height, { fit: "fill", kernel: sharp.kernel.lanczos3 }).png().toBuffer();
    const scaledContactX = contactX * scale;
    const scaledContactY = contactY * scale;
    const left = Math.round(anchorX - scaledContactX);
    const top = Math.round(GROUND_Y - scaledContactY);
    const cell = await sharp({ create: { width: OUTPUT_CELL, height: OUTPUT_CELL, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: resized, left, top }])
      .png()
      .toBuffer();
    normalized.push({
      row: frame.row,
      column: frame.column,
      cell,
      anchor: { x: anchorX, y: GROUND_Y, semantic: "foot-contact" },
    });
  }
  return normalized;
}

async function normalizeActionFrame(atlasPath, column, targetHeight) {
  const cell = await sharp(atlasPath).extract({ left: column * SOURCE_CELL, top: 2 * SOURCE_CELL, width: SOURCE_CELL, height: SOURCE_CELL }).png().toBuffer();
  const bounds = await alphaBounds(cell);
  const bodyBounds = await dominantAlphaBounds(cell);
  const contact = await bodyContact(cell, bodyBounds);
  const scale = fitBodyScale(bodyBounds, contact, targetHeight);
  const anchorX = anchorXForBody(bodyBounds, contact, scale);
  const cropBounds = cropEffectsAroundContact(bounds, contact, scale, anchorX);
  const relativeAnchorX = contact.x - cropBounds.left;
  const relativeAnchorY = contact.y - cropBounds.top;
  const cropped = await sharp(cell).extract(cropBounds).png().toBuffer();
  const width = Math.max(1, Math.round(cropBounds.width * scale));
  const height = Math.max(1, Math.round(cropBounds.height * scale));
  const resized = await sharp(cropped).resize(width, height, { fit: "fill", kernel: sharp.kernel.lanczos3 }).png().toBuffer();
  const left = Math.round(anchorX - relativeAnchorX * scale);
  const top = Math.round(GROUND_Y - relativeAnchorY * scale);
  const output = await sharp({ create: { width: OUTPUT_CELL, height: OUTPUT_CELL, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: resized, left, top }])
    .png()
    .toBuffer();
  return { cell: output, anchor: { x: anchorX, y: GROUND_Y, semantic: "foot-contact" } };
}

async function buildCharacter(characterId, manifests, overrides) {
  const sourcePath = path.join(SOURCE_DIR, `${characterId}.png`);
  const sourceBuffer = await transparentSource(sourcePath);
  await writeFile(sourcePath, sourceBuffer);
  const action = await actionContract(characterId, manifests, overrides);
  const verticalFrames = await normalizeVerticalFrames(await extractSourceFrames(sourceBuffer), action.targetHeight);
  const composites = verticalFrames.map((frame) => ({ input: frame.cell, left: frame.column * OUTPUT_CELL, top: frame.row * OUTPUT_CELL }));
  const frames = verticalFrames.map(({ row, column, anchor }) => ({ row, column, anchor }));
  for (let column = 0; column < 4; column += 1) {
    const leftFrame = await normalizeActionFrame(action.path, column, action.targetHeight);
    composites.push({ input: leftFrame.cell, left: column * OUTPUT_CELL, top: 2 * OUTPUT_CELL });
    composites.push({ input: await sharp(leftFrame.cell).flop().png().toBuffer(), left: column * OUTPUT_CELL, top: 3 * OUTPUT_CELL });
    frames.push({ row: 2, column, anchor: leftFrame.anchor });
    frames.push({ row: 3, column, anchor: { ...leftFrame.anchor, x: OUTPUT_CELL - leftFrame.anchor.x } });
  }
  frames.sort((left, right) => left.row - right.row || left.column - right.column);
  const outputPath = path.join(OUTPUT_DIR, `${characterId}.png`);
  const atlas = await sharp({ create: { width: OUTPUT_CELL * 4, height: OUTPUT_CELL * 4, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(composites)
    .png()
    .toBuffer();
  await writeFile(outputPath, atlas);
  for (const frame of frames) {
    const cell = await sharp(atlas).extract({ left: frame.column * OUTPUT_CELL, top: frame.row * OUTPUT_CELL, width: OUTPUT_CELL, height: OUTPUT_CELL }).png().toBuffer();
    const bounds = await alphaBounds(cell);
    const bodyBounds = await dominantAlphaBounds(cell);
    if (bounds.left < 2 || bounds.top < 2 || bounds.left + bounds.width > OUTPUT_CELL - 2 || bounds.top + bounds.height > OUTPUT_CELL - 2) {
      throw new Error(`${characterId}/${frame.row}/${frame.column} is cropped: ${JSON.stringify(bounds)}`);
    }
    frame.visibleBounds = bounds;
    frame.bodyBounds = bodyBounds;
  }
  return {
    characterId,
    cellSize: OUTPUT_CELL,
    referenceBodyHeight: action.targetHeight,
    atlasPath: `/${outputPath.replace(/^public\//, "")}`,
    sourcePath: `/${sourcePath}`,
    sequence: ["wind-up", "strike", "impact", "recovery"],
    orientationContract: {
      nativeFacing: "front",
      horizontalMirror: "anchor-centered",
      directionalRows: { down: 0, up: 1, left: 2, right: 3 },
      verticalRepresentation: "directional-row",
      rearEffectVector: "opposite-target",
    },
    frames,
  };
}

const overrides = JSON.parse(await readFile("app/components/actionSheetReviewOverrides.json", "utf8"));
const manifests = new Map();
for (const characterId of characterIds) {
  manifests.set(characterId, JSON.parse(await readFile(`character-assets/manifests/${characterId}.json`, "utf8")));
}
await mkdir(OUTPUT_DIR, { recursive: true });
const characters = [];
for (const characterId of characterIds) characters.push(await buildCharacter(characterId, manifests, overrides));
await writeFile(REGISTRY_PATH, `${JSON.stringify({ schemaVersion: "1.0.0", contractId: "directional-attack-v2", status: "runtime", characters }, null, 2)}\n`);
console.log(JSON.stringify({ built: characters.map((entry) => entry.characterId), registry: REGISTRY_PATH }));
