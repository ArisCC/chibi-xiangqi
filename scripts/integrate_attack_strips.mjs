import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const CELL = 384;
const ATLAS = CELL * 4;
const ALPHA_THRESHOLD = 8;
const CONTACT_THRESHOLD = 64;
const GROUND_Y = 368;
const FRAME_PADDING = 8;

const attacks = {
  "red-pawn": "character-assets/generated-sources/attack-v2/red-pawn.png",
  "red-horse": "character-assets/generated-sources/attack-v2/red-horse.png",
  "red-chariot": "character-assets/generated-sources/attack-v2/red-chariot.png",
  "black-chariot": "character-assets/generated-sources/attack-v2/black-chariot.png",
};

function isNeutralBackdropPixel(data, offset) {
  const red = data[offset];
  const green = data[offset + 1];
  const blue = data[offset + 2];
  return Math.min(red, green, blue) >= 185 && Math.max(red, green, blue) - Math.min(red, green, blue) <= 14;
}

async function ensureTransparentSource(sourcePath) {
  const source = sharp(sourcePath);
  const metadata = await source.metadata();
  if (metadata.hasAlpha) return source.ensureAlpha().png().toBuffer();

  const { data, info } = await source.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixelCount = info.width * info.height;
  const visited = new Uint8Array(pixelCount);
  const queue = new Uint32Array(pixelCount);
  let head = 0;
  let tail = 0;
  const enqueue = (x, y) => {
    if (x < 0 || x >= info.width || y < 0 || y >= info.height) return;
    const index = y * info.width + x;
    if (visited[index] || !isNeutralBackdropPixel(data, index * 4)) return;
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
  for (let index = 0; index < pixelCount; index += 1) {
    if (visited[index]) data[index * 4 + 3] = 0;
  }
  const cleaned = await sharp(data, { raw: info }).png().toBuffer();
  await writeFile(sourcePath, cleaned);
  return cleaned;
}

function detectFrameBounds(data, info) {
  const pixelCount = info.width * info.height;
  const visited = new Uint8Array(pixelCount);
  const queue = new Uint32Array(pixelCount);
  const components = [];
  for (let origin = 0; origin < pixelCount; origin += 1) {
    if (visited[origin] || data[origin * info.channels + 3] <= ALPHA_THRESHOLD) continue;
    let head = 0;
    let tail = 0;
    let area = 0;
    let left = info.width;
    let top = info.height;
    let right = -1;
    let bottom = -1;
    visited[origin] = 1;
    queue[tail] = origin;
    tail += 1;
    while (head < tail) {
      const index = queue[head];
      head += 1;
      const x = index % info.width;
      const y = Math.floor(index / info.width);
      area += 1;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
      for (const neighbor of [index - 1, index + 1, index - info.width, index + info.width]) {
        if (neighbor < 0 || neighbor >= pixelCount || visited[neighbor]) continue;
        if (Math.abs((neighbor % info.width) - x) > 1) continue;
        if (data[neighbor * info.channels + 3] <= ALPHA_THRESHOLD) continue;
        visited[neighbor] = 1;
        queue[tail] = neighbor;
        tail += 1;
      }
    }
    if (area >= 20) components.push({ area, left, top, right, bottom, centerX: (left + right) / 2 });
  }

  const subjects = components
    .toSorted((left, right) => right.area - left.area)
    .slice(0, 4)
    .toSorted((left, right) => left.centerX - right.centerX);
  if (subjects.length !== 4) throw new Error(`expected four attack subjects, found ${subjects.length}`);
  for (const component of components) {
    if (subjects.includes(component)) continue;
    const subject = subjects.reduce((closest, candidate) =>
      Math.abs(candidate.centerX - component.centerX) < Math.abs(closest.centerX - component.centerX) ? candidate : closest,
    );
    subject.left = Math.min(subject.left, component.left);
    subject.top = Math.min(subject.top, component.top);
    subject.right = Math.max(subject.right, component.right);
    subject.bottom = Math.max(subject.bottom, component.bottom);
  }
  return subjects.map(({ left, top, right, bottom }) => ({
    left,
    top,
    width: right - left + 1,
    height: bottom - top + 1,
  }));
}

function measuredContact(data, info) {
  let bottom = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if (data[(y * info.width + x) * info.channels + 3] > CONTACT_THRESHOLD) bottom = y;
    }
  }
  const bandTop = Math.max(0, bottom - 5);
  const xs = [];
  for (let y = bandTop; y <= bottom; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if (data[(y * info.width + x) * info.channels + 3] > CONTACT_THRESHOLD) xs.push(x);
    }
  }
  return { x: xs.reduce((sum, x) => sum + x, 0) / xs.length, y: bottom };
}

