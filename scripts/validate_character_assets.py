#!/usr/bin/env python3
"""Run the shared deterministic character asset validator against this checkout."""

from __future__ import annotations

import runpy
from pathlib import Path


SHARED_VALIDATOR = Path("/Users/l.e.o./leo-knowledge/agent-skills/chibi-xiangqi-character-factory/scripts/validate_character_assets.py")


if not SHARED_VALIDATOR.is_file():
    raise SystemExit(f"shared validator is unavailable: {SHARED_VALIDATOR}")

runpy.run_path(str(SHARED_VALIDATOR), run_name="__main__")
