#!/usr/bin/env python3
"""
S4WN v2 Asset Generator Orchestrator.

Regenerates all procedural 3D GLB models and painterly 2D foliage/terrain
textures from scratch, then validates the asset manifest & GLB size budgets.

Usage:
  python3 scripts/generate.py          # Regenerate all v2 assets + validate
  python3 scripts/generate.py models   # Regenerate only 5-nation GLB models
  python3 scripts/generate.py textures # Regenerate terrain + foliage textures
"""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

STEPS = {
    "textures": [
        ["node", "scripts/generate_terrain_textures.js"],
        [sys.executable, "scripts/generate_foliage_textures.py"],
    ],
    "models": [
        [sys.executable, "scripts/generate_roman_glbs.py"],
        [sys.executable, "scripts/generate_viking_glbs.py"],
        [sys.executable, "scripts/generate_more_nations_glbs.py"],
        [sys.executable, "scripts/upgrade_hero_castles.py"],
        [sys.executable, "scripts/upgrade_nation_buildings.py"],
    ],
    "validate": [
        ["node", "scripts/validate_assets.mjs"],
    ],
}


def run_group(name: str) -> None:
    print(f"\n=== [{name}] ===")
    for cmd in STEPS[name]:
        print(f"→ {' '.join(cmd)}")
        subprocess.run(cmd, cwd=ROOT, check=True)


def main() -> None:
    target = sys.argv[1] if len(sys.argv) > 1 else "all"
    if target == "all":
        run_group("textures")
        run_group("models")
        run_group("validate")
    elif target in STEPS:
        run_group(target)
        if target != "validate":
            run_group("validate")
    else:
        print(f"Unknown target '{target}'. Use: all | textures | models | validate")
        sys.exit(1)
    print("\n✅ Asset generation complete.")


if __name__ == "__main__":
    main()