async function integrate(characterId, sourcePath) {
  const contractPath = "app/components/actionSheetReviewOverrides.json";
  const contract = JSON.parse(await readFile(contractPath, "utf8"));
  const entry = contract.characters.find((candidate) => candidate.characterId === characterId);
  if (!entry) throw new Error(`missing review override for ${characterId}`);
  const atlasPath = path.join("public", entry.atlasPath.replace(/^\//, ""));
  const atlas = sharp(atlasPath).ensureAlpha();
  const sourceBuffer = await ensureTransparentSource(sourcePath);
  const source = sharp(sourceBuffer).ensureAlpha();
  const { data, info } = await source.raw().toBuffer({ resolveWithObject: true });
  const sourceBounds = detectFrameBounds(data, info);
  const targetHeight = Math.round(entry.idleVisibleHeight * 0.98);
  const frames = [];
  const anchors = [];

  for (let column = 0; column < 4; column += 1) {
    const bounds = sourceBounds[column];
    const scale = Math.min(targetHeight / bounds.height, (CELL - FRAME_PADDING * 2) / bounds.width);
    const width = Math.max(1, Math.round(bounds.width * scale));
    const height = Math.max(1, Math.round(bounds.height * scale));
    const resized = await sharp(sourceBuffer)
      .extract(bounds)
      .resize(width, height, { fit: "fill", kernel: sharp.kernel.lanczos3 })
      .png()
      .toBuffer();
    const measured = await sharp(resized).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const contact = measuredContact(measured.data, measured.info);
    const left = Math.round((CELL - width) / 2);
    const top = Math.max(FRAME_PADDING, Math.round(GROUND_Y - contact.y));
    const cell = await sharp({ create: { width: CELL, height: CELL, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: resized, left, top }])
      .png()
      .toBuffer();
    frames.push({ input: cell, left: column * CELL, top: 2 * CELL });
    anchors.push({ x: left + contact.x, y: top + contact.y, semantic: "support-base-contact" });
  }

  const original = await atlas.png().toBuffer();
  const topHalf = await sharp(original).extract({ left: 0, top: 0, width: ATLAS, height: 2 * CELL }).png().toBuffer();
  const bottomRow = await sharp(original).extract({ left: 0, top: 3 * CELL, width: ATLAS, height: CELL }).png().toBuffer();
  const output = await sharp({ create: { width: ATLAS, height: ATLAS, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: topHalf, left: 0, top: 0 }, ...frames, { input: bottomRow, left: 0, top: 3 * CELL }])
    .png()
    .toBuffer();
  await writeFile(atlasPath, output);
  for (let column = 0; column < 4; column += 1) entry.frames[8 + column].anchor = anchors[column];
  entry.attackAsset = {
    status: "visually-approved-generated-strip-v2",
    sourcePath: `/${sourcePath}`,
    sequence: ["wind-up", "strike", "impact", "recovery"],
    nativeFacing: "left",
  };
  await writeFile(contractPath, `${JSON.stringify(contract, null, 2)}\n`);
}

for (const [characterId, sourcePath] of Object.entries(attacks)) await integrate(characterId, sourcePath);
console.log(JSON.stringify({ integrated: Object.keys(attacks) }));
