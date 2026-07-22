import blackAdvisor from "../../character-assets/manifests/black-advisor.json";
import blackCannon from "../../character-assets/manifests/black-cannon.json";
import blackChariot from "../../character-assets/manifests/black-chariot.json";
import blackCommander from "../../character-assets/manifests/black-commander.json";
import blackElephant from "../../character-assets/manifests/black-elephant.json";
import blackHorse from "../../character-assets/manifests/black-horse.json";
import blackPawn from "../../character-assets/manifests/black-pawn.json";
import redAdvisor from "../../character-assets/manifests/red-advisor.json";
import redCannon from "../../character-assets/manifests/red-cannon.json";
import redChariot from "../../character-assets/manifests/red-chariot.json";
import redCommander from "../../character-assets/manifests/red-commander.json";
import redElephant from "../../character-assets/manifests/red-elephant.json";
import redHorse from "../../character-assets/manifests/red-horse.json";
import redPawn from "../../character-assets/manifests/red-pawn.json";
import opticalProfiles from "../../character-assets/size-profiles/optical-size-profiles-v1.json";
import { getManifestOrientationContract } from "../domain/directionRenderContract.js";

type Manifest = {
  characterId: string;
  displayName: string;
  atlases: Array<{ kind: string; path: string }>;
  orientationContract?: Record<string, Record<string, unknown>>;
  roster?: { nativeFacing?: string; directionalCapabilities?: { fullyDirectional?: boolean } };
};
type Frame = { row: number; column: number; anchor: { x: number; y: number } };

export type RuntimeRole = {
  characterId: string;
  displayName: string;
  atlasPath: string;
  scale: number;
  frames: Frame[];
  actionContract: Record<string, unknown>;
};

const MANIFESTS = [
  blackAdvisor, blackCannon, blackChariot, blackCommander, blackElephant, blackHorse, blackPawn,
  redAdvisor, redCannon, redChariot, redCommander, redElephant, redHorse, redPawn,
] as readonly Manifest[];

const PROFILE_BY_ID = new Map(opticalProfiles.characters.map((profile) => [profile.characterId, profile]));
const MANIFEST_BY_ID = new Map(MANIFESTS.map((manifest) => [manifest.characterId, manifest]));

const ROLE_BY_ENGINE_TYPE: Record<string, string> = {
  general: "commander",
  advisor: "advisor",
  elephant: "elephant",
  horse: "horse",
  rook: "chariot",
  cannon: "cannon",
  soldier: "pawn",
};

function publicPath(path: string) {
  return `/${path.replace(/^public\//, "")}`;
}

function buildRole(characterId: string): RuntimeRole {
  const manifest = MANIFEST_BY_ID.get(characterId);
  const profile = PROFILE_BY_ID.get(characterId);
  if (!manifest || !profile) throw new Error(`Missing formal runtime roster entry: ${characterId}`);
  const atlas = manifest.atlases.find((entry) => entry.kind === "action");
  if (!atlas) throw new Error(`Missing action atlas for ${characterId}`);
  return {
    characterId,
    displayName: manifest.displayName,
    atlasPath: publicPath(atlas.path),
    scale: profile.recommendedRuntimeDisplayScale,
    frames: profile.frames.map((frame) => ({ row: frame.row, column: frame.column, anchor: frame.anchor })),
    actionContract: getManifestOrientationContract(manifest, "action") as Record<string, unknown>,
  };
}

export const ROSTER_RUNTIME: Record<string, RuntimeRole> = Object.fromEntries(
  MANIFESTS.map((manifest) => [manifest.characterId, buildRole(manifest.characterId)]),
);

export function characterIdForPiece(side: "red" | "black", type: string) {
  const role = ROLE_BY_ENGINE_TYPE[type];
  if (!role) throw new Error(`No formal roster role for engine piece type: ${type}`);
  return `${side}-${role}`;
}

export function roleForPiece(side: "red" | "black", type: string) {
  return ROSTER_RUNTIME[characterIdForPiece(side, type)];
}
