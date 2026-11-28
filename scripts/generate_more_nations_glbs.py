#!/usr/bin/env python3
"""
S4WN v2 — Deterministic glTF 2.0 (.glb) Generator for Mayans, Trojans, and Dark Tribe

Generates 54 distinct PBR glTF 2.0 (.glb) meshes (18 per faction) under:
- assets/models/mayans/{buildings,units}/
- assets/models/trojans/{buildings,units}/
- assets/models/dark/{buildings,units}/
"""

import math
from pathlib import Path
from generate_roman_glbs import GlbBuilder

ROOT = Path(__file__).resolve().parent.parent

# ── Mayan Palette (Limestone, Jungle Jade, Turquoise, Gold) ─────────
M_STONE = (0.76, 0.72, 0.58, 1.0)
M_JADE = (0.16, 0.62, 0.42, 1.0)
M_TURQ = (0.14, 0.70, 0.68, 1.0)
M_GOLD = (0.92, 0.76, 0.22, 1.0)
M_WOOD = (0.44, 0.30, 0.16, 1.0)
M_THATCH = (0.68, 0.62, 0.30, 1.0)
M_SKIN = (0.78, 0.58, 0.42, 1.0)
M_OBS = (0.16, 0.16, 0.20, 1.0)

# ── Trojan Palette (Aegean Marble, Bronze Gold, Terracotta, Azure) ──
T_MARBLE = (0.94, 0.91, 0.85, 1.0)
T_GOLD = (0.86, 0.68, 0.24, 1.0)
T_BRONZE = (0.72, 0.50, 0.24, 1.0)
T_AZURE = (0.20, 0.52, 0.76, 1.0)
T_WOOD = (0.54, 0.38, 0.22, 1.0)
T_SKIN = (0.90, 0.74, 0.58, 1.0)

# ── Dark Tribe Palette (Obsidian, Violet Crystal, Ash, Sickly Moss) ─
D_OBS = (0.15, 0.14, 0.20, 1.0)
D_ASH = (0.28, 0.26, 0.34, 1.0)
D_VIOLET = (0.64, 0.22, 0.90, 1.0)
D_GLOW = (0.78, 0.38, 1.00, 1.0)
D_MOSS = (0.26, 0.36, 0.24, 1.0)


def add_flag(b: GlbBuilder, x: float, y: float, z: float, pole_col: tuple, flag_col: tuple, h: float = 1.0) -> None:
    b.add_cylinder(x, y, z, 0.04, 0.03, h, 6, b.get_material("pole", pole_col))
    b.add_box(x + 0.22, y + h - 0.18, z, 0.44, 0.26, 0.04, b.get_material("team_banner", flag_col, roughness=0.6))


# ═══════════════════════════════════════════════════════════════════
# MAYANS
# ═══════════════════════════════════════════════════════════════════

def mayan_stepped_base(b: GlbBuilder, w: float, tiers: int, step_h: float, mat: int) -> float:
    y = 0.0
    for i in range(tiers):
        cur = w - i * (w * 0.22)
        b.add_box(0, y + step_h / 2, 0, cur, step_h, cur, mat)
        y += step_h
    return y


