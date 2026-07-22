import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { resolveDirectionRender } from "../app/domain/directionRenderContract.js";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname);
const directions = {
  left: { from: { x: 4, y: 5 }, to: { x: 3, y: 5 } },
  right: { from: { x: 4, y: 5 }, to: { x: 5, y: 5 } },
  up: { from: { x: 4, y: 5 }, to: { x: 4, y: 4 } },
  down: { from: { x: 4, y: 5 }, to: { x: 4, y: 6 } },
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const names = (await readdir(path.join(ROOT, "character-assets/manifests"))).filter((name) => name.endsWith(".json")).sort();
assert(names.length > 0, "direction gate found no character manifests");
for (const name of names) {
  const manifest = JSON.parse(await readFile(path.join(ROOT, "character-assets/manifests", name), "utf8"));
  const contract = manifest.orientationContract;
  assert(contract?.action?.nativeFacing, `${name}: orientationContract.action.nativeFacing is required`);
  assert(contract.action.horizontalMirror === "anchor-centered", `${name}: action mirror must be anchor-centered`);
  assert(["rotate-native-facing", "front-facing", "unsupported"].includes(contract.action.verticalRepresentation), `${name}: action verticalRepresentation is invalid`);
  assert(contract.action.rearEffectVector === "opposite-target", `${name}: action rearEffectVector must be opposite-target`);
  assert(contract.walk?.nativeFacing, `${name}: orientationContract.walk.nativeFacing is required`);
  assert(contract.walk.horizontalMirror === "anchor-centered", `${name}: walk mirror must be anchor-centered`);
  assert(contract.walk.verticalRepresentation, `${name}: walk verticalRepresentation is required`);

  for (const [direction, command] of Object.entries(directions)) {
    const action = resolveDirectionRender(command, contract.action);
    assert(action.anchorMode === "foot-contact", `${name} ${direction}: action anchor mode must be foot-contact`);
    assert(action.rearVector.x === -((command.to.x - command.from.x)) && action.rearVector.y === -((command.to.y - command.from.y)), `${name} ${direction}: rear vector must oppose target`);
    if (direction === "left" || direction === "right") assert(action.supported && action.mirrorX === (direction === "right"), `${name} ${direction}: horizontal facing contract failed`);
  }
}

console.log(`direction_render_contract_gate=pass manifests=${names.length} directions=4`);
