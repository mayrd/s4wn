#!/usr/bin/env python3
"""
S4WN v2 — Deterministic glTF 2.0 (.glb) Generator for Viking Assets

Generates 18 distinct Nordic PBR glTF 2.0 (.glb) meshes under assets/models/vikings/
reusing GlbBuilder from generate_roman_glbs.py.
"""

import math
from pathlib import Path
from generate_roman_glbs import GlbBuilder

ROOT = Path(__file__).resolve().parent.parent
OUT_BUILDINGS = ROOT / "assets" / "models" / "vikings" / "buildings"
OUT_UNITS = ROOT / "assets" / "models" / "vikings" / "units"

# Nordic Viking palette
DARK_TIMBER = (0.32, 0.21, 0.13, 1.0)
PINE = (0.48, 0.34, 0.20, 1.0)
SLATE = (0.28, 0.32, 0.38, 1.0)
TURF = (0.24, 0.42, 0.22, 1.0)
COBALT = (0.18, 0.44, 0.82, 1.0)
GOLD = (0.86, 0.70, 0.26, 1.0)
STONE = (0.58, 0.59, 0.62, 1.0)
SKIN = (0.93, 0.78, 0.64, 1.0)
STEEL = (0.72, 0.76, 0.82, 1.0)
HONEY = (0.90, 0.72, 0.18, 1.0)
DARK = (0.15, 0.15, 0.18, 1.0)


def add_nordic_banner(b: GlbBuilder, x: float, y: float, z: float, h: float = 1.0) -> None:
    pole = b.get_material("wood", DARK_TIMBER)
    flag = b.get_material("team_banner", COBALT, roughness=0.7)
    b.add_cylinder(x, y, z, 0.04, 0.03, h, 6, pole)
    b.add_box(x + 0.22, y + h - 0.18, z, 0.42, 0.28, 0.04, flag)


def build_viking_castle() -> GlbBuilder:
    b = GlbBuilder()
    timber = b.get_material("timber", DARK_TIMBER)
    pine = b.get_material("pine", PINE)
    slate = b.get_material("slate", SLATE)
    gold = b.get_material("gold", GOLD, roughness=0.4, metallic=0.5)
    # Stone plinth + timber palisade + steep Nordic great hall
    b.add_box(0, 0.15, 0, 2.9, 0.3, 2.9, b.get_material("stone", STONE))
    b.add_box(0, 1.05, 0, 2.1, 1.5, 2.4, timber)
    b.add_cone(0, 1.8, 0, 1.65, 1.35, 4, slate, math.pi / 4)
    # Four timber watch-corner posts
    for ox, oz in [(-1.25, -1.25), (1.25, -1.25), (-1.25, 1.25), (1.25, 1.25)]:
        b.add_cylinder(ox, 0.0, oz, 0.28, 0.24, 2.3, 6, pine)
        b.add_cone(ox, 2.3, oz, 0.38, 0.6, 6, slate)
    # Gold gable finials
    b.add_box(0, 3.15, 0, 0.18, 0.35, 0.18, gold)
    add_nordic_banner(b, 0.9, 1.9, 0.9, 1.1)
    return b


def build_viking_tower() -> GlbBuilder:
    b = GlbBuilder()
    timber = b.get_material("timber", DARK_TIMBER)
    stone = b.get_material("stone", STONE)
    slate = b.get_material("slate", SLATE)
    b.add_box(0, 0.3, 0, 1.45, 0.6, 1.45, stone)
    b.add_box(0, 1.65, 0, 1.1, 2.1, 1.1, timber)
    b.add_box(0, 2.75, 0, 1.45, 0.32, 1.45, timber)
    b.add_cone(0, 2.9, 0, 1.05, 0.9, 4, slate, math.pi / 4)
    add_nordic_banner(b, 0, 3.7, 0, 0.8)
    return b


def build_viking_barracks() -> GlbBuilder:
    b = GlbBuilder()
    timber = b.get_material("timber", DARK_TIMBER)
    slate = b.get_material("slate", SLATE)
    cobalt = b.get_material("team_banner", COBALT)
    b.add_box(0, 0.55, 0, 2.3, 1.1, 1.6, timber)
    b.add_cone(0, 1.1, 0, 1.7, 1.1, 4, slate, math.pi / 4)
    # Row of round shields on the front wall
    for ox in (-0.65, 0.0, 0.65):
        b.add_box(ox, 0.6, 0.84, 0.34, 0.34, 0.08, cobalt)
    add_nordic_banner(b, 0.95, 1.2, 0.6, 1.0)
    return b


def build_longhouse(roof_color: tuple, extra: str = "") -> GlbBuilder:
    b = GlbBuilder()
    timber = b.get_material("timber", DARK_TIMBER)
    pine = b.get_material("pine", PINE)
    roof = b.get_material("roof", roof_color)
    b.add_box(0, 0.48, 0, 1.7, 0.96, 1.4, timber)
    b.add_cone(0, 0.96, 0, 1.32, 0.95, 4, roof, math.pi / 4)
    if extra == "logs":
        b.add_box(0, 0.16, 0.92, 1.1, 0.28, 0.32, pine)
    elif extra == "tree":
        b.add_cone(0.88, 0.2, 0.55, 0.34, 0.72, 6, b.get_material("turf", TURF))
    elif extra == "beehives":
        honey = b.get_material("honey", HONEY)
        for ox in (-0.45, 0.0, 0.45):
            b.add_cylinder(ox, 0.0, 0.95, 0.16, 0.12, 0.38, 6, honey)
    elif extra == "barrels":
        for ox in (-0.4, 0.4):
            b.add_cylinder(ox, 0.0, 0.92, 0.20, 0.18, 0.44, 8, pine)
    elif extra == "wheat":
        b.add_box(0.95, 0.12, 0, 0.82, 0.24, 1.45, b.get_material("wheat", HONEY))
    elif extra == "chimney":
        b.add_box(0.55, 1.35, -0.3, 0.34, 1.15, 0.34, b.get_material("stone", STONE))
    return b