def build_mayan_buildings() -> dict[str, GlbBuilder]:
    out: dict[str, GlbBuilder] = {}

    # Castle — Grand Stepped Pyramid
    c = GlbBuilder()
    st = c.get_material("stone", M_STONE)
    jd = c.get_material("jade", M_JADE)
    gd = c.get_material("gold", M_GOLD, roughness=0.4, metallic=0.5)
    top = mayan_stepped_base(c, 2.9, 4, 0.52, st)
    c.add_box(0, top + 0.45, 0, 1.1, 0.9, 1.1, st)
    c.add_box(0, top + 0.96, 0, 1.25, 0.2, 1.25, jd)
    c.add_box(0, top + 1.18, 0, 0.5, 0.25, 0.5, gd)
    add_flag(c, 0, top + 1.3, 0, M_WOOD, M_JADE, 0.9)
    out["castle"] = c

    # Guard Tower — Stepped Watch Pyramid
    t = GlbBuilder()
    st = t.get_material("stone", M_STONE)
    top = mayan_stepped_base(t, 1.7, 3, 0.72, st)
    t.add_box(0, top + 0.4, 0, 0.85, 0.8, 0.85, t.get_material("jade", M_JADE))
    add_flag(t, 0, top + 0.8, 0, M_WOOD, M_JADE, 0.85)
    out["guard_tower"] = t

    # Barracks — Jaguar Hall
    bk = GlbBuilder()
    st = bk.get_material("stone", M_STONE)
    jd = bk.get_material("jade", M_JADE)
    top = mayan_stepped_base(bk, 2.3, 2, 0.35, st)
    bk.add_box(0, top + 0.55, 0, 1.8, 1.1, 1.5, st)
    bk.add_box(0, top + 1.2, 0, 1.95, 0.24, 1.65, jd)
    add_flag(bk, 0.75, top + 1.3, 0.5, M_WOOD, M_JADE, 0.9)
    out["barracks"] = bk

    def mayan_hut(roof_col: tuple, accent: str = "") -> GlbBuilder:
        b = GlbBuilder()
        st_m = b.get_material("stone", M_STONE)
        rf_m = b.get_material("roof", roof_col)
        b.add_box(0, 0.14, 0, 1.8, 0.28, 1.6, st_m)
        b.add_box(0, 0.72, 0, 1.45, 0.88, 1.3, b.get_material("wood", M_WOOD))
        b.add_cone(0, 1.16, 0, 1.22, 0.8, 4, rf_m, math.pi / 4)
        if accent == "agave":
            ag = b.get_material("agave", M_TURQ)
            for ox in (-0.45, 0.0, 0.45):
                b.add_cone(ox, 0.0, 0.98, 0.22, 0.48, 6, ag)
        elif accent == "distillery":
            b.add_cylinder(0.55, 0.2, -0.3, 0.22, 0.16, 1.4, 8, b.get_material("gold", M_GOLD))
        elif accent == "logs":
            b.add_box(0, 0.18, 0.95, 1.0, 0.26, 0.3, b.get_material("wood", M_WOOD))
        elif accent == "chimney":
            b.add_cylinder(-0.5, 0.6, -0.35, 0.28, 0.2, 1.5, 8, b.get_material("obs", M_OBS))
        return b

    out["woodcutter"] = mayan_hut(M_THATCH, "logs")
    out["forester"] = mayan_hut(M_JADE)
    out["sawmill"] = mayan_hut(M_TURQ, "logs")
    out["farm"] = mayan_hut(M_THATCH, "agave")
    out["agave_farm"] = mayan_hut(M_JADE, "agave")
    out["distillery"] = mayan_hut(M_TURQ, "distillery")
    out["mine"] = mayan_hut(M_STONE, "chimney")
    out["smelter"] = mayan_hut(M_STONE, "chimney")
    out["weaponsmith"] = mayan_hut(M_JADE, "chimney")
    out["storage_yard"] = mayan_hut(M_THATCH)
    out["residence"] = mayan_hut(M_THATCH)
    return out


def build_mayan_unit(kind: str) -> GlbBuilder:
    b = GlbBuilder()
    tunic = b.get_material("tunic", M_JADE if kind in ("swordsman", "bowman") else M_STONE)
    skin = b.get_material("skin", M_SKIN)
    gold = b.get_material("gold", M_GOLD, roughness=0.4, metallic=0.5)
    obs = b.get_material("obs", M_OBS)
    b.add_cylinder(0, 0.05, 0, 0.22, 0.17, 0.68, 8, tunic)
    b.add_cylinder(0, 0.75, 0, 0.15, 0.15, 0.28, 8, skin)
    if kind == "swordsman":
        b.add_box(-0.24, 0.52, 0.14, 0.08, 0.48, 0.36, gold)  # Gold-trimmed shield
        b.add_box(0.25, 0.58, 0.18, 0.08, 0.54, 0.12, obs)    # Macuahuitl club
        b.add_cone(0, 1.02, 0, 0.22, 0.28, 6, b.get_material("team_banner", M_TURQ))  # Feathered headdress
    elif kind == "bowman":
        b.add_box(0.24, 0.58, 0.22, 0.06, 0.06, 0.78, b.get_material("wood", M_WOOD))  # Blowgun / bow
    elif kind == "pioneer":
        add_flag(b, 0.24, 0.25, 0, M_WOOD, M_JADE, 0.95)
    return b


