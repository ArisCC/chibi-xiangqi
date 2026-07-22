import opticalSizeRegistry from "../../character-assets/size-profiles/optical-size-profiles-v1.json";

const registry = opticalSizeRegistry;

export function requireOpticalCharacterProfile(characterId) {
  const profile = registry.characters.find((candidate) => candidate.characterId === characterId);
  if (!profile) throw new Error(`Generated optical size profile is required for ${characterId}`);
  if (!Number.isFinite(profile.recommendedRuntimeDisplayScale) || profile.recommendedRuntimeDisplayScale <= 0) {
    throw new Error(`Generated optical size profile has an invalid runtime scale for ${characterId}`);
  }
  if (profile.qa?.status === "fail" || profile.qa?.allActionFramesUseSharedScale !== true) {
    throw new Error(`Generated optical size profile failed QA for ${characterId}`);
  }
  return profile;
}

export function getOpticalAtlasUrl(profile) {
  if (!profile?.atlasPath?.startsWith("public/")) throw new Error("Generated optical atlas path must be under public/");
  return `/${profile.atlasPath.slice("public/".length)}`;
}

export function getOpticalFrame(profile, row, column) {
  const frame = profile.frames.find((candidate) => candidate.row === row && candidate.column === column);
  if (!frame) throw new Error(`Generated optical frame is missing for ${profile.characterId} row ${row} column ${column}`);
  return frame;
}

export const BLACK_PAWN_OPTICAL_PROFILE = requireOpticalCharacterProfile("black-pawn");
export const RED_CANNON_OPTICAL_PROFILE = requireOpticalCharacterProfile("red-cannon");
export const RED_COMMANDER_OPTICAL_PROFILE = requireOpticalCharacterProfile("red-commander");
