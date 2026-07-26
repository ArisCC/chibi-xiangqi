import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const roles = [
  "red-advisor", "red-elephant", "red-horse", "red-chariot", "red-pawn",
  "black-commander", "black-advisor", "black-elephant", "black-horse",
  "black-chariot", "black-cannon",
];

const inputRoot = "output/concepts/action-sheets/processed-v1";
const publicRoot = "public/reviews/generated/action-sheets-v1";
const contractPath = "app/components/actionSheetReviewOverrides.json";
const targetVisibleHeightCells = 1.23;
const cellSize = 384;

await mkdir(publicRoot, { recursive: true });

const characters = [];
for (const characterId of roles) {
  const input = `${inputRoot}/${characterId}.png`;
  const report = JSON.parse(await readFile(`${input}.json`, "utf8"));
  const output = `${publicRoot}/${characterId}.png`;
  await copyFile(input, output);

  const idleVisibleHeight = report.frames[0][0].bbox.height;
  const runtimeDisplayScale = targetVisibleHeightCells * cellSize / idleVisibleHeight;
  const frames = report.frames.flatMap((rowFrames, row) => rowFrames.map((frame, column) => ({
    row,
    column,
    anchor: frame.anchor,
  })));
  characters.push({
    characterId,
    atlasPath: `/reviews/generated/action-sheets-v1/${characterId}.png`,
    sourceReport: `${input}.json`,
    targetVisibleHeightCells,
    idleVisibleHeight,
    runtimeDisplayScale,
    frames,
    actionContract: {
      nativeFacing: "left",
      horizontalMirror: "anchor-centered",
      verticalRepresentation: "front-facing",
      rearEffectVector: "opposite-target",
    },
    verticalFallbackPhase: "idle",
    status: "local-review-only",
  });
}

const contract = {
  schemaVersion: "1.0.0",
  status: "local-review-only",
  preservesFormalCharacters: ["red-commander", "red-cannon", "black-pawn"],
  targetVisibleHeightCells,
  characters,
};
await mkdir(path.dirname(contractPath), { recursive: true });
await writeFile(contractPath, `${JSON.stringify(contract, null, 2)}\n`);
console.log(JSON.stringify({ contractPath, publicRoot, characters: characters.length }));