# ═══════════════════════════════════════════════════════════════════
# TROJANS
# ═══════════════════════════════════════════════════════════════════

def build_trojan_buildings() -> dict[str, GlbBuilder]:
    out: dict[str, GlbBuilder] = {}

    # Castle — Citadel of Troy
    c = GlbBuilder()
    mb = c.get_material("marble", T_MARBLE)
    gd = c.get_material("gold", T_GOLD, roughness=0.35, metallic=0.55)
    bz = c.get_material("bronze", T_BRONZE)
    c.add_box(0, 0.18, 0, 2.9, 0.36, 2.9, mb)
    c.add_box(0, 1.15, 0, 2.1, 1.6, 2.1, mb)
    c.add_cone(0, 1.95, 0, 1.45, 0.85, 8, gd)
    for ox, oz in [(-1.15, -1.15), (1.15, -1.15), (-1.15, 1.15), (1.15, 1.15)]:
        c.add_cylinder(ox, 0.0, oz, 0.34, 0.30, 2.4, 8, mb)
        c.add_cone(ox, 2.4, oz, 0.44, 0.55, 8, bz)
    add_flag(c, 0, 2.8, 0, T_WOOD, T_GOLD, 1.05)
    out["castle"] = c

    # Guard Tower — Colonnade Tower
    t = GlbBuilder()
    mb = t.get_material("marble", T_MARBLE)
    gd = t.get_material("gold", T_GOLD, roughness=0.35, metallic=0.55)
    t.add_box(0, 0.2, 0, 1.5, 0.4, 1.5, mb)
    t.add_cylinder(0, 0.4, 0, 0.54, 0.48, 2.35, 10, mb)
    t.add_cone(0, 2.75, 0, 0.72, 0.65, 10, gd)
    add_flag(t, 0, 3.4, 0, T_WOOD, T_GOLD, 0.85)
    out["guard_tower"] = t

    # Barracks — Hoplite Hall
    bk = GlbBuilder()
    mb = bk.get_material("marble", T_MARBLE)
    gd = bk.get_material("gold", T_GOLD, roughness=0.35, metallic=0.55)
    bk.add_box(0, 0.14, 0, 2.4, 0.28, 2.0, mb)
    bk.add_box(0, 0.8, -0.2, 2.0, 1.05, 1.35, mb)
    bk.add_box(0, 1.45, -0.2, 2.25, 0.28, 1.6, gd)
    for ox in (-0.8, -0.27, 0.27, 0.8):
        bk.add_cylinder(ox, 0.28, 0.72, 0.09, 0.08, 1.05, 8, mb)
    add_flag(bk, 0.9, 1.55, 0.4, T_WOOD, T_GOLD, 0.95)
    out["barracks"] = bk

    def trojan_hall(roof_col: tuple, extra: str = "") -> GlbBuilder:
        b = GlbBuilder()
        mb_m = b.get_material("marble", T_MARBLE)
        rf_m = b.get_material("roof", roof_col)
        b.add_box(0, 0.12, 0, 1.9, 0.24, 1.6, mb_m)
        b.add_box(0, 0.72, 0, 1.6, 0.96, 1.35, mb_m)
        b.add_cone(0, 1.2, 0, 1.28, 0.72, 4, rf_m, math.pi / 4)
        if extra == "press":
            b.add_cylinder(0.85, 0.1, 0.2, 0.28, 0.28, 0.45, 8, b.get_material("bronze", T_BRONZE))
        elif extra == "powder":
            b.add_cylinder(-0.45, 0.9, -0.35, 0.24, 0.18, 1.35, 8, b.get_material("dark", D_OBS))
        elif extra == "logs":
            b.add_box(0, 0.18, 0.92, 1.0, 0.26, 0.3, b.get_material("wood", T_WOOD))
        return b

    out["woodcutter"] = trojan_hall(T_BRONZE, "logs")
    out["forester"] = trojan_hall(T_AZURE)
    out["sawmill"] = trojan_hall(T_GOLD, "logs")
    out["farm"] = trojan_hall(T_GOLD)
    out["oil_press"] = trojan_hall(T_AZURE, "press")
    out["powder_mill"] = trojan_hall(T_BRONZE, "powder")
    out["mine"] = trojan_hall(T_BRONZE, "powder")
    out["smelter"] = trojan_hall(T_GOLD, "powder")
    out["weaponsmith"] = trojan_hall(T_GOLD, "powder")
    out["storage_yard"] = trojan_hall(T_BRONZE)
    out["residence"] = trojan_hall(T_GOLD)
    return out


