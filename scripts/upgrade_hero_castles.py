#!/usr/bin/env python3
"""
S4WN AAA Phase C — High-Detail Hero Castles Generator (All 5 Factions)

Upgrades assets/models/{nation}/buildings/castle.glb for Romans, Vikings,
Mayans, Trojans, and Dark Tribe with rich multi-tier architectural silhouettes:
  - Romans  : Marble plinth, 4 crenellated corner watchtowers, arched gatehouse,
              terracotta pitched keep roof, golden eagle finial & crimson banners
  - Vikings : Multi-tier Norse stave citadel, steep shingled hall roof, carved
              dragon-prow ridge gables, palisade towers & cobalt shields
  - Mayans  : 5-tier stepped limestone ziggurat, grand staircase, jade balustrades,
              turquoise summit sanctuary & twin braziers
  - Trojans : Whitewashed Aegean acropolis, azure-domed palace, 6 fluted portico
              columns, bronze shield frieze & golden roof spire
  - Dark    : Jagged multi-spire basalt fortress, hovering violet crystal monolith,
              obsidian battlements & rune-lit gate arch
"""

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate_roman_glbs import GlbBuilder

ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / "assets" / "models"


def build_roman_hero_castle() -> GlbBuilder:
    b = GlbBuilder()
    marble = b.get_material("roman_marble", (0.87, 0.84, 0.78, 1.0), 0.72, 0.0)
    stone = b.get_material("roman_stone", (0.72, 0.69, 0.63, 1.0), 0.84, 0.0)
    terracotta = b.get_material("roman_terracotta", (0.76, 0.28, 0.16, 1.0), 0.76, 0.0)
    wood = b.get_material("roman_oak", (0.42, 0.26, 0.14, 1.0), 0.85, 0.0)
    crimson = b.get_material("team_banner", (0.78, 0.14, 0.14, 1.0), 0.75, 0.0)
    gold = b.get_material("roman_gold", (0.94, 0.76, 0.22, 1.0), 0.28, 0.88)

    # Stepped marble foundation plinth
    b.add_box(0, 0.14, 0, 3.6, 0.28, 3.6, stone)
    b.add_box(0, 0.34, 0, 3.2, 0.14, 3.2, marble)

    # Curtain walls around inner courtyard
    b.add_box(0, 0.92, -1.32, 2.8, 1.05, 0.28, marble)
    b.add_box(-1.32, 0.92, 0, 0.28, 1.05, 2.8, marble)
    b.add_box(1.32, 0.92, 0, 0.28, 1.05, 2.8, marble)
    # Front gatehouse left/right + arched lintel + wooden portcullis
    b.add_box(-0.92, 0.98, 1.32, 0.95, 1.18, 0.36, marble)
    b.add_box(0.92, 0.98, 1.32, 0.95, 1.18, 0.36, marble)
    b.add_box(0, 1.42, 1.32, 1.05, 0.32, 0.40, marble)
    b.add_box(0, 0.82, 1.30, 0.84, 0.88, 0.16, wood)

    # 4 tall corner watchtowers with crenellations & terracotta roofs
    for sx in (-1.38, 1.38):
        for sz in (-1.38, 1.38):
            b.add_box(sx, 1.25, sz, 0.76, 1.78, 0.76, marble)
            b.add_box(sx, 2.20, sz, 0.86, 0.16, 0.86, stone)
            b.add_cone(sx, 2.28, sz, 0.56, 0.72, 4, terracotta, math.pi / 4)
            b.add_cone(sx, 2.98, sz, 0.08, 0.22, 6, gold)
            # Crenellations
            for cx in (-0.30, 0.30):
                b.add_box(sx + cx, 2.34, sz + 0.36, 0.16, 0.16, 0.10, marble)
                b.add_box(sx + cx, 2.34, sz - 0.36, 0.16, 0.16, 0.10, marble)

    # Central Grand Keep with pitched terracotta roof & golden eagle spire
    b.add_box(0, 1.55, -0.10, 1.65, 2.25, 1.55, marble)
    b.add_box(0, 2.74, -0.10, 1.82, 0.18, 1.72, stone)
    b.add_cone(0, 2.82, -0.10, 1.28, 1.05, 4, terracotta, math.pi / 4)
    b.add_cylinder(0, 3.85, -0.10, 0.06, 0.04, 0.45, 6, gold)
    b.add_box(0, 4.22, -0.10, 0.44, 0.14, 0.08, gold)

    # Twin crimson Legion banners flanking the gatehouse
    for sx in (-0.75, 0.75):
        b.add_cylinder(sx, 1.56, 1.48, 0.04, 0.04, 0.95, 6, wood)
        b.add_box(sx, 2.15, 1.52, 0.28, 0.52, 0.05, crimson)

    return b


