#!/usr/bin/env python3
"""
S4WN AAA Phase D — 5-Nation Architectural Landmark Upgrades

Upgrades guard_tower.glb, barracks.glb, woodcutter.glb, and farm.glb across all
5 factions (Romans, Vikings, Mayans, Trojans, Dark Tribe — 20 .glb models) with
rich multi-part architectural details (crenellations, timber framing, stacked log
piles, pitched roofs, colonnades, weapon racks, and team banners).
"""

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate_roman_glbs import GlbBuilder

ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / "assets" / "models"

PALETTES = {
    "romans": {
        "wall": (0.86, 0.83, 0.77, 1.0),
        "stone": (0.68, 0.65, 0.59, 1.0),
        "roof": (0.76, 0.28, 0.16, 1.0),
        "wood": (0.44, 0.28, 0.15, 1.0),
        "banner": (0.78, 0.14, 0.14, 1.0),
        "accent": (0.94, 0.76, 0.22, 1.0),
    },
    "vikings": {
        "wall": (0.40, 0.25, 0.14, 1.0),
        "stone": (0.50, 0.52, 0.54, 1.0),
        "roof": (0.20, 0.24, 0.29, 1.0),
        "wood": (0.28, 0.18, 0.10, 1.0),
        "banner": (0.16, 0.46, 0.84, 1.0),
        "accent": (0.68, 0.72, 0.76, 1.0),
    },
    "mayans": {
        "wall": (0.76, 0.71, 0.60, 1.0),
        "stone": (0.58, 0.54, 0.46, 1.0),
        "roof": (0.14, 0.64, 0.52, 1.0),
        "wood": (0.46, 0.30, 0.16, 1.0),
        "banner": (0.16, 0.72, 0.56, 1.0),
        "accent": (0.95, 0.75, 0.18, 1.0),
    },
    "trojans": {
        "wall": (0.93, 0.91, 0.86, 1.0),
        "stone": (0.78, 0.73, 0.64, 1.0),
        "roof": (0.16, 0.52, 0.82, 1.0),
        "wood": (0.48, 0.34, 0.20, 1.0),
        "banner": (0.18, 0.54, 0.86, 1.0),
        "accent": (0.84, 0.60, 0.24, 1.0),
    },
    "dark": {
        "wall": (0.16, 0.14, 0.20, 1.0),
        "stone": (0.26, 0.24, 0.30, 1.0),
        "roof": (0.44, 0.14, 0.62, 1.0),
        "wood": (0.22, 0.16, 0.18, 1.0),
        "banner": (0.72, 0.24, 0.96, 1.0),
        "accent": (0.92, 0.20, 0.44, 1.0),
    },
}


def make_mats(b: GlbBuilder, p: dict) -> tuple[int, int, int, int, int, int]:
    return (
        b.get_material("wall", p["wall"], 0.78, 0.0),
        b.get_material("stone", p["stone"], 0.85, 0.0),
        b.get_material("roof", p["roof"], 0.70, 0.05),
        b.get_material("wood", p["wood"], 0.86, 0.0),
        b.get_material("team_banner", p["banner"], 0.65, 0.10),
        b.get_material("accent", p["accent"], 0.30, 0.82),
    )


def build_guard_tower(p: dict) -> GlbBuilder:
    b = GlbBuilder()
    wall, stone, roof, wood, banner, accent = make_mats(b, p)
    # Stone plinth & battered tower shaft
    b.add_box(0, 0.18, 0, 1.8, 0.36, 1.8, stone)
    b.add_box(0, 1.15, 0, 1.32, 1.62, 1.32, wall)
    # Timber-supported gallery deck & crenellations
    b.add_box(0, 2.02, 0, 1.64, 0.18, 1.64, wood)
    for sx in (-0.68, 0, 0.68):
        b.add_box(sx, 2.22, 0.76, 0.26, 0.24, 0.12, wall)
        b.add_box(sx, 2.22, -0.76, 0.26, 0.24, 0.12, wall)
    # Lookout roof + spire + banner
    b.add_cone(0, 2.28, 0, 1.12, 0.96, 4, roof, math.pi / 4)
    b.add_cone(0, 3.22, 0, 0.10, 0.32, 6, accent)
    b.add_box(0, 0.62, 0.68, 0.44, 0.68, 0.08, wood)
    b.add_box(0.54, 1.45, 0.70, 0.28, 0.54, 0.06, banner)
    return b


