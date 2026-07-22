import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import policyDocument from "../character-assets/size-profiles/optical-size-policy-v1.json" with { type: "json" };
import sharp from "sharp";

const MODULE_ROOT = path.resolve(new URL("..", import.meta.url).pathname);
const REGISTRY_RELATIVE_PATH = "character-assets/size-profiles/optical-size-profiles-v1.json";
const PUBLIC_REGISTRY_RELATIVE_PATH = "public/reviews/generated/optical-size-profiles-v1.json";
const POLICY_RELATIVE_PATH = "character-assets/size-profiles/optical-size-policy-v1.json";
const ALGORITHM_VERSION = "optical-normalizer-v1";
const FRAME_ROW = 0;
const FRAME_COLUMN = 0;

export const OPTICAL_SIZE_POLICY = deepFreeze({
  ...policyDocument,
  measurement: { ...policyDocument.measurement, weights: { ...policyDocument.measurement.weights } },
  tolerance: { ...policyDocument.tolerance },
});

function deepFreeze(value) {
  if (value && typeof value === "object") {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function round(value, decimals = 6) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function canonicalJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function sha256File(filePath) {
  return sha256(await readFile(filePath));
}

function resolveInside(root, relativePath, label) {
  assert(typeof relativePath === "string" && relativePath.length > 0, `${label} must be a non-empty path`);
  const rootPath = path.resolve(root);
  const resolved = path.resolve(rootPath, relativePath);
  assert(resolved === rootPath || resolved.startsWith(`${rootPath}${path.sep}`), `${label} escapes repository root`);
  return resolved;
}

function relativeFromRoot(root, absolutePath) {
  return path.relative(root, absolutePath).split(path.sep).join("/");
}

async function readJson(filePath, label) {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    throw new Error(`${label} cannot be read as JSON: ${error.message}`, { cause: error });
  }
}

function validatePolicy(policy) {
  assert(policy.schemaVersion === "1.0.0", "optical policy schemaVersion must be 1.0.0");
  assert(policy.algorithmVersion === ALGORITHM_VERSION, `optical policy must use ${ALGORITHM_VERSION}`);
  assert(policy.reference && typeof policy.reference.characterId === "string", "optical policy reference character is required");
  assert(policy.reference && typeof policy.reference.atlasId === "string", "optical policy reference atlas is required");
  assert(Number.isFinite(policy.reference.runtimeDisplayScale) && policy.reference.runtimeDisplayScale > 0, "optical policy reference scale must be positive");
  const measurement = policy.measurement;
  assert(measurement && Number.isInteger(measurement.alphaThreshold), "optical policy alpha threshold is required");
  assert(Number.isInteger(measurement.contactThreshold), "optical policy contact threshold is required");
  assert(Number.isInteger(measurement.contactBandHeight) && measurement.contactBandHeight > 0, "optical policy contact band is required");
  assert(Number.isFinite(measurement.coreWindowHalfWidthCell) && measurement.coreWindowHalfWidthCell > 0 && measurement.coreWindowHalfWidthCell < 0.5, "optical policy core window must be within one cell");
  assert(Number.isFinite(measurement.trimFraction) && measurement.trimFraction >= 0 && measurement.trimFraction < 0.5, "optical policy trim fraction is invalid");
  const weights = measurement.weights;
  assert(weights && Math.abs(weights.footToTopHeight + weights.anchorCenteredCoreWidth + weights.anchorCenteredCoreArea - 1) < 1e-9, "optical policy weights must sum to one");
}

validatePolicy(OPTICAL_SIZE_POLICY);

async function prepareFixtureRoot({ root, sourceRoot }) {
  if (sourceRoot && path.resolve(sourceRoot) !== path.resolve(root)) {
    await mkdir(root, { recursive: true });
    await cp(path.join(sourceRoot, "character-assets"), path.join(root, "character-assets"), { recursive: true });
    await cp(path.join(sourceRoot, "public"), path.join(root, "public"), { recursive: true });
  }
}

export async function discoverFormalActionAtlases({ root = MODULE_ROOT, sourceRoot } = {}) {
  await prepareFixtureRoot({ root, sourceRoot });
  const manifestRoot = path.join(root, "character-assets/manifests");
  let names;
  try {
    names = (await readdir(manifestRoot)).filter((name) => name.endsWith(".json")).sort();
  } catch (error) {
    throw new Error(`formal character manifests are unavailable: ${manifestRoot}`, { cause: error });
  }
  assert(names.length > 0, "no formal character manifests discovered");

  const discoveries = [];
  for (const name of names) {
    const manifestPath = path.join(manifestRoot, name);
    const manifest = await readJson(manifestPath, `manifest ${name}`);
    assert(typeof manifest.characterId === "string" && manifest.characterId.length > 0, `manifest ${name} characterId is required`);
    assert(Array.isArray(manifest.atlases), `manifest ${name} atlases must be an array`);
    const actionAtlases = manifest.atlases.filter((atlas) => atlas.kind === "action");
    assert(actionAtlases.length === 1, `${manifest.characterId} must declare exactly one formal action atlas`);
    const atlas = actionAtlases[0];
    assert(typeof atlas.atlasId === "string" && atlas.atlasId.length > 0, `${manifest.characterId} action atlasId is required`);
    assert(typeof atlas.path === "string", `${atlas.atlasId} asset path is required`);
    assert(atlas.grid && Number.isInteger(atlas.grid.rows) && Number.isInteger(atlas.grid.columns), `${atlas.atlasId} grid contract is required`);
    assert(atlas.cell && Number.isInteger(atlas.cell.width) && Number.isInteger(atlas.cell.height), `${atlas.atlasId} cell contract is required`);
    assert(atlas.anchors && typeof atlas.anchors.path === "string", `${atlas.atlasId} anchor path is required`);
    const atlasPath = resolveInside(root, atlas.path, `${atlas.atlasId}.path`);
    const anchorPath = resolveInside(root, atlas.anchors.path, `${atlas.atlasId}.anchors.path`);
    assert(await isFile(atlasPath), `${atlas.atlasId} asset is missing: ${relativeFromRoot(root, atlasPath)}`);
    assert(await isFile(anchorPath), `${atlas.atlasId} anchor contract is missing: ${relativeFromRoot(root, anchorPath)}`);
    discoveries.push({ root, manifest, manifestPath, atlas, atlasPath, anchorPath });
  }
  return discoveries;
}

async function isFile(filePath) {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

function getFrameAnchor(anchorDocument, atlas, row, column) {
  assert(anchorDocument.schemaVersion === "1.0.0", `${atlas.atlasId} anchor schemaVersion must be 1.0.0`);
  assert(anchorDocument.atlasId === atlas.atlasId, `${atlas.atlasId} anchor atlasId does not match`);
  assert(anchorDocument.frames && Array.isArray(anchorDocument.frames[String(row)]), `${atlas.atlasId} anchor row ${row} is missing`);
  const anchor = anchorDocument.frames[String(row)][column];
  assert(anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y), `${atlas.atlasId} anchor row ${row} column ${column} is invalid`);
  assert(anchor.x >= 0 && anchor.x < atlas.cell.width && anchor.y >= 0 && anchor.y < atlas.cell.height, `${atlas.atlasId} anchor row ${row} column ${column} is outside the cell`);
  return { x: anchor.x, y: anchor.y, ...(anchor.semantic ? { semantic: anchor.semantic } : {}) };
}

function pixelAlpha(data, info, x, y) {
  return data[(y * info.width + x) * info.channels + 3];
}

function measureFrame(data, info, atlas, anchor, row, column, policy = OPTICAL_SIZE_POLICY) {
  const cellWidth = atlas.cell.width;
  const cellHeight = atlas.cell.height;
  const left = column * cellWidth;
  const top = row * cellHeight;
  const right = left + cellWidth;
  const bottom = top + cellHeight;
  const alphaThreshold = policy.measurement.alphaThreshold;
  const contactThreshold = policy.measurement.contactThreshold;
  let visibleLeft = cellWidth;
  let visibleTop = cellHeight;
  let visibleRight = -1;
  let visibleBottom = -1;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      if (pixelAlpha(data, info, x, y) > alphaThreshold) {
        visibleLeft = Math.min(visibleLeft, x - left);
        visibleTop = Math.min(visibleTop, y - top);
        visibleRight = Math.max(visibleRight, x - left);
        visibleBottom = Math.max(visibleBottom, y - top);
      }
    }
  }
  assert(visibleRight >= visibleLeft && visibleBottom >= visibleTop, `atlas ${atlas.atlasId} row ${row} column ${column} has no visible pixels`);

  let measuredContactBottom = -1;
  for (let y = cellHeight - 1; y >= 0; y -= 1) {
    if (Array.from({ length: cellWidth }, (_, index) => pixelAlpha(data, info, left + index, top + y)).some((alpha) => alpha > contactThreshold)) {
      measuredContactBottom = y;
      break;
    }
  }
  assert(measuredContactBottom >= 0, `atlas ${atlas.atlasId} row ${row} column ${column} has no contact pixels`);
  const bandTop = Math.max(0, measuredContactBottom - policy.measurement.contactBandHeight + 1);
  const contactXs = [];
  for (let y = bandTop; y <= measuredContactBottom; y += 1) {
    for (let x = 0; x < cellWidth; x += 1) {
      if (pixelAlpha(data, info, left + x, top + y) > contactThreshold) contactXs.push(x);
    }
  }
  assert(contactXs.length > 0, `atlas ${atlas.atlasId} row ${row} column ${column} has no contact band`);
  const measuredContactX = contactXs.reduce((sum, x) => sum + x, 0) / contactXs.length;
  const anchorTolerance = policy.tolerance.anchorPx;
  assert(Math.abs(anchor.x - measuredContactX) <= anchorTolerance, `${atlas.atlasId} row ${row} column ${column} anchor x=${anchor.x} does not match measured contact ${round(measuredContactX, 3)} ± ${anchorTolerance}`);
  assert(Math.abs(anchor.y - measuredContactBottom) <= anchorTolerance, `${atlas.atlasId} row ${row} column ${column} anchor y=${anchor.y} does not match measured contact ${measuredContactBottom} ± ${anchorTolerance}`);

  const halfWindow = atlas.cell.width * policy.measurement.coreWindowHalfWidthCell;
  const coreLeft = Math.max(0, Math.floor(anchor.x - halfWindow));
  const coreRight = Math.min(cellWidth - 1, Math.ceil(anchor.x + halfWindow));
  let coreArea = 0;
  let coreLeftVisible = cellWidth;
  let coreTopVisible = cellHeight;
  let coreRightVisible = -1;
  let coreBottomVisible = -1;
  const rowOccupancy = [];
  for (let y = Math.max(0, Math.floor(visibleTop)); y <= Math.min(cellHeight - 1, Math.floor(anchor.y)); y += 1) {
    let rowCount = 0;
    for (let x = coreLeft; x <= coreRight; x += 1) {
      if (pixelAlpha(data, info, left + x, top + y) > alphaThreshold) {
        coreArea += 1;
        rowCount += 1;
        coreLeftVisible = Math.min(coreLeftVisible, x);
        coreTopVisible = Math.min(coreTopVisible, y);
        coreRightVisible = Math.max(coreRightVisible, x);
        coreBottomVisible = Math.max(coreBottomVisible, y);
      }
    }
    if (rowCount > 0) rowOccupancy.push(rowCount);
  }
  assert(coreArea > 0 && coreRightVisible >= coreLeftVisible, `${atlas.atlasId} row ${row} column ${column} has no anchor-centered core body`);
  const trim = Math.floor(rowOccupancy.length * policy.measurement.trimFraction);
  const trimmedRows = rowOccupancy.slice().sort((a, b) => a - b).slice(trim, rowOccupancy.length - trim || undefined);
  const trimmedCoreOccupancy = trimmedRows.reduce((sum, value) => sum + value, 0) / trimmedRows.length;
  return {
    row,
    column,
    anchor,
    visibleBounds: { left: visibleLeft, top: visibleTop, right: visibleRight + 1, bottom: visibleBottom + 1 },
    footToTopVisibleHeightPx: round(anchor.y - visibleTop + 1),
    footToTopCoreHeightPx: round(anchor.y - coreTopVisible + 1),
    anchorCenteredCoreBounds: { left: coreLeftVisible, top: coreTopVisible, right: coreRightVisible + 1, bottom: coreBottomVisible + 1 },
    anchorCenteredCoreWidthPx: coreRightVisible - coreLeftVisible + 1,
    anchorCenteredCoreAreaPx: coreArea,
    trimmedCoreOccupancyPx: round(trimmedCoreOccupancy),
    anchorCenteredCoreRobustAreaPx: round(trimmedCoreOccupancy * rowOccupancy.length),
    measuredContact: { x: round(measuredContactX, 3), y: measuredContactBottom },
  };
}

