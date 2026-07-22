#!/usr/bin/env python3
"""Fail-closed validation for the complete 14-character runtime roster."""

from __future__ import annotations

import hashlib
import json
import struct
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SHARED_VALIDATOR = Path("/Users/l.e.o./leo-knowledge/agent-skills/chibi-xiangqi-character-factory/scripts/validate_character_assets.py")
ACCEPTED_HASHES = ROOT / "character-assets/contracts/accepted-asset-hashes-v1.json"
OPTICAL_REGISTRY = ROOT / "character-assets/size-profiles/optical-size-profiles-v1.json"

EXPECTED = {
    ("red", "commander"): ("紅帥", "commander", "red-commander"),
    ("red", "advisor"): ("紅仕", "advisor", "red-advisor"),
    ("red", "elephant"): ("紅相", "elephant", "red-elephant"),
    ("red", "horse"): ("紅馬", "horse", "red-horse"),
    ("red", "chariot"): ("紅車", "chariot", "red-chariot"),
    ("red", "cannon"): ("紅炮", "cannon", "red-cannon"),
    ("red", "pawn"): ("紅兵", "pawn", "red-pawn"),
    ("black", "commander"): ("黑將", "commander", "black-commander"),
    ("black", "advisor"): ("黑士", "advisor", "black-advisor"),
    ("black", "elephant"): ("黑象", "elephant", "black-elephant"),
    ("black", "horse"): ("黑馬", "horse", "black-horse"),
    ("black", "chariot"): ("黑車", "chariot", "black-chariot"),
    ("black", "cannon"): ("黑砲", "cannon", "black-cannon"),
    ("black", "pawn"): ("黑卒", "pawn", "black-pawn"),
}
ACTION_ROWS = ["idle", "walk", "attack", "defeat"]
DIRECTION_ROWS = ["down", "up", "left", "right"]


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_json(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise AssertionError(f"cannot read JSON {path}: {exc}") from exc


def png_header(path: Path) -> tuple[int, int, int, int]:
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
        raise AssertionError(f"{path} is not a PNG with IHDR")
    width, height, depth, color_type, _compression, _filtering, interlace = struct.unpack(">IIBBBBB", data[16:29])
    return width, height, depth, color_type, interlace


def run_shared_validator() -> None:
    command = [sys.executable, str(SHARED_VALIDATOR), "--root", str(ROOT), "--manifest-dir", "character-assets/manifests"]
    result = subprocess.run(command, cwd=ROOT, text=True, capture_output=True)
    output = (result.stdout + result.stderr).strip()
    if output:
        print(output)
    if result.returncode != 0:
        raise AssertionError("shared atlas/anchor validator failed")


def validate_direction_contract() -> None:
    contract = read_json(ROOT / "character-assets/contracts/direction-contract-v1.json")
    assert contract.get("contractId") == "direction-contract-v1", "shared direction contract id is missing"
    directions = contract.get("directions")
    assert [item.get("id") for item in directions] == DIRECTION_ROWS, "direction rows must be ordered down/up/left/right"
    expected_vectors = [(0, 1, 0, False), (0, -1, 1, False), (-1, 0, 2, False), (1, 0, 3, True)]
    for item, (dx, dy, row, mirror) in zip(directions, expected_vectors):
        assert (item.get("dx"), item.get("dy"), item.get("row"), item.get("mirrorX")) == (dx, dy, row, mirror), f"direction contract mismatch: {item}"
    assert contract.get("actionRows") == {"idle": 0, "walk": 1, "attack": 2, "defeat": 3}, "shared action row contract changed"


def validate_accepted_hashes() -> None:
    snapshot = read_json(ACCEPTED_HASHES)
    assert snapshot.get("status") == "accepted-inputs-immutable", "accepted hash snapshot must be immutable"
    entries = snapshot.get("files")
    assert isinstance(entries, list) and entries, "accepted hash snapshot is empty"
    for entry in entries:
        path = ROOT / entry["path"]
        assert path.is_file(), f"accepted asset disappeared: {entry['path']}"
        actual = sha256(path)
        assert actual == entry["sha256"], f"accepted asset hash changed: {entry['path']} expected {entry['sha256']} got {actual}"


def validate_manifest_contracts() -> None:
    manifest_root = ROOT / "character-assets/manifests"
    manifests = [read_json(path) for path in sorted(manifest_root.glob("*.json"))]
    assert len(manifests) == len(EXPECTED), f"expected {len(EXPECTED)} formal manifests, got {len(manifests)}"
    seen: set[tuple[str, str]] = set()
    for manifest in manifests:
        key = (manifest.get("faction"), manifest.get("roster", {}).get("role"))
        assert key in EXPECTED, f"unexpected roster side/role {key}"
        expected_display, expected_piece_type, expected_id = EXPECTED[key]
        assert manifest.get("characterId") == expected_id, f"roster key {key} points to wrong character id"
        assert manifest.get("displayName") == expected_display, f"{expected_id} display name is stale"
        assert manifest.get("pieceType") == expected_piece_type, f"{expected_id} piece type is stale"
        assert key not in seen, f"duplicate roster role {key}"
        seen.add(key)
        roster = manifest.get("roster")
        assert roster and roster.get("side") == manifest["faction"], f"{expected_id} side contract missing"
        assert roster.get("actionRows") == ACTION_ROWS, f"{expected_id} action rows are incomplete"
        capabilities = roster.get("directionalCapabilities")
        assert capabilities and capabilities.get("contract") == "character-assets/contracts/direction-contract-v1.json", f"{expected_id} direction resolver contract missing"
        supported = capabilities.get("supportedDirections")
        fallback = capabilities.get("fallbackDirections")
        assert supported and set(supported).issubset(set(DIRECTION_ROWS)), f"{expected_id} supported facing is invalid"
        assert set(fallback).issubset(set(DIRECTION_ROWS)) and not set(supported) & set(fallback), f"{expected_id} facing fallback overlaps native capability"
        if capabilities.get("fullyDirectional"):
            assert set(supported) == set(DIRECTION_ROWS), f"{expected_id} claims full directional art without all four native rows"
        size_input = manifest.get("sizeContract", {}).get("opticalSizeInput")
        assert size_input and size_input.get("policyPath") and size_input.get("referenceCharacterId") == "black-pawn", f"{expected_id} optical-size input missing"
        atlases = manifest.get("atlases")
        assert isinstance(atlases, list) and {atlas.get("kind") for atlas in atlases} == {"action", "directional_walk"}, f"{expected_id} must declare action and directional atlases"
        for atlas in atlases:
            assert atlas.get("nativeFacing") == roster.get("nativeFacing"), f"{expected_id} atlas nativeFacing missing"
            assert atlas.get("directionalCapabilities") == capabilities, f"{expected_id} atlas facing capability diverges from manifest"
            source = atlas.get("source")
            assert source and source.get("frames"), f"{expected_id}/{atlas.get('atlasId')} source atlas/frames metadata missing"
            assert [frame.get("row") for frame in source["frames"]] == list(range(4)), f"{expected_id}/{atlas.get('atlasId')} source frames incomplete"
            atlas_path = ROOT / atlas["path"]
            assert atlas_path.is_file(), f"{expected_id} atlas file missing: {atlas['path']}"
            assert png_header(atlas_path) == (1536, 1536, 8, 6, 0), f"{expected_id} atlas is not 1536 RGBA non-interlaced"
            anchor_path = ROOT / atlas["anchors"]["path"]
            anchor = read_json(anchor_path)
            for row in anchor["frames"].values():
                assert all(frame.get("semantic") == "foot-contact" for frame in row), f"{expected_id}/{atlas['atlasId']} has a non-semantic anchor"
            if atlas.get("kind") == "action":
                assert [entry.get("name") for entry in atlas.get("rowContract", [])] == ACTION_ROWS, f"{expected_id} action rows missing"
                optical = atlas.get("opticalSizeProfile")
                assert optical and optical.get("profileId") == expected_id, f"{expected_id} optical profile link missing"
                assert isinstance(atlas.get("runtimeDisplayScale"), (int, float)) and atlas["runtimeDisplayScale"] > 0, f"{expected_id} runtime scale missing"
            else:
                row_names = [entry.get("name") for entry in atlas.get("rowContract", [])]
                if atlas.get("orientationContract", {}).get("notFourDirectionAtlas"):
                    assert row_names == ACTION_ROWS, f"{expected_id} provisional directional alias must expose action rows"
                else:
                    assert row_names == DIRECTION_ROWS, f"{expected_id} directional rows missing"
    assert seen == set(EXPECTED), f"roster is missing roles: {sorted(set(EXPECTED) - seen)}"


def validate_optical_registry() -> None:
    registry = read_json(OPTICAL_REGISTRY)
    assert registry.get("rosterStatus") == "pass", "optical registry rosterStatus is not pass"
    profiles = registry.get("characters")
    assert {profile.get("characterId") for profile in profiles} == {value[2] for value in EXPECTED.values()}, "optical registry does not cover the full roster"
    digest = sha256(OPTICAL_REGISTRY)
    for profile in profiles:
        assert profile.get("qa", {}).get("status") == "pass", f"optical profile failed QA: {profile.get('characterId')}"
        manifest = read_json(ROOT / profile["manifestPath"])
        action = next(atlas for atlas in manifest["atlases"] if atlas["kind"] == "action")
        assert action.get("runtimeDisplayScale") == profile.get("recommendedRuntimeDisplayScale"), f"{profile['characterId']} runtime scale is stale"
        assert action.get("opticalSizeProfile", {}).get("registryDigest") == digest, f"{profile['characterId']} registry digest is stale"
        assert len(profile.get("frames", [])) == 16 and len(set(profile.get("actionFrameScales", []))) == 1, f"{profile['characterId']} action frame scale contract is incomplete"


def main() -> int:
    run_shared_validator()
    validate_direction_contract()
    validate_accepted_hashes()
    validate_manifest_contracts()
    validate_optical_registry()
    print(f"FULL ROSTER PASS: {len(EXPECTED)}/14 roles; accepted hashes preserved; direction/action/anchor/scale contracts valid")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (AssertionError, KeyError, TypeError) as exc:
        print(f"FULL ROSTER FAIL: {exc}", file=sys.stderr)
        raise SystemExit(1)