def build_barracks(p: dict) -> GlbBuilder:
    b = GlbBuilder()
    wall, stone, roof, wood, banner, accent = make_mats(b, p)
    # Courtyard stone foundation
    b.add_box(0, 0.14, 0, 3.0, 0.28, 2.6, stone)
    # Main armory hall + pitched roof
    b.add_box(0, 0.92, -0.35, 2.45, 1.28, 1.55, wall)
    b.add_cone(0, 1.56, -0.35, 1.88, 0.95, 4, roof, math.pi / 4)
    # Flanking guard pillars & arched entry
    for sx in (-0.95, 0.95):
        b.add_box(sx, 0.96, 0.78, 0.48, 1.38, 0.48, wall)
        b.add_cone(sx, 1.65, 0.78, 0.38, 0.42, 4, roof, math.pi / 4)
        b.add_box(sx, 1.15, 1.05, 0.26, 0.56, 0.06, banner)
    b.add_box(0, 1.32, 0.78, 1.48, 0.24, 0.36, stone)
    # Training yard weapon rack & gilded shield emblem
    b.add_box(0, 0.64, 0.46, 0.72, 0.74, 0.12, wood)
    b.add_cylinder(0, 1.36, 0.98, 0.22, 0.22, 0.08, 8, accent)
    return b


def build_woodcutter(p: dict) -> GlbBuilder:
    b = GlbBuilder()
    wall, stone, roof, wood, banner, accent = make_mats(b, p)
    # Raised timber floor + rustic cabin
    b.add_box(0, 0.12, 0, 2.3, 0.24, 2.1, stone)
    b.add_box(-0.22, 0.74, -0.10, 1.48, 1.02, 1.36, wall)
    # Timber corner beams
    for sx in (-0.94, 0.50):
        for sz in (-0.76, 0.56):
            b.add_box(sx, 0.74, sz, 0.14, 1.06, 0.14, wood)
    # Overhanging pitched roof + chimney
    b.add_cone(-0.22, 1.25, -0.10, 1.24, 0.82, 4, roof, math.pi / 4)
    b.add_box(-0.62, 1.56, -0.35, 0.24, 0.68, 0.24, stone)
    # Stacked freshly cut log pile beside the lodge + chopping stump
    for row, count in ((0.30, 3), (0.48, 2)):
        for i in range(count):
            offset = (i - (count - 1) * 0.5) * 0.22
            b.add_box(0.84, row, offset, 0.52, 0.18, 0.18, wood)
    b.add_cylinder(0.65, 0.24, 0.68, 0.16, 0.18, 0.28, 6, wood)
    b.add_box(0.65, 0.56, 0.68, 0.18, 0.10, 0.04, accent)
    b.add_box(-0.22, 0.62, 0.60, 0.42, 0.64, 0.08, wood)
    b.add_box(0.28, 0.96, 0.60, 0.20, 0.36, 0.05, banner)
    return b


def build_farm(p: dict) -> GlbBuilder:
    b = GlbBuilder()
    wall, stone, roof, wood, banner, accent = make_mats(b, p)
    # Barn foundation & wide rustic farmhouse
    b.add_box(0, 0.12, 0, 2.7, 0.24, 2.3, stone)
    b.add_box(-0.15, 0.82, -0.15, 1.95, 1.18, 1.48, wall)
    b.add_cone(-0.15, 1.41, -0.15, 1.56, 0.92, 4, roof, math.pi / 4)
    # Side grain silo / hay loft
    b.add_cylinder(0.95, 0.24, -0.35, 0.44, 0.44, 1.28, 8, wall)
    b.add_cone(0.95, 1.52, -0.35, 0.52, 0.48, 8, roof)
    # Wooden barn door + fence posts + golden grain bales
    b.add_box(-0.15, 0.68, 0.61, 0.68, 0.78, 0.08, wood)
    for sx in (-0.85, 0.0, 0.85):
        b.add_box(sx, 0.38, 1.02, 0.10, 0.44, 0.10, wood)
    b.add_box(0, 0.48, 1.02, 1.82, 0.08, 0.06, wood)
    b.add_box(-0.88, 0.40, 0.65, 0.44, 0.34, 0.34, accent)
    b.add_box(-0.48, 0.36, 0.78, 0.34, 0.26, 0.30, accent)
    b.add_box(0.55, 1.02, 0.62, 0.22, 0.40, 0.05, banner)
    return b


def main() -> None:
    builders = {
        "guard_tower.glb": build_guard_tower,
        "barracks.glb": build_barracks,
        "woodcutter.glb": build_woodcutter,
        "farm.glb": build_farm,
    }
    count = 0
    for nation, palette in PALETTES.items():
        for filename, fn in builders.items():
            out_path = MODELS_DIR / nation / "buildings" / filename
            out_path.parent.mkdir(parents=True, exist_ok=True)
            fn(palette).export(out_path)
            count += 1
    print(f"Upgraded {count} faction architectural landmarks across all 5 nations.")


if __name__ == "__main__":
    main()