async function loadDiscoveryMeasurement(discovery, policy) {
  const anchorDocument = await readJson(discovery.anchorPath, `${discovery.atlas.atlasId} anchors`);
  const { data, info } = await sharp(discovery.atlasPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert(info.width === discovery.atlas.grid.columns * discovery.atlas.cell.width, `${discovery.atlas.atlasId} PNG width does not match grid contract`);
  assert(info.height === discovery.atlas.grid.rows * discovery.atlas.cell.height, `${discovery.atlas.atlasId} PNG height does not match grid contract`);
  assert(info.channels === 4, `${discovery.atlas.atlasId} PNG must provide an RGBA alpha channel`);
  const frames = [];
  for (let row = 0; row < discovery.atlas.grid.rows; row += 1) {
    for (let column = 0; column < discovery.atlas.grid.columns; column += 1) {
      const anchor = getFrameAnchor(anchorDocument, discovery.atlas, row, column);
      frames.push(measureFrame(data, info, discovery.atlas, anchor, row, column, policy));
    }
  }
  return {
    frames,
    atlasDigest: await sha256File(discovery.atlasPath),
    anchorDigest: await sha256File(discovery.anchorPath),
  };
}

function getFrameAt(frames, row, column) {
  return frames.find((frame) => frame.row === row && frame.column === column);
}

function computeMassRatio(measurement, referenceMeasurement, policy) {
  const ratios = {
    height: measurement.footToTopCoreHeightPx / referenceMeasurement.footToTopCoreHeightPx,
    visibleHeight: measurement.footToTopVisibleHeightPx / referenceMeasurement.footToTopVisibleHeightPx,
    width: measurement.anchorCenteredCoreWidthPx / referenceMeasurement.anchorCenteredCoreWidthPx,
    area: measurement.anchorCenteredCoreRobustAreaPx / referenceMeasurement.anchorCenteredCoreRobustAreaPx,
  };
  const weights = policy.measurement.weights;
  const opticalMassRatio = ratios.height ** weights.footToTopHeight
    * ratios.width ** weights.anchorCenteredCoreWidth
    * ratios.area ** weights.anchorCenteredCoreArea;
  return { ratios, opticalMassRatio };
}

function getRenderedBounds(frame, point, scale) {
  const sourceScale = scale;
  return {
    left: point.x + (frame.anchorCenteredCoreBounds.left - frame.anchor.x) * sourceScale,
    top: point.y + (frame.anchorCenteredCoreBounds.top - frame.anchor.y) * sourceScale,
    right: point.x + (frame.anchorCenteredCoreBounds.right - frame.anchor.x) * sourceScale,
    bottom: point.y + (frame.anchorCenteredCoreBounds.bottom - frame.anchor.y) * sourceScale,
  };
}

function overlaps(first, second, tolerance = 0) {
  return first.left < second.right - tolerance
    && first.right > second.left + tolerance
    && first.top < second.bottom - tolerance
    && first.bottom > second.top + tolerance;
}

function createProfile(discovery, measurements, referenceMeasurement, policy) {
  const referenceFrame = getFrameAt(measurements.frames, FRAME_ROW, FRAME_COLUMN);
  assert(referenceFrame, `${discovery.atlas.atlasId} canonical idle reference frame is missing`);
  const { ratios, opticalMassRatio } = computeMassRatio(referenceFrame, referenceMeasurement, policy);
  const recommendedRuntimeDisplayScale = round(policy.reference.runtimeDisplayScale / opticalMassRatio);
  const scaleRatio = recommendedRuntimeDisplayScale / policy.reference.runtimeDisplayScale;
  const normalizedRatios = {
    height: round(ratios.height * scaleRatio),
    width: round(ratios.width * scaleRatio),
    area: round(ratios.area * scaleRatio ** 2),
  };
  const frames = measurements.frames.map((frame) => ({
    row: frame.row,
    column: frame.column,
    anchor: frame.anchor,
    visibleBounds: frame.visibleBounds,
    footToTopVisibleHeightPx: frame.footToTopVisibleHeightPx,
    footToTopCoreHeightPx: frame.footToTopCoreHeightPx,
    anchorCenteredCoreBounds: frame.anchorCenteredCoreBounds,
      anchorCenteredCoreWidthPx: frame.anchorCenteredCoreWidthPx,
      anchorCenteredCoreAreaPx: frame.anchorCenteredCoreAreaPx,
      anchorCenteredCoreRobustAreaPx: frame.anchorCenteredCoreRobustAreaPx,
    appliedRuntimeDisplayScale: recommendedRuntimeDisplayScale,
  }));
  const selfBounds = getRenderedBounds(referenceFrame, { x: 0, y: 0 }, recommendedRuntimeDisplayScale);
  const adjacentBounds = getRenderedBounds(referenceFrame, { x: discovery.atlas.cell.width, y: 0 }, recommendedRuntimeDisplayScale);
  const adjacentCoreOverlap = overlaps(selfBounds, adjacentBounds, policy.tolerance.coreOverlapPx);
  const withinTolerance = normalizedRatios.height >= 1 - policy.tolerance.normalizedHeight
    && normalizedRatios.height <= 1 + policy.tolerance.normalizedHeight
    && normalizedRatios.width >= 1 - policy.tolerance.normalizedWidth
    && normalizedRatios.width <= 1 + policy.tolerance.normalizedWidth
    && normalizedRatios.area >= 1 - policy.tolerance.normalizedArea
    && normalizedRatios.area <= 1 + policy.tolerance.normalizedArea;
  const characterStatus = withinTolerance && !adjacentCoreOverlap ? "pass" : "fail";
  return {
    characterId: discovery.manifest.characterId,
    displayName: discovery.manifest.displayName,
    atlasId: discovery.atlas.atlasId,
    atlasPath: discovery.atlas.path,
    anchorPath: discovery.atlas.anchors.path,
    manifestPath: relativeFromRoot(discovery.root, discovery.manifestPath),
    cell: discovery.atlas.cell,
    grid: discovery.atlas.grid,
    inputDigests: {
      atlasSha256: measurements.atlasDigest,
      anchorsSha256: measurements.anchorDigest,
    },
    referenceFrame: {
      row: FRAME_ROW,
      column: FRAME_COLUMN,
      anchor: referenceFrame.anchor,
      visibleBounds: referenceFrame.visibleBounds,
    },
    measurement: {
      footToTopVisibleHeightPx: referenceFrame.footToTopVisibleHeightPx,
      footToTopCoreHeightPx: referenceFrame.footToTopCoreHeightPx,
      anchorCenteredCoreWidthPx: referenceFrame.anchorCenteredCoreWidthPx,
      anchorCenteredCoreAreaPx: referenceFrame.anchorCenteredCoreAreaPx,
      anchorCenteredCoreRobustAreaPx: referenceFrame.anchorCenteredCoreRobustAreaPx,
      trimmedCoreOccupancyPx: referenceFrame.trimmedCoreOccupancyPx,
    },
    differenceRatios: {
      height: round(ratios.height),
      visibleHeight: round(ratios.visibleHeight),
      width: round(ratios.width),
      area: round(ratios.area),
      opticalMass: round(opticalMassRatio),
    },
    normalizedRatios,
    recommendedRuntimeDisplayScale,
    actionFrameScales: frames.map((frame) => frame.appliedRuntimeDisplayScale),
    frames,
    approval: {
      status: discovery.manifest.characterId === policy.reference.characterId ? "accepted_reference" : "pending_visual_review",
      scope: "whole-character-family",
      provenance: "universal policy measurement from canonical idle frame",
    },
    qa: {
      status: characterStatus,
      footAnchorAligned: measurements.frames.every((frame) => Math.abs(frame.anchor.y - frame.measuredContact.y) <= policy.tolerance.anchorPx),
      adjacentCoreOverlap,
      allActionFramesUseSharedScale: new Set(frames.map((frame) => frame.appliedRuntimeDisplayScale)).size === 1,
      normalizedRatiosWithinTolerance: withinTolerance,
    },
    provenance: {
      generator: "scripts/generate_character_optical_sizes.mjs",
      algorithmVersion: ALGORITHM_VERSION,
      policyPath: POLICY_RELATIVE_PATH,
      canonicalReferenceFrame: { row: FRAME_ROW, column: FRAME_COLUMN },
      measurementMethod: "alpha visible-height evidence + anchor-centered core foot-to-top height/width + trimmed row occupancy area",
      excludedFromOpticalFormula: "pixels outside the universal anchor-centered core window, including side equipment and VFX outside the core body",
    },
  };
}

export async function buildOpticalSizeRegistry({ root = MODULE_ROOT, sourceRoot } = {}) {
  validatePolicy(OPTICAL_SIZE_POLICY);
  const discoveries = await discoverFormalActionAtlases({ root, sourceRoot });
  const measured = [];
  for (const discovery of discoveries) measured.push({ discovery, measurement: await loadDiscoveryMeasurement(discovery, OPTICAL_SIZE_POLICY) });
  const reference = measured.find(({ discovery }) => discovery.manifest.characterId === OPTICAL_SIZE_POLICY.reference.characterId && discovery.atlas.atlasId === OPTICAL_SIZE_POLICY.reference.atlasId);
  assert(reference, `canonical optical reference ${OPTICAL_SIZE_POLICY.reference.characterId}/${OPTICAL_SIZE_POLICY.reference.atlasId} is not discovered`);
  const referenceFrame = getFrameAt(reference.measurement.frames, FRAME_ROW, FRAME_COLUMN);
  assert(referenceFrame, "canonical optical reference idle frame is unavailable");
  const characters = measured
    .map(({ discovery, measurement }) => createProfile(discovery, measurement, referenceFrame, OPTICAL_SIZE_POLICY))
    .sort((first, second) => first.characterId.localeCompare(second.characterId));
  return {
    schemaVersion: "1.0.0",
    algorithmVersion: ALGORITHM_VERSION,
    policyPath: POLICY_RELATIVE_PATH,
    generatedBy: "scripts/generate_character_optical_sizes.mjs",
    publicProjection: {
      path: PUBLIC_REGISTRY_RELATIVE_PATH,
      sourcePath: REGISTRY_RELATIVE_PATH,
      purpose: "public review data; byte-identical generated projection",
    },
    reference: {
      characterId: OPTICAL_SIZE_POLICY.reference.characterId,
      atlasId: OPTICAL_SIZE_POLICY.reference.atlasId,
      runtimeDisplayScale: OPTICAL_SIZE_POLICY.reference.runtimeDisplayScale,
      role: "canonical optical reference",
    },
    policy: OPTICAL_SIZE_POLICY,
    characters,
    rosterStatus: characters.every((profile) => profile.qa.status === "pass") ? "pass" : "fail",
  };
}

async function atomicWrite(filePath, content) {
  const directory = path.dirname(filePath);
  await mkdir(directory, { recursive: true });
  const temporaryPath = path.join(directory, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`);
  await writeFile(temporaryPath, content);
  await rename(temporaryPath, filePath);
}

function getActionAtlas(manifest) {
  return manifest.atlases.find((atlas) => atlas.kind === "action");
}

export async function writeOpticalSizeRegistry({ root = MODULE_ROOT, sourceRoot } = {}) {
  await prepareFixtureRoot({ root, sourceRoot });
  const registry = await buildOpticalSizeRegistry({ root });
  const registryPath = path.join(root, REGISTRY_RELATIVE_PATH);
  const publicRegistryPath = path.join(root, PUBLIC_REGISTRY_RELATIVE_PATH);
  const registryContent = canonicalJson(registry);
  await atomicWrite(registryPath, registryContent);
  await atomicWrite(publicRegistryPath, registryContent);
  const registryDigest = sha256(registryContent);
  const discoveries = await discoverFormalActionAtlases({ root });
  for (const discovery of discoveries) {
    const profile = registry.characters.find((candidate) => candidate.characterId === discovery.manifest.characterId);
    assert(profile, `generated profile missing for ${discovery.manifest.characterId}`);
    const actionAtlas = getActionAtlas(discovery.manifest);
    actionAtlas.runtimeDisplayScale = profile.recommendedRuntimeDisplayScale;
    actionAtlas.opticalSizeProfile = {
      registryPath: REGISTRY_RELATIVE_PATH,
      profileId: profile.characterId,
      algorithmVersion: ALGORITHM_VERSION,
      registryDigest,
    };
    await atomicWrite(discovery.manifestPath, canonicalJson(discovery.manifest));
  }
  return registry;
}

export async function checkOpticalSizeRegistry({ root = MODULE_ROOT } = {}) {
  const registryPath = path.join(root, REGISTRY_RELATIVE_PATH);
  const publicRegistryPath = path.join(root, PUBLIC_REGISTRY_RELATIVE_PATH);
  assert(await isFile(registryPath), `generated optical registry is missing: ${REGISTRY_RELATIVE_PATH}`);
  assert(await isFile(publicRegistryPath), `public optical registry projection is missing: ${PUBLIC_REGISTRY_RELATIVE_PATH}`);
  const registryContent = await readFile(registryPath);
  const publicRegistryContent = await readFile(publicRegistryPath);
  assert(publicRegistryContent.equals(registryContent), `public optical registry projection is stale: ${PUBLIC_REGISTRY_RELATIVE_PATH}`);
  const existing = await readJson(registryPath, "generated optical registry");
  const expected = await buildOpticalSizeRegistry({ root });
  assert(JSON.stringify(existing) === JSON.stringify(expected), "generated optical registry is stale; run --write");
  const registryDigest = sha256(registryContent);
  assert(existing.publicProjection?.path === PUBLIC_REGISTRY_RELATIVE_PATH, "public optical registry projection path is stale");
  assert(existing.publicProjection?.sourcePath === REGISTRY_RELATIVE_PATH, "public optical registry projection source is stale");
  const discoveries = await discoverFormalActionAtlases({ root });
  for (const discovery of discoveries) {
    const profile = existing.characters.find((candidate) => candidate.characterId === discovery.manifest.characterId);
    assert(profile, `generated optical profile is missing for ${discovery.manifest.characterId}`);
    const actionAtlas = getActionAtlas(discovery.manifest);
    assert(actionAtlas.runtimeDisplayScale === profile.recommendedRuntimeDisplayScale, `${discovery.manifest.characterId} manifest runtimeDisplayScale does not match generated profile`);
    const source = actionAtlas.opticalSizeProfile;
    assert(source && source.registryPath === REGISTRY_RELATIVE_PATH, `${discovery.manifest.characterId} optical profile source is missing`);
    assert(source.profileId === profile.characterId && source.algorithmVersion === ALGORITHM_VERSION, `${discovery.manifest.characterId} optical profile source metadata is stale`);
    assert(source.registryDigest === registryDigest, `${discovery.manifest.characterId} optical profile registry digest is stale`);
  }
  return { status: "pass", characters: existing.characters.length, registryDigest, publicProjectionPath: PUBLIC_REGISTRY_RELATIVE_PATH };
}

function printResult(result) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const rootIndex = process.argv.indexOf("--root");
  const root = rootIndex >= 0 ? path.resolve(process.argv[rootIndex + 1]) : MODULE_ROOT;
  if (args.has("--write")) {
    const registry = await writeOpticalSizeRegistry({ root });
    printResult({ mode: "write", registryPath: path.join(root, REGISTRY_RELATIVE_PATH), publicProjectionPath: path.join(root, PUBLIC_REGISTRY_RELATIVE_PATH), rosterStatus: registry.rosterStatus, characters: registry.characters.map((profile) => ({ characterId: profile.characterId, recommendedRuntimeDisplayScale: profile.recommendedRuntimeDisplayScale })) });
    return;
  }
  const result = await checkOpticalSizeRegistry({ root });
  printResult({ mode: "check", ...result });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("generate_character_optical_sizes.mjs")) {
  main().catch((error) => {
    process.stderr.write(`character optical size check failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
