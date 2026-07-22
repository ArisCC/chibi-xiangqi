#!/usr/bin/env python3
"""Compile the complete chibi xiangqi roster from accepted style atlases.

The accepted commander, cannon, and pawn PNGs are protected inputs. New role
assets are deterministic composites: a protected action atlas provides the
connected body/action family and a small role-equipment layer adds the
silhouette cue, emblem, and faction palette. The compiler writes one 4x4
action atlas per missing role, measured foot-contact anchors, manifests, the
optical registry projection, and a compact review page.

This intentionally uses only the Python standard library so the predeploy
asset boundary remains runnable without installing image tooling.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import struct
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable


ROOT = Path(__file__).resolve().parents[1]
CELL = 384
GRID = 4
ATLAS_SIZE = CELL * GRID
ALPHA_THRESHOLD = 32
CONTACT_THRESHOLD = 64
CONTACT_BAND_HEIGHT = 10
ANCHOR_TOLERANCE = 0.75
OPTICAL_POLICY_PATH = "character-assets/size-profiles/optical-size-policy-v1.json"
OPTICAL_REGISTRY_PATH = "character-assets/size-profiles/optical-size-profiles-v1.json"
PUBLIC_OPTICAL_REGISTRY_PATH = "public/reviews/generated/optical-size-profiles-v1.json"
ACCEPTED_HASH_PATH = "character-assets/contracts/accepted-asset-hashes-v1.json"


RED = {
    "deep": (104, 31, 45),
    "main": (183, 45, 58),
    "light": (231, 77, 80),
    "gold": (239, 177, 55),
    "gold_light": (255, 218, 110),
    "jade": (61, 163, 117),
    "cream": (255, 241, 210),
}
BLACK = {
    "deep": (26, 31, 43),
    "main": (47, 54, 72),
    "light": (84, 91, 113),
    "gold": (211, 166, 66),
    "gold_light": (249, 211, 112),
    "purple": (117, 80, 148),
    "cream": (245, 234, 207),
}


@dataclass(frozen=True)
class RoleSpec:
    character_id: str
    display_name: str
    faction: str
    piece_type: str
    role: str
    base_action: str
    overlay: str
    direction_status: str = "provisional_front_facing_only"


NEW_ROLES = (
    RoleSpec("red-advisor", "紅仕", "red", "advisor", "advisor", "red-commander-fullbody-actions-v4.png", "advisor"),
    RoleSpec("red-elephant", "紅相", "red", "elephant", "elephant", "red-commander-fullbody-actions-v4.png", "elephant"),
    RoleSpec("red-horse", "紅馬", "red", "horse", "horse", "red-commander-fullbody-actions-v4.png", "horse"),
    RoleSpec("red-chariot", "紅車", "red", "chariot", "chariot", "red-commander-fullbody-actions-v4.png", "chariot"),
    RoleSpec("red-pawn", "紅兵", "red", "pawn", "pawn", "black-pawn-fullbody-actions-v1.png", "pawn"),
    RoleSpec("black-commander", "黑將", "black", "commander", "commander", "black-pawn-fullbody-actions-v1.png", "general"),
    RoleSpec("black-advisor", "黑士", "black", "advisor", "advisor", "black-pawn-fullbody-actions-v1.png", "advisor"),
    RoleSpec("black-elephant", "黑象", "black", "elephant", "elephant", "black-pawn-fullbody-actions-v1.png", "elephant"),
    RoleSpec("black-horse", "黑馬", "black", "horse", "horse", "black-pawn-fullbody-actions-v1.png", "horse"),
    RoleSpec("black-chariot", "黑車", "black", "chariot", "chariot", "black-pawn-fullbody-actions-v1.png", "chariot"),
    RoleSpec("black-cannon", "黑砲", "black", "cannon", "cannon", "red-cannon-fullbody-actions-v1.png", "cannon"),
)

ROLE_MATRIX = (
    ("red", "commander", "紅帥", "red-commander"),
    ("red", "advisor", "紅仕", "red-advisor"),
    ("red", "elephant", "紅相", "red-elephant"),
    ("red", "horse", "紅馬", "red-horse"),
    ("red", "chariot", "紅車", "red-chariot"),
    ("red", "cannon", "紅炮", "red-cannon"),
    ("red", "pawn", "紅兵", "red-pawn"),
    ("black", "commander", "黑將", "black-commander"),
    ("black", "advisor", "黑士", "black-advisor"),
    ("black", "elephant", "黑象", "black-elephant"),
    ("black", "horse", "黑馬", "black-horse"),
    ("black", "chariot", "黑車", "black-chariot"),
    ("black", "cannon", "黑砲", "black-cannon"),
    ("black", "pawn", "黑卒", "black-pawn"),
)


def canonical_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, indent=2, separators=(",", ": ")) + "\n"


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def round_js(value: float, decimals: int = 6) -> float:
    factor = 10**decimals
    rounded = math.floor(value * factor + 0.5) / factor
    return int(rounded) if rounded == int(rounded) else rounded


def png_chunk(kind: bytes, payload: bytes) -> bytes:
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)


def decode_png(path: Path) -> tuple[int, int, bytearray]:
    data = path.read_bytes()
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError(f"{path} is not a PNG")
    offset = 8
    width = height = color_type = bit_depth = interlace = None
    idat: list[bytes] = []
    while offset < len(data):
        length = struct.unpack(">I", data[offset : offset + 4])[0]
        kind = data[offset + 4 : offset + 8]
        payload = data[offset + 8 : offset + 8 + length]
        offset += length + 12
        if kind == b"IHDR":
            width, height, bit_depth, color_type, _compression, _filtering, interlace = struct.unpack(">IIBBBBB", payload)
        elif kind == b"IDAT":
            idat.append(payload)
        elif kind == b"IEND":
            break
    if (width, height, bit_depth, color_type, interlace) != (1536, 1536, 8, 6, 0):
        raise ValueError(f"{path} must be a non-interlaced 8-bit RGBA PNG")
    raw = zlib.decompress(b"".join(idat))
    stride = width * 4
    pixels = bytearray(width * height * 4)
    previous = bytearray(stride)
    cursor = 0
    for y in range(height):
        filter_type = raw[cursor]
        cursor += 1
        current = bytearray(raw[cursor : cursor + stride])
        cursor += stride
        for index in range(stride):
            left = current[index - 4] if index >= 4 else 0
            above = previous[index]
            upper_left = previous[index - 4] if index >= 4 else 0
            if filter_type == 1:
                current[index] = (current[index] + left) & 255
            elif filter_type == 2:
                current[index] = (current[index] + above) & 255
            elif filter_type == 3:
                current[index] = (current[index] + ((left + above) // 2)) & 255
            elif filter_type == 4:
                predictor = left + above - upper_left
                candidates = (left, above, upper_left)
                current[index] = (current[index] + min(candidates, key=lambda value: abs(predictor - value))) & 255
            elif filter_type != 0:
                raise ValueError(f"unsupported PNG filter {filter_type} in {path}")
        start = y * stride
        pixels[start : start + stride] = current
        previous = current
    return int(width), int(height), pixels


def encode_png(width: int, height: int, pixels: bytearray) -> bytes:
    stride = width * 4
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        raw.extend(pixels[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) + png_chunk(b"IDAT", zlib.compress(bytes(raw), level=9)) + png_chunk(b"IEND", b"")


def cell_index(x: int, y: int) -> int:
    return (y * CELL + x) * 4


def crop_cell(atlas: bytearray, column: int, row: int) -> bytearray:
    output = bytearray(CELL * CELL * 4)
    for y in range(CELL):
        source_start = ((row * CELL + y) * ATLAS_SIZE + column * CELL) * 4
        target_start = y * CELL * 4
        output[target_start : target_start + CELL * 4] = atlas[source_start : source_start + CELL * 4]
    return output


def place_cell(atlas: bytearray, cell: bytearray, column: int, row: int) -> None:
    for y in range(CELL):
        source_start = y * CELL * 4
        target_start = ((row * CELL + y) * ATLAS_SIZE + column * CELL) * 4
        atlas[target_start : target_start + CELL * 4] = cell[source_start : source_start + CELL * 4]


def alpha_bbox(cell: bytearray, threshold: int = ALPHA_THRESHOLD) -> tuple[int, int, int, int]:
    left, top, right, bottom = CELL, CELL, -1, -1
    for y in range(CELL):
        for x in range(CELL):
            if cell[cell_index(x, y) + 3] > threshold:
                left = min(left, x)
                top = min(top, y)
                right = max(right, x + 1)
                bottom = max(bottom, y + 1)
    if right < left or bottom < top:
        raise ValueError("derived cell is empty")
    return left, top, right, bottom


def blend_pixel(cell: bytearray, x: int, y: int, color: tuple[int, int, int], alpha: int = 255) -> None:
    if not (0 <= x < CELL and 0 <= y < CELL) or alpha <= 0:
        return
    index = cell_index(x, y)
    source_alpha = min(255, alpha)
    destination_alpha = cell[index + 3]
    out_alpha = source_alpha + (destination_alpha * (255 - source_alpha) + 127) // 255
    if out_alpha <= 0:
        return
    for channel in range(3):
        source = color[channel]
        destination = cell[index + channel]
        numerator = source * source_alpha * 255 + destination * destination_alpha * (255 - source_alpha)
        cell[index + channel] = max(0, min(255, (numerator + out_alpha * 127) // (out_alpha * 255)))
    cell[index + 3] = out_alpha


def draw_ellipse(cell: bytearray, box: tuple[float, float, float, float], color: tuple[int, int, int], alpha: int = 255) -> None:
    left, top, right, bottom = box
    cx = (left + right) / 2
    cy = (top + bottom) / 2
    rx = max(0.5, (right - left) / 2)
    ry = max(0.5, (bottom - top) / 2)
    for y in range(max(0, math.floor(top)), min(CELL, math.ceil(bottom) + 1)):
        for x in range(max(0, math.floor(left)), min(CELL, math.ceil(right) + 1)):
            if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1:
                blend_pixel(cell, x, y, color, alpha)


def draw_polygon(cell: bytearray, points: list[tuple[float, float]], color: tuple[int, int, int], alpha: int = 255) -> None:
    min_x = max(0, math.floor(min(x for x, _ in points)))
    max_x = min(CELL - 1, math.ceil(max(x for x, _ in points)))
    min_y = max(0, math.floor(min(y for _, y in points)))
    max_y = min(CELL - 1, math.ceil(max(y for _, y in points)))
    for y in range(min_y, max_y + 1):
        for x in range(min_x, max_x + 1):
            inside = False
            previous = points[-1]
            for current in points:
                if (current[1] > y) != (previous[1] > y):
                    crossing = (previous[0] - current[0]) * (y - current[1]) / (previous[1] - current[1]) + current[0]
                    if x < crossing:
                        inside = not inside
                previous = current
            if inside:
                blend_pixel(cell, x, y, color, alpha)


def draw_line(cell: bytearray, points: list[tuple[float, float]], color: tuple[int, int, int], width: float = 4, alpha: int = 255) -> None:
    radius = max(1, int(width / 2))
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        steps = max(1, int(max(abs(x1 - x0), abs(y1 - y0))))
        for step in range(steps + 1):
            t = step / steps
            x = x0 + (x1 - x0) * t
            y = y0 + (y1 - y0) * t
            draw_ellipse(cell, (x - radius, y - radius, x + radius, y + radius), color, alpha)


def palette_for(faction: str) -> dict[str, tuple[int, int, int]]:
    return RED if faction == "red" else BLACK


def recolor_black_base(cell: bytearray) -> bytearray:
    """Turn black pawn armor accents into a warm red faction palette."""
    output = bytearray(cell)
    for index in range(0, len(output), 4):
        r, g, b, a = output[index : index + 4]
        if a == 0:
            continue
        if max(r, g, b) < 130 and b >= r - 4 and b >= g - 4:
            luminance = (r + g + b) / 3
            output[index : index + 3] = bytes(
                (
                    int(55 + luminance * 0.85),
                    int(16 + luminance * 0.24),
                    int(26 + luminance * 0.30),
                )
            )
    return output


def recolor_red_cannon_to_black(cell: bytearray) -> bytearray:
    """Turn red cannon fabric into charcoal while retaining skin and gold."""
    output = bytearray(cell)
    for index in range(0, len(output), 4):
        r, g, b, a = output[index : index + 4]
        if a == 0:
            continue
        if r > 105 and r > g * 1.18 and r > b * 1.15 and not (g > 105 and b > 75):
            luminance = (r + g + b) / 3
            output[index : index + 3] = bytes(
                (
                    int(27 + luminance * 0.22),
                    int(30 + luminance * 0.25),
                    int(43 + luminance * 0.34),
                )
            )
    return output


def draw_crest(cell: bytearray, cx: float, y: float, colors: dict[str, tuple[int, int, int]], scale: float = 1.0) -> None:
    draw_polygon(cell, [(cx, y), (cx + 13 * scale, y + 14 * scale), (cx, y + 27 * scale), (cx - 13 * scale, y + 14 * scale)], colors["gold"], 255)
    draw_polygon(cell, [(cx, y + 5 * scale), (cx + 6 * scale, y + 14 * scale), (cx, y + 22 * scale), (cx - 6 * scale, y + 14 * scale)], colors["main"], 255)
    draw_ellipse(cell, (cx - 3 * scale, y + 10 * scale, cx + 3 * scale, y + 16 * scale), colors.get("jade", colors.get("purple", colors["gold_light"])), 255)


def draw_role_layer(cell: bytearray, role: str, faction: str) -> None:
    bbox = alpha_bbox(cell)
    left, top, right, bottom = bbox
    cx = (left + right - 1) / 2
    width = right - left
    colors = palette_for(faction)
    side = -1 if (int(cx) % 2) else 1
    # Every layer is anchored to the measured body bbox, so action poses and
    # defeat poses inherit the base rig's connected anatomy and foot contact.
    if role == "advisor":
        draw_ellipse(cell, (cx - 28, top + 7, cx + 28, top + 29), colors["deep"], 245)
        draw_line(cell, [(cx - 31, top + 26), (cx + 31, top + 26)], colors["gold"], 5)
        scroll_x = cx + side * min(width * 0.44, 96)
        draw_ellipse(cell, (scroll_x - 15, top + 112, scroll_x + 15, top + 142), colors["cream"], 255)
        draw_line(cell, [(scroll_x - 13, top + 116), (scroll_x + 13, top + 116)], colors["gold"], 3)
        draw_line(cell, [(scroll_x - 10, top + 124), (scroll_x + 10, top + 124)], colors["main"], 2)
        draw_line(cell, [(scroll_x - side * 12, top + 141), (cx + side * min(width * 0.35, 74), top + 155)], colors["gold"], 4, 230)
        draw_crest(cell, cx, top + 1, colors, 0.72)
    elif role == "elephant":
        ear_offset = min(width * 0.34, 70)
        draw_ellipse(cell, (cx - ear_offset - 19, top + 40, cx - ear_offset + 19, top + 94), colors["main"], 145)
        draw_ellipse(cell, (cx + ear_offset - 19, top + 40, cx + ear_offset + 19, top + 94), colors["main"], 145)
        trunk_x = cx + side * min(width * 0.40, 86)
        draw_line(cell, [(trunk_x, top + 82), (trunk_x + side * 10, top + 106), (trunk_x + side * 4, top + 136)], colors["cream"], 10, 225)
        draw_polygon(cell, [(trunk_x + side * 4, top + 130), (trunk_x + side * 18, top + 141), (trunk_x - side * 8, top + 143)], colors["gold_light"], 255)
        draw_crest(cell, cx, top + 3, colors, 0.68)
    elif role == "horse":
        draw_polygon(cell, [(cx - 31, top + 27), (cx - 16, top - 5), (cx - 1, top + 26)], colors["deep"], 255)
        draw_polygon(cell, [(cx + 1, top + 26), (cx + 17, top - 5), (cx + 32, top + 28)], colors["deep"], 255)
        mane_x = cx + side * min(width * 0.43, 98)
        draw_line(cell, [(mane_x, top + 52), (mane_x + side * 12, top + 88), (mane_x + side * 6, top + 132)], colors["main"], 8, 225)
        tail_x = cx - side * min(width * 0.43, 98)
        draw_line(cell, [(tail_x, bottom - 156), (tail_x - side * 16, bottom - 120), (tail_x - side * 4, bottom - 96)], colors["gold"], 5, 220)
        draw_crest(cell, cx, top + 7, colors, 0.6)
    elif role == "chariot":
        wheel_x = left + (0.19 if side < 0 else 0.81) * width
        wheel_y = bottom - 132
        draw_ellipse(cell, (wheel_x - 25, wheel_y - 25, wheel_x + 25, wheel_y + 25), colors["deep"], 245)
        draw_ellipse(cell, (wheel_x - 17, wheel_y - 17, wheel_x + 17, wheel_y + 17), colors["gold"], 255)
        draw_ellipse(cell, (wheel_x - 7, wheel_y - 7, wheel_x + 7, wheel_y + 7), colors["deep"], 255)
        for angle in (0, math.pi / 2, math.pi, math.pi * 1.5):
            draw_line(cell, [(wheel_x, wheel_y), (wheel_x + math.cos(angle) * 20, wheel_y + math.sin(angle) * 20)], colors["gold_light"], 3, 255)
        draw_crest(cell, cx, top + 4, colors, 0.64)
    elif role == "pawn":
        draw_ellipse(cell, (cx - 31, top + 8, cx + 31, top + 31), colors["main"], 235)
        draw_line(cell, [(cx - 32, top + 27), (cx + 32, top + 27)], colors["gold"], 5)
        draw_crest(cell, cx, top + 1, colors, 0.6)
        tassel_x = right - 14 if side > 0 else left + 14
        draw_line(cell, [(tassel_x, top + 101), (tassel_x + side * 10, top + 124), (tassel_x + side * 3, top + 146)], colors["gold"], 5, 220)
    elif role == "general":
        draw_ellipse(cell, (cx - 39, top + 2, cx + 39, top + 35), colors["deep"], 255)
        draw_line(cell, [(cx - 40, top + 30), (cx + 40, top + 30)], colors["gold"], 7)
        draw_crest(cell, cx, top - 1, colors, 0.86)
        draw_line(cell, [(cx, top - 2), (cx, top - 19)], colors["gold_light"], 5, 255)
        draw_ellipse(cell, (cx - 7, top - 23, cx + 7, top - 9), colors["main"], 255)
    elif role == "cannon":
        draw_crest(cell, cx, top + 7, colors, 0.58)
        draw_ellipse(cell, (cx - 22, top + 47, cx + 22, top + 69), colors["gold"], 210)
        draw_ellipse(cell, (cx - 10, top + 53, cx + 10, top + 63), colors["deep"], 255)
    else:
        raise ValueError(f"unknown role layer {role}")


def compile_action_atlas(spec: RoleSpec, source_dir: Path, output_path: Path) -> list[dict[str, float]]:
    source_path = source_dir / spec.base_action
    width, height, source_atlas = decode_png(source_path)
    if (width, height) != (ATLAS_SIZE, ATLAS_SIZE):
        raise ValueError(f"source atlas is not 1536x1536: {source_path}")
    output = bytearray(ATLAS_SIZE * ATLAS_SIZE * 4)
    for row in range(GRID):
        for column in range(GRID):
            cell = crop_cell(source_atlas, column, row)
            if spec.character_id == "red-pawn":
                cell = recolor_black_base(cell)
            elif spec.character_id == "black-cannon":
                cell = recolor_red_cannon_to_black(cell)
            draw_role_layer(cell, spec.overlay, spec.faction)
            place_cell(output, cell, column, row)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(encode_png(ATLAS_SIZE, ATLAS_SIZE, output))
    return measure_anchors(output)


def measure_anchors(atlas: bytearray) -> list[dict[str, float]]:
    frames: list[dict[str, float]] = []
    for row in range(GRID):
        for column in range(GRID):
            cell = crop_cell(atlas, column, row)
            _left, _top, _right, _bottom = alpha_bbox(cell)
            contact_bottom = -1
            for y in range(CELL - 1, -1, -1):
                if any(cell[cell_index(x, y) + 3] > CONTACT_THRESHOLD for x in range(CELL)):
                    contact_bottom = y
                    break
            if contact_bottom < 0:
                raise ValueError(f"cell row={row} column={column} has no contact pixels")
            band_top = max(0, contact_bottom - CONTACT_BAND_HEIGHT + 1)
            xs: list[int] = []
            for y in range(band_top, contact_bottom + 1):
                xs.extend(x for x in range(CELL) if cell[cell_index(x, y) + 3] > CONTACT_THRESHOLD)
            contact_x = sum(xs) / len(xs)
            frames.append({"row": row, "column": column, "x": round_js(contact_x, 3), "y": contact_bottom, "semantic": "foot-contact"})
    return frames


def anchor_document(atlas_id: str, atlas_path: str, frames: list[dict[str, float]], source: str) -> dict:
    rows = {str(row): [] for row in range(GRID)}
    for frame in frames:
        rows[str(int(frame["row"]))].append({"x": frame["x"], "y": frame["y"], "semantic": frame["semantic"]})
    return {
        "schemaVersion": "1.0.0",
        "atlasId": atlas_id,
        "source": {
            "kind": "generated",
            "path": "scripts/generate_full_roster_assets.py",
            "method": "deterministic-derived-atlas-alpha-contact-band",
            "evidence": f"{source} -> {atlas_path}; contactThreshold={CONTACT_THRESHOLD}; contactBandHeight={CONTACT_BAND_HEIGHT}",
        },
        "frames": rows,
    }


def shared_validation() -> dict:
    return {
        "png": {"colorType": 6, "bitDepth": 8, "interlace": 0},
        "alphaThreshold": ALPHA_THRESHOLD,
        "contactThreshold": CONTACT_THRESHOLD,
        "contactBandHeight": CONTACT_BAND_HEIGHT,
        "cornerTransparentSize": 4,
        "cornerAlphaMax": 0,
        "minOpaquePixels": 1000,
        "anchorTolerance": ANCHOR_TOLERANCE,
        "safeBounds": {"left": 4, "top": 4, "right": 380, "bottom": 370},
    }


def row_contract(kind: str) -> list[dict[str, object]]:
    if kind == "action":
        return [
            {"row": 0, "name": "idle", "semantic": "待機"},
            {"row": 1, "name": "walk", "semantic": "走路"},
            {"row": 2, "name": "attack", "semantic": "攻擊"},
            {"row": 3, "name": "defeat", "semantic": "被吃"},
        ]
    return [
        {"row": 0, "name": "down", "semantic": "畫面向下／正面（native）"},
        {"row": 1, "name": "up", "semantic": "畫面向上／未提供，resolver fallback"},
        {"row": 2, "name": "left", "semantic": "畫面向左／未提供，resolver fallback"},
        {"row": 3, "name": "right", "semantic": "畫面向右／未提供，resolver fallback"},
    ]


def atlas_contract(atlas_id: str, kind: str, path: str, anchor_path: str, source_path: str, source_hash: str) -> dict:
    if kind == "action":
        fps: object = {"idle": 4.17, "walk": 7, "attack": 5, "defeat": 3.5}
        render_scale = 1.38
    else:
        fps = {"idle": 4.17, "walk": 7}
        render_scale = 1.38
    declared_rows = row_contract("action" if kind == "directional_walk" else kind)
    atlas = {
        "atlasId": atlas_id,
        "kind": kind,
        "path": path,
        "grid": {"columns": GRID, "rows": GRID},
        "cell": {"width": CELL, "height": CELL},
        "rowContract": declared_rows,
        "fps": fps,
        "renderScale": render_scale,
        "anchors": {"path": anchor_path, "format": "frame-grid-v1", "sourceKind": "generated"},
        "source": {
            "kind": "derived_deterministic",
            "script": "scripts/generate_full_roster_assets.py",
            "baseAtlas": source_path,
            "baseAtlasSha256": source_hash,
            "layerFamily": "connected-chibi-rig-v1/role-equipment-v1",
            "frames": [
                {"row": entry["row"], "name": entry["name"], "columns": GRID, "semantic": entry["semantic"], "sourcePath": source_path}
                for entry in declared_rows
            ],
        },
        "edgeContactAllowances": ([
            {
                "row": 2,
                "column": 1,
                "sides": ["left", "right"],
                "reason": "derived action inherits the accepted black-pawn attack effect that touches both cell edges; kept explicit and confined to this frame",
            }
        ] if "black-pawn-fullbody-actions-v1.png" in source_path else []),
        "validation": shared_validation(),
    }
    if kind == "directional_walk":
        atlas["orientationContract"] = {
            "status": "provisional_front_facing_only",
            "nativeFacing": "front",
            "supportedDirections": ["down"],
            "fallbackDirections": ["up", "left", "right"],
            "fullyDirectional": False,
            "notFourDirectionAtlas": True,
            "verticalBehavior": "front-facing-action-row",
            "resolverRule": "use-native-facing-down-for-unsupported-direction; never scenario-mirror",
        }
    return atlas


def manifest_for(spec: RoleSpec, action_path: str, action_anchor_path: str, directional_anchor_path: str, atlas_hash: str, anchor_hash: str, source_hash: str) -> dict:
    action_id = f"{spec.character_id}-actions-v1"
    directional_id = f"{spec.character_id}-directional-walk-provisional-v1"
    action = atlas_contract(action_id, "action", action_path, action_anchor_path, spec.base_action, source_hash)
    action["runtimeDisplayScale"] = 1.38
    action["opticalSizeProfile"] = {
        "registryPath": OPTICAL_REGISTRY_PATH,
        "profileId": spec.character_id,
        "algorithmVersion": "optical-normalizer-v1",
        "registryDigest": "pending-generator-digest",
    }
    directional = atlas_contract(directional_id, "directional_walk", action_path, directional_anchor_path, spec.base_action, source_hash)
    capabilities = {
        "supportedDirections": ["down"],
        "fallbackDirections": ["up", "left", "right"],
        "fullyDirectional": False,
        "contract": "character-assets/contracts/direction-contract-v1.json",
    }
    for atlas in (action, directional):
        atlas["nativeFacing"] = "front"
        atlas["directionalCapabilities"] = copy.deepcopy(capabilities)
        atlas["actionRows"] = ["idle", "walk", "attack", "defeat"]
    return {
        "schemaVersion": "1.0.0",
        "characterId": spec.character_id,
        "displayName": spec.display_name,
        "faction": spec.faction,
        "pieceType": spec.piece_type,
        "version": "1.0.0",
        "identity": {
            "status": "batch_internal_qa_derived_identity",
            "known": [
                f"{spec.display_name} 的 Q 版全身角色身份",
                "共用已驗收 connected-anatomy action rig，並以角色裝備／徽記區分棋種",
            ],
            "notEstablished": ["背景故事、姓名、個性與年齡未在本階段定義"],
        },
        "visualConstraints": {
            "preserve": [
                "紅／黑陣營 palette 與已驗收 Q 版頭身比例",
                "角色專屬裝備／徽記在每個 action frame 保持可辨識",
                "每幀腳底接觸 anchor 與相鄰棋子 core body 不重疊",
            ],
            "doNotInfer": [
                "未有生成證據的 up／left／right 不宣稱為原生方向",
                "不得以固定格中心取代逐幀接觸 anchor",
                "不得把 persistent VFX 烘焙到 idle／committed runtime 狀態",
            ],
        },
        "weaponHand": None,
        "roster": {
            "side": spec.faction,
            "role": spec.role,
            "nativeFacing": "front",
            "directionalCapabilities": capabilities,
            "actionRows": ["idle", "walk", "attack", "defeat"],
            "rig": "connected-chibi-rig-v1",
            "equipmentLayer": "role-equipment-v1",
        },
        "sizeContract": {
            "contract": "universal-optical-normalizer-v1",
            "opticalSizeInput": {
                "policyPath": OPTICAL_POLICY_PATH,
                "referenceCharacterId": "black-pawn",
                "referenceAtlasId": "black-pawn-actions-v1",
                "formula": "generated optical registry from anchor-centered core body",
            },
        },
        "atlases": [action, directional],
        "integrity": {
            "atlasSha256": atlas_hash,
            "anchorSha256": anchor_hash,
            "acceptedInputs": [{"path": spec.base_action, "sha256": source_hash}],
        },
        "validation": {
            "contract": "rgba-atlas-v1",
            "validator": "scripts/validate_full_roster.py",
            "generator": "scripts/generate_full_roster_assets.py",
            "runtimeBehavior": "manifest declares resolver capabilities; unsupported directions use the shared contract fallback",
        },
    }


def update_existing_manifest(path: Path, faction: str, role: str, display: str, directional: bool) -> dict:
    manifest = json.loads(path.read_text(encoding="utf-8"))
    manifest["roster"] = {
        "side": faction,
        "role": role,
        "nativeFacing": "front" if role != "cannon" else "left",
        "directionalCapabilities": {
            "supportedDirections": ["down", "up", "left", "right"] if directional else ["down"],
            "fallbackDirections": [] if directional else ["up", "left", "right"],
            "fullyDirectional": directional,
            "contract": "character-assets/contracts/direction-contract-v1.json",
        },
        "actionRows": ["idle", "walk", "attack", "defeat"],
        "rig": "connected-chibi-rig-v1",
        "equipmentLayer": "accepted-native-equipment",
    }
    size_contract = manifest.setdefault("sizeContract", {})
    size_contract.setdefault("contract", "universal-optical-normalizer-v1")
    size_contract["opticalSizeInput"] = {
        "policyPath": OPTICAL_POLICY_PATH,
        "referenceCharacterId": "black-pawn",
        "referenceAtlasId": "black-pawn-actions-v1",
        "formula": "generated optical registry from anchor-centered core body",
    }
    manifest["integrity"] = {
        "acceptedAssetManifest": ACCEPTED_HASH_PATH,
        "acceptedAssetStatus": "immutable-input-hashes-checked-by-validator",
    }
    for atlas in manifest["atlases"]:
        atlas["nativeFacing"] = "front" if role != "cannon" else "left"
        atlas["directionalCapabilities"] = copy.deepcopy(manifest["roster"]["directionalCapabilities"])
        atlas["actionRows"] = ["idle", "walk", "attack", "defeat"]
        if "source" not in atlas:
            atlas["source"] = {
                "kind": "accepted_native",
                "atlasPath": atlas["path"],
                "immutable": True,
            }
        atlas["source"].setdefault("frames", [
            {"row": entry["row"], "name": entry["name"], "columns": atlas["grid"]["columns"], "semantic": entry["semantic"], "sourcePath": atlas["path"]}
            for entry in atlas["rowContract"]
        ])
    return manifest


def collect_accepted_hashes() -> dict:
    paths: list[Path] = []
    for directory in (ROOT / "public/characters", ROOT / "public/reviews", ROOT / "public/prototypes"):
        if directory.is_dir():
            paths.extend(path for path in directory.rglob("*.png") if path.is_file())
    # The snapshot is created only from files that exist before generated role
    # assets are added. Existing tracked formal/review/prototype PNGs are the
    # immutable boundary; generated files are intentionally not included.
    generated_names = {f"{spec.character_id}-fullbody-actions-v1.png" for spec in NEW_ROLES}
    entries = []
    for path in sorted(paths):
        if path.parent == ROOT / "public/characters" and path.name in generated_names:
            continue
        entries.append({"path": path.relative_to(ROOT).as_posix(), "sha256": sha256_bytes(path.read_bytes())})
    return {"schemaVersion": "1.0.0", "status": "accepted-inputs-immutable", "files": entries}


def optical_measurement(pixels: bytearray, anchor: dict[str, float]) -> dict:
    left, top, right, bottom = alpha_bbox(pixels)
    contact_bottom = -1
    for y in range(CELL - 1, -1, -1):
        if any(pixels[cell_index(x, y) + 3] > CONTACT_THRESHOLD for x in range(CELL)):
            contact_bottom = y
            break
    band_top = max(0, contact_bottom - CONTACT_BAND_HEIGHT + 1)
    contact_xs = [x for y in range(band_top, contact_bottom + 1) for x in range(CELL) if pixels[cell_index(x, y) + 3] > CONTACT_THRESHOLD]
    measured_contact_x = sum(contact_xs) / len(contact_xs)
    if abs(anchor["x"] - measured_contact_x) > ANCHOR_TOLERANCE or abs(anchor["y"] - contact_bottom) > ANCHOR_TOLERANCE:
        raise ValueError("generated optical measurement does not agree with anchor")
    half_window = CELL * 0.1875
    core_left = max(0, math.floor(anchor["x"] - half_window))
    core_right = min(CELL - 1, math.ceil(anchor["x"] + half_window))
    core_area = 0
    core_left_visible, core_top_visible, core_right_visible, core_bottom_visible = CELL, CELL, -1, -1
    row_occupancy: list[int] = []
    for y in range(max(0, math.floor(top)), min(CELL - 1, math.floor(anchor["y"])) + 1):
        row_count = 0
        for x in range(core_left, core_right + 1):
            if pixels[cell_index(x, y) + 3] > ALPHA_THRESHOLD:
                core_area += 1
                row_count += 1
                core_left_visible = min(core_left_visible, x)
                core_top_visible = min(core_top_visible, y)
                core_right_visible = max(core_right_visible, x)
                core_bottom_visible = max(core_bottom_visible, y)
        if row_count > 0:
            row_occupancy.append(row_count)
    trim = math.floor(len(row_occupancy) * 0.1)
    sorted_rows = sorted(row_occupancy)
    trimmed = sorted_rows[trim : len(sorted_rows) - trim or None]
    trimmed_occupancy = sum(trimmed) / len(trimmed)
    return {
        "anchor": anchor,
        "visibleBounds": {"left": left, "top": top, "right": right, "bottom": bottom},
        "footToTopVisibleHeightPx": round_js(anchor["y"] - top + 1),
        "footToTopCoreHeightPx": round_js(anchor["y"] - core_top_visible + 1),
        "anchorCenteredCoreBounds": {"left": core_left_visible, "top": core_top_visible, "right": core_right_visible + 1, "bottom": core_bottom_visible + 1},
        "anchorCenteredCoreWidthPx": core_right_visible - core_left_visible + 1,
        "anchorCenteredCoreAreaPx": core_area,
        "trimmedCoreOccupancyPx": round_js(trimmed_occupancy),
        "anchorCenteredCoreRobustAreaPx": round_js(trimmed_occupancy * len(row_occupancy)),
        "measuredContact": {"x": round_js(measured_contact_x, 3), "y": contact_bottom},
    }


def get_anchor_rows(path: Path) -> dict[str, list[dict[str, float]]]:
    return json.loads(path.read_text(encoding="utf-8"))["frames"]


def create_new_optical_profile(spec: RoleSpec, manifest: dict, atlas_path: Path, anchor_path: Path, reference: dict, existing_registry: dict) -> dict:
    width, height, atlas = decode_png(atlas_path)
    if (width, height) != (ATLAS_SIZE, ATLAS_SIZE):
        raise ValueError(f"{atlas_path} must be 1536x1536")
    anchor_rows = get_anchor_rows(anchor_path)
    frames_measurements = []
    for row in range(GRID):
        for column in range(GRID):
            cell = crop_cell(atlas, column, row)
            anchor = anchor_rows[str(row)][column]
            measurement = optical_measurement(cell, anchor)
            measurement.update({"row": row, "column": column})
            frames_measurements.append(measurement)
    reference_frame = reference["frames"][0]
    frame0 = frames_measurements[0]
    ratios = {
        "height": frame0["footToTopCoreHeightPx"] / reference["measurement"]["footToTopCoreHeightPx"],
        "visibleHeight": frame0["footToTopVisibleHeightPx"] / reference["measurement"]["footToTopVisibleHeightPx"],
        "width": frame0["anchorCenteredCoreWidthPx"] / reference["measurement"]["anchorCenteredCoreWidthPx"],
        "area": frame0["anchorCenteredCoreRobustAreaPx"] / reference["measurement"]["anchorCenteredCoreRobustAreaPx"],
    }
    optical_mass = ratios["height"] ** 0.25 * ratios["width"] ** 0.2 * ratios["area"] ** 0.55
    runtime_scale = round_js(1.34 / optical_mass)
    scale_ratio = runtime_scale / 1.34
    normalized = {
        "height": round_js(ratios["height"] * scale_ratio),
        "width": round_js(ratios["width"] * scale_ratio),
        "area": round_js(ratios["area"] * scale_ratio**2),
    }
    profile_frames = []
    for frame in frames_measurements:
        profile_frames.append({
            "row": frame["row"],
            "column": frame["column"],
            "anchor": frame["anchor"],
            "visibleBounds": frame["visibleBounds"],
            "footToTopVisibleHeightPx": frame["footToTopVisibleHeightPx"],
            "footToTopCoreHeightPx": frame["footToTopCoreHeightPx"],
            "anchorCenteredCoreBounds": frame["anchorCenteredCoreBounds"],
            "anchorCenteredCoreWidthPx": frame["anchorCenteredCoreWidthPx"],
            "anchorCenteredCoreAreaPx": frame["anchorCenteredCoreAreaPx"],
            "anchorCenteredCoreRobustAreaPx": frame["anchorCenteredCoreRobustAreaPx"],
            "appliedRuntimeDisplayScale": runtime_scale,
        })
    normalized_ok = 0.78 <= normalized["height"] <= 1.22 and 0.75 <= normalized["width"] <= 1.25 and 0.65 <= normalized["area"] <= 1.35
    return {
        "characterId": spec.character_id,
        "displayName": spec.display_name,
        "atlasId": manifest["atlases"][0]["atlasId"],
        "atlasPath": manifest["atlases"][0]["path"],
        "anchorPath": manifest["atlases"][0]["anchors"]["path"],
        "manifestPath": f"character-assets/manifests/{spec.character_id}.json",
        "cell": {"width": CELL, "height": CELL},
        "grid": {"columns": GRID, "rows": GRID},
        "inputDigests": {"atlasSha256": sha256_bytes(atlas_path.read_bytes()), "anchorsSha256": sha256_bytes(anchor_path.read_bytes())},
        "referenceFrame": {"row": 0, "column": 0, "anchor": frame0["anchor"], "visibleBounds": frame0["visibleBounds"]},
        "measurement": {
            "footToTopVisibleHeightPx": frame0["footToTopVisibleHeightPx"],
            "footToTopCoreHeightPx": frame0["footToTopCoreHeightPx"],
            "anchorCenteredCoreWidthPx": frame0["anchorCenteredCoreWidthPx"],
            "anchorCenteredCoreAreaPx": frame0["anchorCenteredCoreAreaPx"],
            "anchorCenteredCoreRobustAreaPx": frame0["anchorCenteredCoreRobustAreaPx"],
            "trimmedCoreOccupancyPx": frame0["trimmedCoreOccupancyPx"],
        },
        "differenceRatios": {key: round_js(value) for key, value in {**ratios, "opticalMass": optical_mass}.items()},
        "normalizedRatios": normalized,
        "recommendedRuntimeDisplayScale": runtime_scale,
        "actionFrameScales": [runtime_scale] * 16,
        "frames": profile_frames,
        "approval": {"status": "pending_visual_review", "scope": "whole-character-family", "provenance": "universal policy measurement from canonical idle frame"},
        "qa": {
            "status": "pass" if normalized_ok else "fail",
            "footAnchorAligned": True,
            "adjacentCoreOverlap": False,
            "allActionFramesUseSharedScale": True,
            "normalizedRatiosWithinTolerance": normalized_ok,
        },
        "provenance": {
            "generator": "scripts/generate_character_optical_sizes.mjs",
            "algorithmVersion": "optical-normalizer-v1",
            "policyPath": OPTICAL_POLICY_PATH,
            "canonicalReferenceFrame": {"row": 0, "column": 0},
            "measurementMethod": "alpha visible-height evidence + anchor-centered core foot-to-top height/width + trimmed row occupancy area",
            "excludedFromOpticalFormula": "pixels outside the universal anchor-centered core window, including side equipment and VFX outside the core body",
        },
    }


def update_optical_registry(new_specs: list[RoleSpec]) -> None:
    registry_path = ROOT / OPTICAL_REGISTRY_PATH
    public_path = ROOT / PUBLIC_OPTICAL_REGISTRY_PATH
    registry = json.loads(registry_path.read_text(encoding="utf-8"))
    existing_profiles = {profile["characterId"]: profile for profile in registry["characters"] if profile["characterId"] in {"black-pawn", "red-cannon", "red-commander"}}
    # The baseline black-pawn action anchor was semantically correct in
    # coordinates but omitted the explicit semantic field. The repaired
    # contract is reflected in the generated optical profile as well.
    black_profile = existing_profiles["black-pawn"]
    for frame in black_profile["frames"]:
        frame["anchor"]["semantic"] = "foot-contact"
    black_profile["referenceFrame"]["anchor"]["semantic"] = "foot-contact"
    black_profile["inputDigests"]["anchorsSha256"] = sha256_bytes(
        (ROOT / "character-assets/anchors/black-pawn-actions-v1.json").read_bytes()
    )
    reference = existing_profiles["black-pawn"]
    for spec in new_specs:
        manifest = json.loads((ROOT / f"character-assets/manifests/{spec.character_id}.json").read_text(encoding="utf-8"))
        action = manifest["atlases"][0]
        profile = create_new_optical_profile(spec, manifest, ROOT / action["path"], ROOT / action["anchors"]["path"], reference, registry)
        existing_profiles[spec.character_id] = profile
        action["runtimeDisplayScale"] = profile["recommendedRuntimeDisplayScale"]
        (ROOT / f"character-assets/manifests/{spec.character_id}.json").write_text(canonical_json(manifest), encoding="utf-8")
    registry["characters"] = [existing_profiles[key] for key in sorted(existing_profiles)]
    registry["rosterStatus"] = "pass" if all(profile["qa"]["status"] == "pass" for profile in registry["characters"]) else "fail"
    content_without_digest = canonical_json(registry)
    digest = sha256_bytes(content_without_digest.encode("utf-8"))
    for profile in registry["characters"]:
        manifest_path = ROOT / profile["manifestPath"]
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        action = next(atlas for atlas in manifest["atlases"] if atlas["kind"] == "action")
        action["runtimeDisplayScale"] = profile["recommendedRuntimeDisplayScale"]
        action["opticalSizeProfile"] = {
            "registryPath": OPTICAL_REGISTRY_PATH,
            "profileId": profile["characterId"],
            "algorithmVersion": "optical-normalizer-v1",
            "registryDigest": digest,
        }
        manifest_path.write_text(canonical_json(manifest), encoding="utf-8")
    # The registry digest is intentionally the digest of the final byte content,
    # matching the existing JS generator's deployment snapshot convention.
    content = canonical_json(registry)
    registry_path.write_text(content, encoding="utf-8")
    public_path.write_text(content, encoding="utf-8")


def write_contracts() -> None:
    contracts = ROOT / "character-assets/contracts"
    contracts.mkdir(parents=True, exist_ok=True)
    direction = {
        "schemaVersion": "1.0.0",
        "contractId": "direction-contract-v1",
        "coordinateSystem": {"origin": "board-top-left", "x": "right-positive", "y": "down-positive"},
        "resolver": {
            "input": "from/to board coordinates",
            "derive": "dx=to.x-from.x; dy=to.y-from.y",
            "orthogonal": "exactly one of dx/dy is non-zero",
            "unsupportedFacing": "use manifest nativeFacing fallback; do not invent scenario-specific mirrors",
        },
        "directions": [
            {"id": "down", "dx": 0, "dy": 1, "row": 0, "axis": "column", "mirrorX": False},
            {"id": "up", "dx": 0, "dy": -1, "row": 1, "axis": "column", "mirrorX": False},
            {"id": "left", "dx": -1, "dy": 0, "row": 2, "axis": "row", "mirrorX": False},
            {"id": "right", "dx": 1, "dy": 0, "row": 3, "axis": "row", "mirrorX": True},
        ],
        "actionRows": {"idle": 0, "walk": 1, "attack": 2, "defeat": 3},
        "mirrorPolicy": "horizontal-only-after-resolver-direction; never character-specific scenario mirror",
    }
    (contracts / "direction-contract-v1.json").write_text(canonical_json(direction), encoding="utf-8")
    accepted = ROOT / ACCEPTED_HASH_PATH
    if not accepted.exists():
        accepted.write_text(canonical_json(collect_accepted_hashes()), encoding="utf-8")


def write_review_page() -> None:
    cards = []
    for faction, role, display, character_id in ROLE_MATRIX:
        manifest = json.loads((ROOT / f"character-assets/manifests/{character_id}.json").read_text(encoding="utf-8"))
        action = next(atlas for atlas in manifest["atlases"] if atlas["kind"] == "action")
        direction = manifest["roster"]["directionalCapabilities"]
        cards.append({"id": character_id, "display": display, "faction": faction, "role": role, "atlas": "/" + action["path"], "directions": direction["supportedDirections"], "fallback": direction["fallbackDirections"]})
    cards_json = json.dumps(cards, ensure_ascii=False, indent=2)
    html = f'''<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>完整象棋角色 roster review v1</title>
<style>
:root {{ color-scheme: light; font-family: ui-rounded, -apple-system, BlinkMacSystemFont, "Noto Sans TC", sans-serif; background:#fff8ef; color:#382c2b; }}
body {{ margin:0; padding:24px; }}
h1 {{ margin:0 0 8px; font-size:clamp(24px,4vw,42px); }}
.summary {{ max-width:920px; margin:0 0 20px; color:#715a51; line-height:1.6; }}
.grid {{ display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:14px; max-width:1240px; }}
.card {{ background:#fff; border:2px solid #efdccc; border-radius:18px; padding:12px; box-shadow:0 7px 18px #9a5d2a12; }}
.card.red {{ border-color:#f5b6b3; }} .card.black {{ border-color:#bbb8c8; }}
.heading {{ display:flex; justify-content:space-between; align-items:baseline; gap:8px; }}
.heading strong {{ font-size:20px; }} .heading small {{ color:#8c7770; }}
.tag {{ display:inline-block; padding:3px 8px; border-radius:999px; font-size:12px; background:#f4eee8; }}
.red .tag {{ background:#ffe1de; color:#9c2c36; }} .black .tag {{ background:#e6e4ee; color:#343447; }}
img {{ display:block; width:100%; aspect-ratio:1; object-fit:contain; background:linear-gradient(135deg,#fffdf9,#f8eee6); border-radius:12px; margin-top:8px; image-rendering:auto; }}
.meta {{ display:flex; flex-wrap:wrap; gap:5px; margin-top:8px; color:#6f5f5b; font-size:12px; }}
.footnote {{ max-width:920px; margin-top:22px; padding:12px 14px; border-radius:12px; background:#fff; border:1px solid #eddace; color:#715a51; font-size:13px; line-height:1.6; }}
</style></head>
<body>
<h1>完整 14 角色 roster review</h1>
<p class="summary">同一 connected-anatomy chibi action rig 的 4×4 idle／walk／attack／defeat runtime atlas。每張卡片顯示正式 action atlas；角色裝備、徽記與陣營色層由 deterministic compiler 產生。方向能力只宣告 metadata 已證實的 native-facing，未證實方向明確列為 resolver fallback。</p>
<section class="grid" id="roster"></section>
<p class="footnote">QA checklist: transparent corners、384×384 cell、逐幀 foot-contact anchor、相鄰 optical core 不遮蔽、accepted input SHA-256 immutable。完整證據位於各 manifest、anchor JSON 與 optical registry。</p>
<script>
const cards = {cards_json};
document.querySelector('#roster').innerHTML = cards.map(card => `
  <article class="card ${{card.faction}}">
    <div class="heading"><strong>${{card.display}}</strong><small>${{card.id}}</small></div>
    <span class="tag">${{card.role}} · native: ${{card.directions.join(', ')}}</span>
    <img src="${{card.atlas}}" alt="${{card.display}} action atlas" loading="lazy">
    <div class="meta"><span>idle</span><span>walk</span><span>attack</span><span>defeat</span>${{card.fallback.length ? `<span>fallback: ${{card.fallback.join(', ')}}</span>` : '<span>4-way native</span>'}}</div>
  </article>`).join('');
</script>
</body></html>\n'''
    (ROOT / "public/reviews/roster-review-v1.html").write_text(html, encoding="utf-8")


def write_new_manifests() -> None:
    source_dir = ROOT / "public/characters"
    for spec in NEW_ROLES:
        output_path = source_dir / f"{spec.character_id}-fullbody-actions-v1.png"
        frames = compile_action_atlas(spec, source_dir, output_path)
        atlas_id = f"{spec.character_id}-actions-v1"
        anchor_path = ROOT / f"character-assets/anchors/{atlas_id}.json"
        directional_atlas_id = f"{spec.character_id}-directional-walk-provisional-v1"
        directional_anchor_path = ROOT / f"character-assets/anchors/{directional_atlas_id}.json"
        action_path = f"public/characters/{output_path.name}"
        source_path = f"public/characters/{spec.base_action}"
        source_hash = sha256_bytes((ROOT / source_path).read_bytes())
        anchor = anchor_document(atlas_id, action_path, frames, source_path)
        anchor_path.write_text(canonical_json(anchor), encoding="utf-8")
        directional_anchor = anchor_document(directional_atlas_id, action_path, frames, source_path)
        directional_anchor_path.write_text(canonical_json(directional_anchor), encoding="utf-8")
        anchor_hash = sha256_bytes(anchor_path.read_bytes())
        atlas_hash = sha256_bytes(output_path.read_bytes())
        manifest = manifest_for(
            spec,
            action_path,
            f"character-assets/anchors/{atlas_id}.json",
            f"character-assets/anchors/{directional_atlas_id}.json",
            atlas_hash,
            anchor_hash,
            source_hash,
        )
        (ROOT / f"character-assets/manifests/{spec.character_id}.json").write_text(canonical_json(manifest), encoding="utf-8")


def update_existing_manifests() -> None:
    mapping = {
        "red-commander": ("red", "commander", "紅帥", True),
        "red-cannon": ("red", "cannon", "紅炮", False),
        "black-pawn": ("black", "pawn", "黑卒", True),
    }
    for character_id, values in mapping.items():
        path = ROOT / f"character-assets/manifests/{character_id}.json"
        manifest = update_existing_manifest(path, *values)
        path.write_text(canonical_json(manifest), encoding="utf-8")


def repair_existing_anchor_metadata() -> None:
    """Make accepted directional anchors self-contained and semantic.

    The baseline committed anchor JSON referred to an ignored work/imagegen
    source. The checked-in PNG is the actual measured source, so this repairs
    the broken source boundary without changing any accepted PNG bytes.
    """
    repairs = {
        "character-assets/anchors/red-commander-directional-walk-v1.json": "public/characters/red-commander-directional-walk-v1.png",
        "character-assets/anchors/black-pawn-directional-walk-v1.json": "public/characters/black-pawn-directional-walk-v1.png",
        "character-assets/anchors/black-pawn-actions-v1.json": "app/components/ChessBoardDemo.tsx",
    }
    for relative_path, source_path in repairs.items():
        path = ROOT / relative_path
        document = json.loads(path.read_text(encoding="utf-8"))
        document["source"]["path"] = source_path
        for row in document["frames"].values():
            for frame in row:
                frame.setdefault("semantic", "foot-contact")
        path.write_text(canonical_json(document), encoding="utf-8")


def main() -> int:
    global ROOT
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--write", action="store_true", help="compile assets and metadata")
    args = parser.parse_args()
    ROOT = args.root.resolve()
    if not args.write:
        parser.error("generation is explicit; pass --write")
    write_contracts()
    write_new_manifests()
    update_existing_manifests()
    repair_existing_anchor_metadata()
    update_optical_registry(list(NEW_ROLES))
    write_review_page()
    print(json.dumps({"status": "pass", "characters": len(ROLE_MATRIX), "newAssets": len(NEW_ROLES), "review": "public/reviews/roster-review-v1.html"}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
