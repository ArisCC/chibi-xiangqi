import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";

const contract = JSON.parse(await readFile("character-assets/contracts/directional-attack-v1.json", "utf8"));
const expectedIds = [
  "red-commander", "red-advisor", "red-elephant", "red-horse", "red-chariot", "red-cannon", "red-pawn",
  "black-commander", "black-advisor", "black-elephant", "black-horse", "black-chariot", "black-cannon", "black-pawn",
].sort();

test("all fourteen roles declare complete directional attack atlases", async () => {
  assert.equal(contract.status, "runtime");
  assert.deepEqual(contract.characters.map((entry) => entry.characterId).sort(), expectedIds);
  for (const entry of contract.characters) {
    assert.deepEqual(entry.sequence, ["wind-up", "strike", "impact", "recovery"]);
    assert.equal(entry.cellSize, 512, `${entry.characterId} enlarged effect-safe cells`);
    assert.deepEqual(entry.orientationContract.directionalRows, { down: 0, up: 1, left: 2, right: 3 });
    assert.equal(entry.orientationContract.verticalRepresentation, "directional-row");
    assert.equal(entry.frames.length, 16);
    const metadata = await sharp(`public${entry.atlasPath}`).metadata();
    assert.equal(metadata.width, entry.cellSize * 4, `${entry.characterId} width`);
    assert.equal(metadata.height, entry.cellSize * 4, `${entry.characterId} height`);
    assert.equal(metadata.channels, 4, `${entry.characterId} RGBA`);
  }
});

test("every directional attack frame is distinct, grounded and safely inside its cell", async () => {
  for (const entry of contract.characters) {
    const atlas = sharp(`public${entry.atlasPath}`).ensureAlpha();
    const { data, info } = await atlas.raw().toBuffer({ resolveWithObject: true });
    const signatures = new Set();
    for (const frame of entry.frames) {
      const xs = [];
      const ys = [];
      let hash = 2166136261;
      for (let y = 0; y < entry.cellSize; y += 1) {
        for (let x = 0; x < entry.cellSize; x += 1) {
          const offset = (((frame.row * entry.cellSize + y) * info.width) + frame.column * entry.cellSize + x) * info.channels;
          const alpha = data[offset + 3];
          if (alpha > 8) {
            xs.push(x);
            ys.push(y);
          }
          hash ^= data[offset] ^ data[offset + 1] ^ data[offset + 2] ^ alpha;
          hash = Math.imul(hash, 16777619);
        }
      }
      assert.ok(xs.length > 500, `${entry.characterId}/${frame.row}/${frame.column} nonempty`);
      assert.ok(Math.min(...xs) >= 2 && Math.max(...xs) <= entry.cellSize - 3, `${entry.characterId}/${frame.row}/${frame.column} horizontal padding`);
      assert.ok(Math.min(...ys) >= 2 && Math.max(...ys) <= entry.cellSize - 3, `${entry.characterId}/${frame.row}/${frame.column} vertical padding`);
      assert.ok(Math.abs(frame.anchor.y - 496) <= 1, `${entry.characterId}/${frame.row}/${frame.column} grounded`);
      const bodyHeightRatio = frame.bodyBounds.height / entry.referenceBodyHeight;
      assert.ok(bodyHeightRatio >= 0.9 && bodyHeightRatio <= 1.1, `${entry.characterId}/${frame.row}/${frame.column} body-size continuity ${bodyHeightRatio.toFixed(2)}`);
      signatures.add(hash >>> 0);
    }
    assert.ok(signatures.size >= 12, `${entry.characterId} frames must not collapse into repeated poses`);
  }
});
