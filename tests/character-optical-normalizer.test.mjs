import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";

import {
  OPTICAL_SIZE_POLICY,
  buildOpticalSizeRegistry,
  checkOpticalSizeRegistry,
  writeOpticalSizeRegistry,
} from "../scripts/generate_character_optical_sizes.mjs";

const root = path.resolve(new URL("..", import.meta.url).pathname);
const canonicalRegistryPath = "character-assets/size-profiles/optical-size-profiles-v1.json";
const publicProjectionPath = "public/reviews/generated/optical-size-profiles-v1.json";

function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

async function createFixtureRoot() {
  const fixtureRoot = await mkdtemp(path.join(os.tmpdir(), "optical-normalizer-fixture-"));
  await mkdir(path.join(fixtureRoot, "character-assets"), { recursive: true });
  await cp(path.join(root, "character-assets"), path.join(fixtureRoot, "character-assets"), { recursive: true });
  await cp(path.join(root, "public"), path.join(fixtureRoot, "public"), { recursive: true });
  return fixtureRoot;
}

test("generates a deterministic roster registry from the formal action manifests", async () => {
  const first = await buildOpticalSizeRegistry({ root });
  const second = await buildOpticalSizeRegistry({ root });

  assert.deepEqual(first, second);
  assert.equal(first.schemaVersion, "1.0.0");
  assert.equal(first.algorithmVersion, "optical-normalizer-v1");
  assert.equal(first.reference.characterId, "black-pawn");
  assert.equal(first.reference.runtimeDisplayScale, 1.34);
  assert.deepEqual(
    first.characters.map((profile) => profile.characterId),
    ["black-pawn", "red-cannon", "red-commander"],
  );

  const cannon = first.characters.find((profile) => profile.characterId === "red-cannon");
  assert.ok(cannon);
  assert.ok(Math.abs(cannon.recommendedRuntimeDisplayScale - 1.28) <= 0.015);
  assert.equal(cannon.actionFrameScales.length, 16);
  assert.equal(new Set(cannon.actionFrameScales).size, 1);
});

test("publishes a byte-identical generated registry at the public review data seam", async () => {
  const canonical = await readFile(path.join(root, canonicalRegistryPath));
  const projection = await readFile(path.join(root, publicProjectionPath));
  const registry = JSON.parse(canonical.toString("utf8"));

  assert.equal(projection.equals(canonical), true);
  assert.equal(sha256(projection), sha256(canonical));
  assert.deepEqual(registry.publicProjection, {
    path: publicProjectionPath,
    sourcePath: canonicalRegistryPath,
    purpose: "public review data; byte-identical generated projection",
  });
});