def build_viking_mine() -> GlbBuilder:
    b = GlbBuilder()
    stone = b.get_material("stone", STONE)
    timber = b.get_material("timber", DARK_TIMBER)
    dark = b.get_material("dark", DARK)
    b.add_box(0, 0.6, -0.1, 1.6, 1.2, 1.2, stone)
    b.add_box(0, 0.5, 0.52, 0.85, 0.9, 0.16, dark)
    b.add_box(-0.58, 0.65, 0.62, 0.18, 1.3, 0.18, timber)
    b.add_box(0.58, 0.65, 0.62, 0.18, 1.3, 0.18, timber)
    b.add_box(0, 1.3, 0.62, 1.4, 0.2, 0.24, timber)
    return b


def build_viking_smelter() -> GlbBuilder:
    b = GlbBuilder()
    stone = b.get_material("stone", STONE)
    dark = b.get_material("dark", DARK)
    slate = b.get_material("slate", SLATE)
    b.add_box(0, 0.55, 0, 1.75, 1.1, 1.5, stone)
    b.add_cone(0, 1.1, 0, 1.35, 0.7, 4, slate, math.pi / 4)
    b.add_cylinder(-0.5, 0.8, -0.35, 0.32, 0.22, 1.6, 8, dark)
    return b


def build_viking_storage() -> GlbBuilder:
    b = GlbBuilder()
    timber = b.get_material("timber", DARK_TIMBER)
    pine = b.get_material("pine", PINE)
    b.add_box(0, 0.08, 0, 2.2, 0.16, 2.2, timber)
    for ox, oz in [(-0.55, -0.55), (0.55, -0.55), (-0.55, 0.55), (0.55, 0.55)]:
        b.add_cylinder(ox, 0.16, oz, 0.24, 0.22, 0.48, 8, pine)
    return b


def build_viking_unit(kind: str) -> GlbBuilder:
    b = GlbBuilder()
    skin = b.get_material("skin", SKIN)
    tunic_color = COBALT if kind in ("swordsman", "bowman") else PINE
    tunic = b.get_material("tunic", tunic_color)
    steel = b.get_material("steel", STEEL, roughness=0.35, metallic=0.65)
    timber = b.get_material("timber", DARK_TIMBER)
    gold = b.get_material("gold", GOLD, roughness=0.4, metallic=0.5)

    b.add_cylinder(0, 0.05, 0, 0.24, 0.18, 0.70, 8, tunic)
    b.add_cylinder(0, 0.76, 0, 0.15, 0.15, 0.28, 8, skin)

    if kind == "swordsman":
        # Round Viking shield + bearded axe + iron spangenhelm
        b.add_cylinder(-0.26, 0.50, 0.14, 0.24, 0.24, 0.08, 10, b.get_material("team_banner", COBALT))
        b.add_box(0.25, 0.56, 0.18, 0.06, 0.56, 0.06, timber)
        b.add_box(0.25, 0.78, 0.26, 0.06, 0.22, 0.22, steel)
        b.add_cone(0, 1.02, 0, 0.18, 0.18, 8, steel)
        b.add_box(0, 1.10, 0, 0.34, 0.06, 0.06, gold)
    elif kind == "bowman":
        b.add_box(0.24, 0.58, 0.18, 0.06, 0.72, 0.12, timber)
        b.add_cylinder(-0.14, 0.42, -0.18, 0.06, 0.06, 0.42, 6, timber)
    elif kind == "pioneer":
        add_nordic_banner(b, 0.24, 0.25, 0, 0.95)
    return b


def main() -> None:
    buildings = {
        "castle": build_viking_castle(),
        "guard_tower": build_viking_tower(),
        "barracks": build_viking_barracks(),
        "woodcutter": build_longhouse(TURF, "logs"),
        "forester": build_longhouse(TURF, "tree"),
        "sawmill": build_longhouse(SLATE, "logs"),
        "farm": build_longhouse(TURF, "wheat"),
        "apiary": build_longhouse(TURF, "beehives"),
        "mead_maker": build_longhouse(SLATE, "barrels"),
        "mine": build_viking_mine(),
        "smelter": build_viking_smelter(),
        "weaponsmith": build_longhouse(SLATE, "chimney"),
        "storage_yard": build_viking_storage(),
        "residence": build_longhouse(TURF),
    }
    for name, builder in buildings.items():
        builder.export(OUT_BUILDINGS / f"{name}.glb")

    for name in ("swordsman", "bowman", "settler", "pioneer"):
        build_viking_unit(name).export(OUT_UNITS / f"{name}.glb")

    print(f"Generated {len(buildings) + 4} Viking glTF 2.0 (.glb) models under assets/models/vikings/")


if __name__ == "__main__":
    main()