def build_trojan_unit(kind: str) -> GlbBuilder:
    b = GlbBuilder()
    tunic = b.get_material("tunic", T_GOLD if kind in ("swordsman", "bowman") else T_MARBLE)
    skin = b.get_material("skin", T_SKIN)
    bronze = b.get_material("bronze", T_BRONZE, roughness=0.35, metallic=0.6)
    b.add_cylinder(0, 0.05, 0, 0.22, 0.17, 0.68, 8, tunic)
    b.add_cylinder(0, 0.75, 0, 0.15, 0.15, 0.28, 8, skin)
    if kind == "swordsman":
        b.add_cylinder(-0.26, 0.52, 0.14, 0.26, 0.26, 0.08, 10, bronze)  # Hoplite shield
        b.add_cylinder(0.26, 0.25, 0.14, 0.03, 0.03, 1.05, 6, bronze)   # Spear
        b.add_box(0, 1.12, 0, 0.08, 0.16, 0.34, b.get_material("team_banner", T_GOLD))
    elif kind == "bowman":
        b.add_box(0.24, 0.58, 0.18, 0.06, 0.72, 0.12, bronze)
    elif kind == "pioneer":
        add_flag(b, 0.24, 0.25, 0, T_WOOD, T_GOLD, 0.95)
    return b


# ═══════════════════════════════════════════════════════════════════
# DARK TRIBE
# ═══════════════════════════════════════════════════════════════════