def build_viking_hero_castle() -> GlbBuilder:
    b = GlbBuilder()
    timber = b.get_material("viking_timber", (0.36, 0.22, 0.12, 1.0), 0.86, 0.0)
    dark_wood = b.get_material("viking_stave", (0.24, 0.15, 0.09, 1.0), 0.88, 0.0)
    stone = b.get_material("viking_stone", (0.50, 0.52, 0.54, 1.0), 0.86, 0.0)
    shingle = b.get_material("viking_shingle", (0.20, 0.24, 0.28, 1.0), 0.78, 0.0)
    cobalt = b.get_material("team_banner", (0.16, 0.46, 0.84, 1.0), 0.72, 0.0)
    iron = b.get_material("viking_iron", (0.62, 0.65, 0.68, 1.0), 0.35, 0.82)

    # Stone foundation & timber palisade base
    b.add_box(0, 0.18, 0, 3.5, 0.36, 3.5, stone)
    for sx in (-1.45, 1.45):
        for sz in (-1.45, 1.45):
            b.add_cylinder(sx, 0.36, sz, 0.38, 0.44, 1.65, 8, timber)
            b.add_cone(sx, 2.00, sz, 0.52, 0.72, 8, shingle)

    # Multi-tier Great Stave Hall
    b.add_box(0, 1.10, 0, 2.25, 1.48, 2.65, timber)
    b.add_cone(0, 1.84, 0, 1.75, 1.15, 4, shingle, math.pi / 4)
    # Upper stave tier
    b.add_box(0, 2.68, 0, 1.25, 0.92, 1.55, dark_wood)
    b.add_cone(0, 3.14, 0, 1.05, 1.05, 4, shingle, math.pi / 4)

    # Carved dragon-prow gable finials & ridge beam
    b.add_box(0, 4.10, 0, 0.16, 0.18, 1.35, dark_wood)
    for sz in (-0.75, 0.75):
        b.add_box(0, 4.28, sz, 0.12, 0.42, 0.22, iron)

    # Shield row along front eaves + twin cobalt banners
    for sx in (-0.85, -0.45, 0.45, 0.85):
        b.add_cylinder(sx, 1.55, 1.36, 0.20, 0.20, 0.07, 8, cobalt)
        b.add_cylinder(sx, 1.55, 1.38, 0.07, 0.07, 0.08, 6, iron)

    b.add_box(0, 0.92, 1.38, 0.86, 1.12, 0.20, dark_wood)
    return b


def build_mayan_hero_castle() -> GlbBuilder:
    b = GlbBuilder()
    limestone = b.get_material("mayan_limestone", (0.76, 0.72, 0.62, 1.0), 0.84, 0.0)
    dark_stone = b.get_material("mayan_trim", (0.58, 0.54, 0.46, 1.0), 0.88, 0.0)
    jade = b.get_material("team_banner", (0.14, 0.68, 0.54, 1.0), 0.48, 0.15)
    gold = b.get_material("mayan_gold", (0.95, 0.74, 0.18, 1.0), 0.26, 0.88)

    # 5-tier stepped limestone ziggurat
    tiers = [
        (3.6, 0.48, 0.24),
        (3.0, 0.46, 0.71),
        (2.4, 0.44, 1.16),
        (1.85, 0.42, 1.59),
        (1.38, 0.36, 1.98),
    ]
    for size, h, cy in tiers:
        b.add_box(0, cy, 0, size, h, size, limestone)
        b.add_box(0, cy + h * 0.45, 0, size + 0.06, 0.07, size + 0.06, dark_stone)

    # Grand frontal staircase + jade balustrades
    for i in range(6):
        z = 1.72 - i * 0.20
        y = 0.20 + i * 0.36
        b.add_box(0, y, z, 0.88, 0.34, 0.26, dark_stone)
    for sx in (-0.52, 0.52):
        b.add_box(sx, 1.12, 1.25, 0.14, 2.05, 1.15, jade)

    # Summit Temple Sanctuary + golden sun crest
    b.add_box(0, 2.66, 0, 1.12, 0.96, 1.02, limestone)
    b.add_box(0, 3.22, 0, 1.28, 0.20, 1.18, jade)
    b.add_box(0, 3.55, 0, 0.82, 0.46, 0.24, gold)
    # Twin corner braziers
    for sx in (-0.85, 0.85):
        b.add_cylinder(sx, 2.16, 0.72, 0.18, 0.12, 0.34, 6, dark_stone)
        b.add_cone(sx, 2.50, 0.72, 0.14, 0.26, 6, gold)

    return b


