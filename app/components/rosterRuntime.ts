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
import blackAdvisorDirectionalAnchors from "../../character-assets/anchors/black-advisor-directional-walk-provisional-v1.json";
import blackCannonDirectionalAnchors from "../../character-assets/anchors/black-cannon-directional-walk-provisional-v1.json";
import blackChariotDirectionalAnchors from "../../character-assets/anchors/black-chariot-directional-walk-provisional-v1.json";
import blackCommanderDirectionalAnchors from "../../character-assets/anchors/black-commander-directional-walk-provisional-v1.json";
import blackElephantDirectionalAnchors from "../../character-assets/anchors/black-elephant-directional-walk-provisional-v1.json";
import blackHorseDirectionalAnchors from "../../character-assets/anchors/black-horse-directional-walk-provisional-v1.json";
import blackPawnDirectionalAnchors from "../../character-assets/anchors/black-pawn-directional-walk-v1.json";
import redAdvisorDirectionalAnchors from "../../character-assets/anchors/red-advisor-directional-walk-provisional-v1.json";
import redCannonDirectionalAnchors from "../../character-assets/anchors/red-cannon-directional-walk-provisional-v1.json";
import redChariotDirectionalAnchors from "../../character-assets/anchors/red-chariot-directional-walk-provisional-v1.json";
import redCommanderDirectionalAnchors from "../../character-assets/anchors/red-commander-directional-walk-v1.json";
import redElephantDirectionalAnchors from "../../character-assets/anchors/red-elephant-directional-walk-provisional-v1.json";
import redHorseDirectionalAnchors from "../../character-assets/anchors/red-horse-directional-walk-provisional-v1.json";
import redPawnDirectionalAnchors from "../../character-assets/anchors/red-pawn-directional-walk-provisional-v1.json";
import opticalProfiles from "../../character-assets/size-profiles/optical-size-profiles-v1.json";
import directionalAttacks from "../../character-assets/contracts/directional-attack-v1.json";
import actionSheetReviewOverrides from "./actionSheetReviewOverrides.json";
import { getManifestOrientationContract } from "../domain/directionRenderContract.js";
import { framesFromAnchorDocument } from "../domain/runtimeRenderContract.js";

type Manifest = {
  characterId: string;
  displayName: string;
  atlases: Array<{ kind: string; path: string }>;
  orientationContract?: Record<string, Record<string, unknown>>;
  roster?: { nativeFacing?: string; directionalCapabilities?: { fullyDirectional?: boolean } };
};
type Frame = { row: number; column: number; anchor: { x: number; y: number } };
type RuntimeAtlas = {
  path: string;
  cellSize?: number;
  frames: Frame[];
  orientationContract: Record<string, unknown>;
  verticalFallbackPhase?: "idle";
};

export type RuntimeRole = {
  characterId: string;
  displayName: string;
  atlasPath: string;
  scale: number;
  frames: Frame[];
  actionContract: Record<string, unknown>;
  atlases: { action: RuntimeAtlas; walk: RuntimeAtlas; attack: RuntimeAtlas };
  reviewActionSheet?: boolean;
};

const MANIFESTS = [
  blackAdvisor, blackCannon, blackChariot, blackCommander, blackElephant, blackHorse, blackPawn,
  redAdvisor, redCannon, redChariot, redCommander, redElephant, redHorse, redPawn,
] as readonly Manifest[];

const PROFILE_BY_ID = new Map(opticalProfiles.characters.map((profile) => [profile.characterId, profile]));
const MANIFEST_BY_ID = new Map(MANIFESTS.map((manifest) => [manifest.characterId, manifest]));
const REVIEW_OVERRIDE_BY_ID = new Map(
  actionSheetReviewOverrides.characters.map((entry) => [entry.characterId, entry]),
);
const DIRECTIONAL_ATTACK_BY_ID = new Map(
  directionalAttacks.characters.map((entry) => [entry.characterId, entry]),
);
const DIRECTIONAL_ANCHORS_BY_ID = new Map<string, unknown>([
  ["black-advisor", blackAdvisorDirectionalAnchors],
  ["black-cannon", blackCannonDirectionalAnchors],
  ["black-chariot", blackChariotDirectionalAnchors],
  ["black-commander", blackCommanderDirectionalAnchors],
  ["black-elephant", blackElephantDirectionalAnchors],
  ["black-horse", blackHorseDirectionalAnchors],
  ["black-pawn", blackPawnDirectionalAnchors],
  ["red-advisor", redAdvisorDirectionalAnchors],
  ["red-cannon", redCannonDirectionalAnchors],
  ["red-chariot", redChariotDirectionalAnchors],
  ["red-commander", redCommanderDirectionalAnchors],
  ["red-elephant", redElephantDirectionalAnchors],
  ["red-horse", redHorseDirectionalAnchors],
  ["red-pawn", redPawnDirectionalAnchors],
]);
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
  const directionalAtlas = manifest.atlases.find((entry) => entry.kind === "directional_walk");
  const directionalAnchors = DIRECTIONAL_ANCHORS_BY_ID.get(characterId);
  if (!atlas || !directionalAtlas || !directionalAnchors) throw new Error(`Missing runtime atlas contract for ${characterId}`);
  const reviewOverride = REVIEW_OVERRIDE_BY_ID.get(characterId);
  const directionalAttack = DIRECTIONAL_ATTACK_BY_ID.get(characterId);
  if (!directionalAttack) throw new Error(`Missing directional attack contract for ${characterId}`);
  const attackAtlas: RuntimeAtlas = {
    path: `${directionalAttack.atlasPath}?contract=${directionalAttacks.contractId}`,
    cellSize: directionalAttack.cellSize,
    frames: directionalAttack.frames,
    orientationContract: directionalAttack.orientationContract,
  };
  if (reviewOverride) {
    const frames = reviewOverride.frames.map((frame) => ({
      row: frame.row,
      column: frame.column,
      anchor: { x: frame.anchor.x, y: frame.anchor.y },
    }));
    const actionAtlas: RuntimeAtlas = {
      path: reviewOverride.atlasPath,
      frames,
      orientationContract: reviewOverride.actionContract,
    };
    return {
      characterId,
      displayName: manifest.displayName,
      atlasPath: reviewOverride.atlasPath,
      scale: reviewOverride.runtimeDisplayScale,
      frames,
      actionContract: reviewOverride.actionContract,
      atlases: {
        action: actionAtlas,
        walk: { ...actionAtlas, verticalFallbackPhase: "idle" },
        attack: attackAtlas,
      },
      reviewActionSheet: true,
    };
  }
  const actionFrames = profile.frames.map((frame) => ({ row: frame.row, column: frame.column, anchor: frame.anchor }));
  const actionContract = getManifestOrientationContract(manifest, "action") as Record<string, unknown>;
  const walkContract = getManifestOrientationContract(manifest, "walk") as Record<string, unknown>;
  const walkFrames = framesFromAnchorDocument(directionalAnchors);
  const actionRuntimeAtlas: RuntimeAtlas = {
    path: publicPath(atlas.path),
    frames: actionFrames,
    orientationContract: actionContract,
  };
  const walkRuntimeAtlas: RuntimeAtlas = {
    path: publicPath(directionalAtlas.path),
    frames: walkFrames,
    orientationContract: walkContract,
  };
  return {
    characterId,
    displayName: manifest.displayName,
    atlasPath: actionRuntimeAtlas.path,
    scale: profile.recommendedRuntimeDisplayScale,
    frames: actionFrames,
    actionContract,
    atlases: { action: actionRuntimeAtlas, walk: walkRuntimeAtlas, attack: attackAtlas },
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