def build_dark_buildings() -> dict[str, GlbBuilder]:
    out: dict[str, GlbBuilder] = {}

    # Castle — Dark Fortress
    c = GlbBuilder()
    ob = c.get_material("obsidian", D_OBS, roughness=0.45, metallic=0.3)
    vi = c.get_material("team_banner", D_VIOLET, roughness=0.3)
    gl = c.get_material("glow", D_GLOW, roughness=0.2)
    c.add_box(0, 0.2, 0, 2.9, 0.4, 2.9, ob)
    c.add_cylinder(0, 0.4, 0, 1.15, 0.65, 2.3, 6, ob)
    c.add_cone(0, 2.7, 0, 0.65, 1.3, 6, vi)
    for ox, oz in [(-1.15, -1.15), (1.15, -1.15), (-1.15, 1.15), (1.15, 1.15)]:
        c.add_cone(ox, 0.2, oz, 0.36, 2.5, 5, ob)
    c.add_box(0, 1.5, 0.95, 0.35, 0.65, 0.12, gl)
    out["castle"] = c

    # Guard Tower — Obsidian Obelisk
    t = GlbBuilder()
    ob = t.get_material("obsidian", D_OBS, roughness=0.45, metallic=0.3)
    gl = t.get_material("team_banner", D_GLOW, roughness=0.2)
    t.add_cone(0, 0.0, 0, 0.75, 3.3, 5, ob)
    t.add_box(0, 3.45, 0, 0.35, 0.35, 0.35, gl)
    out["guard_tower"] = t

    # Barracks — Demon Gate
    bk = GlbBuilder()
    ob = bk.get_material("obsidian", D_OBS, roughness=0.45, metallic=0.3)
    gl = bk.get_material("team_banner", D_VIOLET, roughness=0.25)
    bk.add_box(-0.75, 1.0, 0, 0.55, 2.0, 0.7, ob)
    bk.add_box(0.75, 1.0, 0, 0.55, 2.0, 0.7, ob)
    bk.add_box(0, 2.1, 0, 2.2, 0.45, 0.85, ob)
    bk.add_box(0, 1.0, 0, 0.95, 1.65, 0.14, gl)
    out["barracks"] = bk

    def dark_spire(extra: str = "") -> GlbBuilder:
        b = GlbBuilder()
        ob_m = b.get_material("obsidian", D_OBS, roughness=0.45, metallic=0.3)
        ash_m = b.get_material("ash", D_ASH)
        vi_m = b.get_material("team_banner", D_VIOLET)
        b.add_box(0, 0.5, 0, 1.55, 1.0, 1.45, ash_m)
        b.add_cone(0, 1.0, 0, 1.15, 1.15, 5, ob_m)
        if extra == "mushroom":
            for ox, oz in [(-0.5, 0.95), (0.35, 0.95)]:
                b.add_cylinder(ox, 0.0, oz, 0.1, 0.08, 0.38, 6, ash_m)
                b.add_cone(ox, 0.38, oz, 0.32, 0.22, 8, vi_m)
        elif extra == "crystal":
            b.add_cone(0, 2.1, 0, 0.28, 0.7, 5, b.get_material("glow", D_GLOW))
        elif extra == "moss":
            b.add_box(0, 0.12, 0.95, 1.2, 0.24, 0.45, b.get_material("moss", D_MOSS))
        return b

    out["woodcutter"] = dark_spire("moss")
    out["forester"] = dark_spire("moss")
    out["sawmill"] = dark_spire()
    out["farm"] = dark_spire("mushroom")
    out["mushroom_farm"] = dark_spire("mushroom")
    out["dark_garden"] = dark_spire("moss")
    out["dark_temple"] = dark_spire("crystal")
    out["mine"] = dark_spire("crystal")
    out["smelter"] = dark_spire("crystal")
    out["weaponsmith"] = dark_spire("crystal")
    out["storage_yard"] = dark_spire()
    out["residence"] = dark_spire()
    return out


def build_dark_unit(kind: str) -> GlbBuilder:
    b = GlbBuilder()
    ob = b.get_material("tunic", D_OBS, roughness=0.45, metallic=0.3)
    ash = b.get_material("ash", D_ASH)
    vi = b.get_material("team_banner", D_GLOW, roughness=0.2)
    b.add_cylinder(0, 0.05, 0, 0.24, 0.16, 0.72, 6, ob)
    b.add_cylinder(0, 0.78, 0, 0.14, 0.14, 0.26, 6, ash)
    if kind == "swordsman":
        b.add_box(0.25, 0.62, 0.20, 0.07, 0.62, 0.09, vi)   # Glowing shadow blade
        b.add_cone(0, 1.04, 0, 0.18, 0.24, 5, ob)          # Spiked helm
    elif kind == "bowman":
        b.add_box(0.24, 0.58, 0.18, 0.06, 0.72, 0.12, vi)
    elif kind == "pioneer":
        add_flag(b, 0.24, 0.25, 0, D_OBS, D_VIOLET, 0.95)
    return b


def export_faction(name: str, buildings: dict[str, GlbBuilder], unit_fn) -> int:
    out_b = ROOT / "assets" / "models" / name / "buildings"
    out_u = ROOT / "assets" / "models" / name / "units"
    for b_name, builder in buildings.items():
        builder.export(out_b / f"{b_name}.glb")
    for u_name in ("swordsman", "bowman", "settler", "pioneer"):
        unit_fn(u_name).export(out_u / f"{u_name}.glb")
    return len(buildings) + 4


def main() -> None:
    total = 0
    total += export_faction("mayans", build_mayan_buildings(), build_mayan_unit)
    total += export_faction("trojans", build_trojan_buildings(), build_trojan_unit)
    total += export_faction("dark", build_dark_buildings(), build_dark_unit)
    print(f"Generated {total} glTF 2.0 (.glb) models across mayans, trojans, and dark!")


if __name__ == "__main__":
    main()