test("discovers a new formal character through the manifest contract", async () => {
  const fixtureRoot = await createFixtureRoot();
  try {
    const manifestPath = path.join(fixtureRoot, "character-assets/manifests/black-pawn.json");
    const anchorPath = path.join(fixtureRoot, "character-assets/anchors/black-pawn-actions-v1.json");
    const fixtureManifest = JSON.parse(await readFile(manifestPath, "utf8"));
    fixtureManifest.characterId = "fixture-hero";
    fixtureManifest.displayName = "Fixture Hero";
    fixtureManifest.version = "fixture-1.0.0";
    fixtureManifest.atlases = fixtureManifest.atlases.filter((atlas) => atlas.kind === "action").map((atlas) => ({
      ...atlas,
      atlasId: "fixture-hero-actions-v1",
      anchors: { ...atlas.anchors, path: "character-assets/anchors/fixture-hero-actions-v1.json" },
    }));
    const fixtureAnchor = JSON.parse(await readFile(anchorPath, "utf8"));
    fixtureAnchor.atlasId = "fixture-hero-actions-v1";
    await writeFile(path.join(fixtureRoot, "character-assets/manifests/fixture-hero.json"), `${JSON.stringify(fixtureManifest, null, 2)}\n`);
    await writeFile(path.join(fixtureRoot, "character-assets/anchors/fixture-hero-actions-v1.json"), `${JSON.stringify(fixtureAnchor, null, 2)}\n`);
    await writeOpticalSizeRegistry({ root: fixtureRoot });
    const registry = JSON.parse(await readFile(path.join(fixtureRoot, "character-assets/size-profiles/optical-size-profiles-v1.json"), "utf8"));
    assert.ok(registry.characters.some((profile) => profile.characterId === "fixture-hero"));
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
});

test("fails closed for missing or malformed anchors", async () => {
  const fixtureRoot = await createFixtureRoot();
  try {
    await rm(path.join(fixtureRoot, "character-assets/anchors/black-pawn-actions-v1.json"));
    await assert.rejects(
      buildOpticalSizeRegistry({ root: fixtureRoot }),
      /anchor/i,
    );
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
});

test("check mode catches stale PNG, stale anchors, and hand-edited manifest scale", async () => {
  const first = await buildOpticalSizeRegistry({ root });
  assert.equal(first.policy, OPTICAL_SIZE_POLICY);
  await checkOpticalSizeRegistry({ root });

  const fixtureRoot = await createFixtureRoot();
  try {
    await writeOpticalSizeRegistry({ root: fixtureRoot });
    const registryPath = path.join(fixtureRoot, "character-assets/size-profiles/optical-size-profiles-v1.json");
    const projectionPath = path.join(fixtureRoot, publicProjectionPath);
    const registry = JSON.parse(await readFile(registryPath, "utf8"));
    const staleProjection = JSON.parse(await readFile(projectionPath, "utf8"));
    staleProjection.rosterStatus = "fail";
    await writeFile(projectionPath, `${JSON.stringify(staleProjection, null, 2)}\n`);
    await assert.rejects(checkOpticalSizeRegistry({ root: fixtureRoot }), /public.*projection.*stale/i);
    await writeOpticalSizeRegistry({ root: fixtureRoot });

    const cannon = registry.characters.find((profile) => profile.characterId === "red-cannon");
    const manifestPath = path.join(fixtureRoot, "character-assets/manifests/red-cannon.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.atlases.find((atlas) => atlas.kind === "action").runtimeDisplayScale += 0.1;
    await import("node:fs/promises").then(({ writeFile }) => writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`));
    await assert.rejects(checkOpticalSizeRegistry({ root: fixtureRoot }), /runtimeDisplayScale|manifest/i);

    manifest.atlases.find((atlas) => atlas.kind === "action").runtimeDisplayScale = cannon.recommendedRuntimeDisplayScale;
    await import("node:fs/promises").then(({ writeFile }) => writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`));
    const atlasPath = path.join(fixtureRoot, "public/characters/red-cannon-fullbody-actions-v1.png");
    const rewrittenAtlasPath = `${atlasPath}.tmp.png`;
    await sharp(atlasPath).png({ compressionLevel: 0 }).toFile(rewrittenAtlasPath);
    await rename(rewrittenAtlasPath, atlasPath);
    await assert.rejects(checkOpticalSizeRegistry({ root: fixtureRoot }), /stale|registry|digest/i);
    await writeOpticalSizeRegistry({ root: fixtureRoot });
    const anchorPath = path.join(fixtureRoot, "character-assets/anchors/red-cannon-actions-v1.json");
    const anchor = JSON.parse(await readFile(anchorPath, "utf8"));
    anchor.frames["0"][0].x += 1;
    await import("node:fs/promises").then(({ writeFile }) => writeFile(anchorPath, `${JSON.stringify(anchor, null, 2)}\n`));
    await assert.rejects(checkOpticalSizeRegistry({ root: fixtureRoot }), /digest|anchor|stale/i);
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
});

test("the universal policy has no character-specific override table", async () => {
  const registry = await buildOpticalSizeRegistry({ root });
  assert.equal(Object.hasOwn(registry.policy, "characterOverrides"), false);
  const generatorSource = await readFile(path.join(root, "scripts/generate_character_optical_sizes.mjs"), "utf8");
  assert.doesNotMatch(generatorSource, /red-cannon|black-pawn|red-commander/);
});

test("the generated profiles expose adjacent-core and foot-anchor QA", async () => {
  const registry = await buildOpticalSizeRegistry({ root });
  for (const profile of registry.characters) {
    assert.equal(profile.actionFrameScales.length, 16);
    assert.equal(profile.qa.footAnchorAligned, true, profile.characterId);
    assert.equal(profile.qa.adjacentCoreOverlap, false, profile.characterId);
    assert.ok(["accepted_reference", "pending_visual_review"].includes(profile.approval.status));
  }
});