def build_trojan_hero_castle() -> GlbBuilder:
    b = GlbBuilder()
    marble = b.get_material("trojan_marble", (0.93, 0.91, 0.86, 1.0), 0.68, 0.0)
    sandstone = b.get_material("trojan_base", (0.78, 0.72, 0.62, 1.0), 0.82, 0.0)
    azure = b.get_material("team_banner", (0.16, 0.52, 0.82, 1.0), 0.55, 0.1)
    bronze = b.get_material("trojan_bronze", (0.82, 0.58, 0.24, 1.0), 0.32, 0.84)

    # Stepped acropolis podium
    b.add_box(0, 0.18, 0, 3.6, 0.36, 3.6, sandstone)
    b.add_box(0, 0.44, 0, 3.1, 0.18, 3.1, marble)

    # Flanking marble bastion wings
    for sx in (-1.22, 1.22):
        b.add_box(sx, 1.22, -0.15, 0.82, 1.42, 2.25, marble)
        b.add_box(sx, 1.98, -0.15, 0.90, 0.14, 2.34, azure)
        b.add_cylinder(sx, 0.52, 1.18, 0.36, 0.40, 1.65, 8, marble)
        b.add_cone(sx, 2.16, 1.18, 0.46, 0.58, 8, azure)

    # Central Aegean Palace + grand azure dome + golden spire
    b.add_box(0, 1.48, -0.25, 1.68, 1.92, 1.72, marble)
    b.add_cylinder(0, 2.44, -0.25, 0.84, 0.88, 0.36, 12, marble)
    b.add_cone(0, 2.80, -0.25, 0.88, 0.96, 12, azure)
    b.add_cylinder(0, 3.74, -0.25, 0.05, 0.03, 0.48, 6, bronze)

    # 6 fluted front colonnade columns + bronze pediment
    for i in range(6):
        cx = -0.85 + i * 0.34
        b.add_cylinder(cx, 0.52, 0.96, 0.09, 0.10, 1.38, 8, marble)
    b.add_box(0, 1.96, 0.96, 2.02, 0.18, 0.34, bronze)
    return b


def build_dark_hero_castle() -> GlbBuilder:
    b = GlbBuilder()
    obsidian = b.get_material("dark_obsidian", (0.14, 0.12, 0.18, 1.0), 0.45, 0.35)
    basalt = b.get_material("dark_basalt", (0.24, 0.22, 0.28, 1.0), 0.78, 0.15)
    crystal = b.get_material("team_banner", (0.68, 0.22, 0.96, 1.0), 0.20, 0.40)
    crimson = b.get_material("dark_rune", (0.92, 0.18, 0.42, 1.0), 0.30, 0.25)

    # Jagged hexagonal basalt dais
    b.add_cylinder(0, 0.0, 0, 1.95, 2.15, 0.38, 6, basalt)
    b.add_cylinder(0, 0.38, 0, 1.55, 1.75, 0.26, 6, obsidian)

    # 4 outer jagged obsidian spires
    for i in range(4):
        ang = (i / 4.0) * math.pi * 2.0 + math.pi / 4.0
        sx = math.cos(ang) * 1.28
        sz = math.sin(ang) * 1.28
        b.add_cylinder(sx, 0.38, sz, 0.26, 0.42, 1.85, 6, obsidian)
        b.add_cone(sx, 2.22, sz, 0.32, 1.05, 6, obsidian)
        b.add_cone(sx, 3.25, sz, 0.10, 0.28, 5, crystal)

    # Central Obsidian Citadel Tower + hovering violet crystal monolith
    b.add_cylinder(0, 0.62, 0, 0.68, 0.96, 2.45, 6, obsidian)
    b.add_cone(0, 3.06, 0, 0.80, 0.85, 6, basalt)
    # Floating crystal monolith (double cone diamond)
    b.add_cone(0, 4.15, 0, 0.34, 0.68, 6, crystal)
    b.add_cone(0, 4.15, 0, 0.34, -0.52, 6, crystal)

    # Rune-lit gate arch
    b.add_box(0, 1.05, 1.02, 0.88, 1.15, 0.32, basalt)
    b.add_box(0, 0.95, 1.16, 0.48, 0.82, 0.08, crimson)
    return b


def main() -> None:
    castles = {
        "romans": build_roman_hero_castle,
        "vikings": build_viking_hero_castle,
        "mayans": build_mayan_hero_castle,
        "trojans": build_trojan_hero_castle,
        "dark": build_dark_hero_castle,
    }
    for nation, builder_fn in castles.items():
        out_path = MODELS_DIR / nation / "buildings" / "castle.glb"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        builder_fn().export(out_path)
        size_kb = out_path.stat().st_size / 1024.0
        print(f"Upgraded {out_path.relative_to(ROOT)} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
