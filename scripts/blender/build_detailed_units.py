"""
S4WN — Blender 4.0 Detailed Articulated Medieval Settlers & Soldiers Generator

Generates all 20 stylized, charming Settlers-IV-inspired character .glb models
across all 5 factions with real hierarchical joint pivots:
  J_Pelvis -> J_Torso -> J_Head, J_ShoulderL, J_ShoulderR
           -> J_HipL, J_HipR

UnitRenderer.ts animates these joints smoothly at 60 FPS for playful walking,
carrying crates between raised arms, bending down for pickup/putdown,
enthusiastic hammering/chopping, combat slashes, and idle look-around.

Usage:
  blender --background --python scripts/blender/build_detailed_units.py
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import build_blender_assets as gen

MODELS_DIR = gen.MODELS_DIR


def make_joint(name, loc, parent=None):
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = "PLAIN_AXES"
    empty.empty_display_size = 0.05
    bpy.context.collection.objects.link(empty)
    empty.location = Vector(loc)
    if parent is not None:
        empty.parent = parent
    return empty


def attach_part(obj, parent):
    obj.parent = parent
    return obj


def build_articulated_unit(nation, kind, mats):
    """Build a richly detailed, charming Settlers-IV-style medieval character with hierarchical joints."""
    skin = mats["skin"]
    rosy = gen.get_color_mat("rosy_cheek", (0.76, 0.34, 0.28, 1.0), roughness=0.72)
    eye_dark = gen.get_color_mat("eye_dark", (0.04, 0.03, 0.03, 1.0), roughness=0.2)
    hair = gen.get_color_mat(
        f"{nation}_hair",
        (0.55, 0.34, 0.12, 1.0) if nation == "vikings" else (0.16, 0.09, 0.05, 1.0),
        roughness=0.82,
    )
    white_shirt = gen.get_color_mat("linen_shirt", (0.78, 0.72, 0.60, 1.0), roughness=0.85)
    buckle_gold = mats["accent"]
    leather = mats["leather"]
    boot_mat = gen.get_color_mat("boot_leather", (0.14, 0.08, 0.04, 1.0), roughness=0.78)
    tunic = mats["tunic"]
    banner = mats["banner"]
    metal = mats["metal"]
    wood = mats["dark_wood"]

    # ── Root Pelvis Joint (center of mass, height ~0.44m) ────────────
    j_pelvis = make_joint("J_Pelvis", (0, 0, 0.44))

    # ── Legs (HipL / HipR joints at pelvis) ──────────────────────────
    for side, sx in (("L", -0.11), ("R", 0.11)):
        j_hip = make_joint(f"J_Hip{side}", (sx, 0, 0.0), j_pelvis)
        # Trousers upper leg
        attach_part(gen.add_cylinder(f"thigh_{side}", 0.078, 0.072, 0.22, (0, 0, -0.11), leather, segs=10), j_hip)
        # Cuffed medieval leather boot
        attach_part(gen.add_cylinder(f"boot_cuff_{side}", 0.084, 0.078, 0.07, (0, 0, -0.23), boot_mat, segs=10), j_hip)
        attach_part(gen.add_cylinder(f"boot_shin_{side}", 0.072, 0.074, 0.15, (0, 0, -0.33), boot_mat, segs=10), j_hip)
        attach_part(gen.add_sphere(f"boot_toe_{side}", 0.072, (0, -0.05, -0.39), boot_mat, segs=10, rings=6, scale=(0.95, 1.45, 0.65)), j_hip)

    # ── Torso Joint (bends forward for pickup/work, twists for attack) ─
    j_torso = make_joint("J_Torso", (0, 0, 0.04), j_pelvis)

    # Charming heroic-chubby tunic torso + skirt hem + linen collar + leather belt & gold buckle
    attach_part(gen.add_cylinder("tunic_skirt", 0.23, 0.19, 0.18, (0, 0, 0.04), tunic, segs=12), j_torso)
    attach_part(gen.add_cylinder("tunic_chest", 0.19, 0.21, 0.34, (0, 0, 0.26), tunic, segs=12), j_torso)
    attach_part(gen.add_cylinder("collar", 0.15, 0.14, 0.07, (0, 0, 0.44), white_shirt, segs=12), j_torso)
    attach_part(gen.add_cylinder("belt", 0.215, 0.215, 0.065, (0, 0, 0.11), leather, segs=12), j_torso)
    attach_part(gen.add_box("belt_buckle", (0.08, 0.04, 0.07), (0, -0.21, 0.11), buckle_gold, bevel=0.01), j_torso)
    # Shoulder pauldron trim / tunic trim stripe
    attach_part(gen.add_box("tabard_front", (0.14, 0.04, 0.30), (0, -0.195, 0.16), banner, bevel=0.01), j_torso)

    # ── Head Joint (looks around on idle, bobs on walk) ──────────────
    j_head = make_joint("J_Head", (0, 0, 0.48), j_torso)
    # Sculpted expressive Settlers-style head
    attach_part(gen.add_sphere("head", 0.175, (0, 0, 0.14), skin, segs=14, rings=10, scale=(0.96, 1.0, 1.04)), j_head)
    # Cute rounded nose + rosy cheeks + eyes + brows
    attach_part(gen.add_sphere("nose", 0.036, (0, -0.175, 0.125), skin, segs=8, rings=6, scale=(1.0, 1.25, 0.9)), j_head)
    for side, sx in (("L", -0.058), ("R", 0.058)):
        attach_part(gen.add_sphere(f"eye_{side}", 0.022, (sx, -0.155, 0.165), eye_dark, segs=8, rings=6), j_head)
        attach_part(gen.add_box(f"brow_{side}", (0.048, 0.02, 0.016), (sx, -0.162, 0.20), hair, rot=(0, 0, 0.12 if side == "L" else -0.12), bevel=0.005), j_head)
        attach_part(gen.add_sphere(f"cheek_{side}", 0.032, (sx * 1.45, -0.135, 0.11), rosy, segs=8, rings=6, scale=(1.1, 0.5, 0.8)), j_head)
        attach_part(gen.add_sphere(f"ear_{side}", 0.034, (sx * 2.8, 0.0, 0.13), skin, segs=8, rings=6, scale=(0.55, 0.85, 1.1)), j_head)

    # Beard / mustache for Vikings & older workers
    if nation == "vikings" or kind in ("pioneer", "swordsman"):
        attach_part(gen.add_sphere("mustache", 0.055, (0, -0.155, 0.08), hair, segs=10, rings=6, scale=(1.65, 0.65, 0.55)), j_head)
        if nation == "vikings":
            attach_part(gen.add_cylinder("beard", 0.095, 0.035, 0.16, (0, -0.12, 0.01), hair, segs=10), j_head)

    # ── Left & Right Arm Joints (ShoulderL / ShoulderR) ──────────────
    j_arm_l = make_joint("J_ShoulderL", (-0.24, 0, 0.37), j_torso)
    j_arm_r = make_joint("J_ShoulderR", (0.24, 0, 0.37), j_torso)

    for side, j_arm in (("L", j_arm_l), ("R", j_arm_r)):
        # Puffed medieval sleeve + forearm + gloved hand
        attach_part(gen.add_sphere(f"sleeve_puff_{side}", 0.095, (0, 0, 0.0), tunic, segs=10, rings=8), j_arm)
        attach_part(gen.add_cylinder(f"upper_arm_{side}", 0.062, 0.056, 0.18, (0, 0, -0.11), white_shirt, segs=10), j_arm)
        attach_part(gen.add_cylinder(f"forearm_{side}", 0.055, 0.048, 0.16, (0, -0.02, -0.25), leather, segs=10, rot=(0.18, 0, 0)), j_arm)
        attach_part(gen.add_sphere(f"hand_{side}", 0.054, (0, -0.04, -0.34), skin, segs=10, rings=8), j_arm)

    # ── Role-Specific Headgear, Backpacks & Equipment ────────────────
    if kind == "swordsman":
        # Sculpted steel helmet with brow guard, cheek plates & dramatic crest plume
        attach_part(gen.add_sphere("helm_dome", 0.195, (0, 0.01, 0.19), metal, segs=14, rings=8, scale=(1.0, 1.05, 0.82)), j_head)
        attach_part(gen.add_cylinder("helm_rim", 0.20, 0.20, 0.045, (0, 0.01, 0.18), buckle_gold, segs=14), j_head)
        attach_part(gen.add_box("crest_base", (0.045, 0.26, 0.05), (0, 0.02, 0.34), buckle_gold, bevel=0.01), j_head)
        attach_part(gen.add_sphere("plume", 0.085, (0, 0.03, 0.40), banner, segs=12, rings=8, scale=(0.45, 1.95, 0.85)), j_head)
        # Flowing heroic cape on torso
        attach_part(gen.add_box("cape", (0.36, 0.04, 0.48), (0, 0.21, 0.14), banner, rot=(0.14, 0, 0), bevel=0.015), j_torso)
        # Curved heater/round shield on left arm
        attach_part(gen.add_cylinder("shield_body", 0.25, 0.24, 0.05, (-0.06, -0.10, -0.22), banner, segs=14, rot=(math.pi * 0.5, 0, 0.45)), j_arm_l)
        attach_part(gen.add_cylinder("shield_rim", 0.26, 0.26, 0.035, (-0.06, -0.095, -0.22), buckle_gold, segs=14, rot=(math.pi * 0.5, 0, 0.45)), j_arm_l)
        attach_part(gen.add_sphere("shield_boss", 0.075, (-0.09, -0.14, -0.22), metal, segs=10, rings=6), j_arm_l)
        # Forged broadsword / Viking axe in right hand
        attach_part(gen.add_cylinder("sword_grip", 0.025, 0.025, 0.14, (0, -0.06, -0.35), leather, segs=8, rot=(math.pi * 0.35, 0, 0)), j_arm_r)
        attach_part(gen.add_box("sword_guard", (0.16, 0.035, 0.035), (0, -0.12, -0.32), buckle_gold, bevel=0.008), j_arm_r)
        attach_part(gen.add_box("sword_blade", (0.05, 0.018, 0.54), (0, -0.30, -0.18), metal, rot=(-1.12, 0, 0), bevel=0.006), j_arm_r)

    elif kind == "bowman":
        # Feathered archer's cap + leather quiver with fletched arrows + recurve bow
        attach_part(gen.add_cylinder("archer_hat", 0.19, 0.10, 0.18, (0, 0.02, 0.27), tunic, segs=12, rot=(-0.18, 0, 0)), j_head)
        attach_part(gen.add_box("feather", (0.03, 0.05, 0.22), (0.14, 0.05, 0.35), banner, rot=(-0.3, 0.35, 0), bevel=0.01), j_head)
        attach_part(gen.add_cylinder("quiver", 0.075, 0.06, 0.38, (0.09, 0.22, 0.22), leather, segs=10, rot=(0.16, -0.28, 0)), j_torso)
        for i in range(3):
            attach_part(gen.add_cylinder(f"arrow_{i}", 0.012, 0.012, 0.14, (0.05 + i * 0.035, 0.24, 0.44), white_shirt, segs=6, rot=(0.16, -0.28, 0)), j_torso)
        # Recurve bow in left hand
        attach_part(gen.add_cylinder("bow_u", 0.024, 0.018, 0.38, (-0.02, -0.10, -0.18), wood, segs=8, rot=(0.35, 0, 0)), j_arm_l)
        attach_part(gen.add_cylinder("bow_l", 0.024, 0.018, 0.38, (-0.02, -0.10, -0.48), wood, segs=8, rot=(-0.35, 0, 0)), j_arm_l)

    elif kind == "pioneer":
        # Wide-brimmed traveler's hat + heavy leather expedition backpack + steel boundary spade
        attach_part(gen.add_cylinder("hat_brim", 0.27, 0.27, 0.03, (0, 0, 0.24), leather, segs=14), j_head)
        attach_part(gen.add_cylinder("hat_crown", 0.155, 0.125, 0.14, (0, 0, 0.32), leather, segs=12), j_head)
        attach_part(gen.add_cylinder("hat_band", 0.16, 0.16, 0.03, (0, 0, 0.27), banner, segs=12), j_head)
        attach_part(gen.add_box("backpack", (0.28, 0.17, 0.32), (0, 0.21, 0.22), leather, bevel=0.04), j_torso)
        attach_part(gen.add_cylinder("bedroll", 0.065, 0.065, 0.30, (0, 0.22, 0.40), banner, segs=10, rot=(0, math.pi * 0.5, 0)), j_torso)
        # Boundary spade in right hand
        attach_part(gen.add_cylinder("spade_shaft", 0.024, 0.024, 0.78, (0, -0.06, -0.26), wood, segs=8, rot=(0.25, 0, 0)), j_arm_r)
        attach_part(gen.add_box("spade_blade", (0.15, 0.025, 0.18), (0, -0.16, 0.12), metal, rot=(0.25, 0, 0), bevel=0.01), j_arm_r)

    elif kind == "geologist":
        # Miner's brass-rimmed helmet with glowing lamp + heavy ore satchel + prospecting hammer
        helm_brass = gen.get_color_mat("geo_brass", (0.76, 0.56, 0.16, 1.0), roughness=0.35, metallic=0.65)
        lamp_glow = gen.get_color_mat("geo_lamp", (1.0, 0.88, 0.42, 1.0), roughness=0.2, emission=(1.0, 0.82, 0.30, 1.0), emission_strength=2.2)
        attach_part(gen.add_sphere("geo_helm", 0.195, (0, 0.01, 0.21), helm_brass, segs=14, rings=8, scale=(1.02, 1.06, 0.78)), j_head)
        attach_part(gen.add_cylinder("geo_brim", 0.23, 0.23, 0.03, (0, -0.02, 0.20), leather, segs=14), j_head)
        attach_part(gen.add_sphere("geo_lamp", 0.048, (0, -0.19, 0.25), lamp_glow, segs=10, rings=6), j_head)
        attach_part(gen.add_box("ore_pack", (0.28, 0.18, 0.30), (0, 0.21, 0.20), leather, bevel=0.04), j_torso)
        attach_part(gen.add_sphere("ore_nugget", 0.075, (0.04, 0.26, 0.36), helm_brass, segs=8, rings=6), j_torso)
        attach_part(gen.add_cylinder("hammer_shaft", 0.022, 0.022, 0.58, (0, -0.08, -0.24), wood, segs=8, rot=(0.45, 0, 0)), j_arm_r)
        attach_part(gen.add_box("hammer_head", (0.22, 0.08, 0.09), (0, -0.22, -0.02), metal, rot=(0.45, 0, 0), bevel=0.015), j_arm_r)

    elif kind == "thief":
        # Dark hooded cloak, shadow mask, bulging loot sack & belt dagger
        cloak_dark = gen.get_color_mat("thief_cloak", (0.10, 0.11, 0.16, 1.0), roughness=0.88)
        attach_part(gen.add_sphere("thief_hood", 0.215, (0, 0.03, 0.19), cloak_dark, segs=14, rings=10, scale=(1.04, 1.15, 1.02)), j_head)
        attach_part(gen.add_box("thief_mask", (0.18, 0.05, 0.07), (0, -0.165, 0.10), cloak_dark, bevel=0.01), j_head)
        attach_part(gen.add_box("thief_cape", (0.38, 0.05, 0.50), (0, 0.21, 0.12), cloak_dark, rot=(0.16, 0, 0), bevel=0.02), j_torso)
        attach_part(gen.add_sphere("loot_sack", 0.17, (0.06, 0.27, 0.22), leather, segs=10, rings=8, scale=(1.0, 0.9, 1.25)), j_torso)
        attach_part(gen.add_box("dagger_blade", (0.03, 0.015, 0.26), (0, -0.18, -0.26), metal, rot=(-1.1, 0, 0), bevel=0.005), j_arm_r)

    elif kind == "gardener":
        # Sunlit straw hat with flower band, emerald apron & garden spade
        straw = gen.get_color_mat("straw_hat", (0.86, 0.74, 0.36, 1.0), roughness=0.92)
        emerald = gen.get_color_mat("garden_green", (0.16, 0.56, 0.22, 1.0), roughness=0.82)
        blossom = gen.get_color_mat("hat_blossom", (0.94, 0.32, 0.38, 1.0), roughness=0.72)
        attach_part(gen.add_cylinder("straw_brim", 0.29, 0.29, 0.028, (0, 0, 0.24), straw, segs=16), j_head)
        attach_part(gen.add_cylinder("straw_crown", 0.16, 0.13, 0.13, (0, 0, 0.31), straw, segs=12), j_head)
        attach_part(gen.add_cylinder("straw_band", 0.165, 0.165, 0.032, (0, 0, 0.265), emerald, segs=12), j_head)
        attach_part(gen.add_sphere("hat_flower", 0.045, (0.16, -0.05, 0.28), blossom, segs=8, rings=6), j_head)
        attach_part(gen.add_box("garden_apron", (0.24, 0.05, 0.34), (0, -0.20, 0.14), emerald, bevel=0.01), j_torso)
        attach_part(gen.add_cylinder("gspade_shaft", 0.022, 0.022, 0.76, (0, -0.06, -0.25), wood, segs=8, rot=(0.24, 0, 0)), j_arm_r)
        attach_part(gen.add_box("gspade_blade", (0.14, 0.025, 0.17), (0, -0.15, 0.12), metal, rot=(0.24, 0, 0), bevel=0.01), j_arm_r)

    else:
        # Charming medieval Settler / Carrier: soft cloth beret/cap + hair fringe + leather messenger satchel
        attach_part(gen.add_sphere("hair_back", 0.175, (0, 0.04, 0.16), hair, segs=12, rings=8, scale=(1.02, 0.95, 0.92)), j_head)
        attach_part(gen.add_sphere("cloth_cap", 0.185, (0, 0.02, 0.24), white_shirt, segs=12, rings=8, scale=(1.05, 1.12, 0.62)), j_head)
        attach_part(gen.add_box("satchel", (0.20, 0.12, 0.20), (0, 0.19, 0.14), leather, bevel=0.03), j_torso)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    specialists_only = "--specialists-only" in argv
    total = 0
    max_kb = 0.0

    if not specialists_only:
        for nation in gen.NATION_THEMES.keys():
            for kind in gen.UNITS:
                gen.reset_scene()
                mats = gen.make_nation_mats(nation)
                build_articulated_unit(nation, kind, mats)
                out = os.path.join(MODELS_DIR, nation, "units", f"{kind}.glb")
                gen.export_glb(out)
                kb = os.path.getsize(out) / 1024.0
                max_kb = max(max_kb, kb)
                total += 1
            print(f"[Blender Units] Generated {nation}: 4 articulated units (max={max_kb:.1f} KB)")

    spec_dir = os.path.join(MODELS_DIR, "specialists")
    os.makedirs(spec_dir, exist_ok=True)
    for sk in ("geologist", "thief", "gardener"):
        gen.reset_scene()
        mats = gen.make_nation_mats("romans")
        build_articulated_unit("romans", sk, mats)
        out = os.path.join(spec_dir, f"{sk}.glb")
        gen.export_glb(out)
        kb = os.path.getsize(out) / 1024.0
        max_kb = max(max_kb, kb)
        total += 1
        print(f"[Blender Specialists] Generated {sk}.glb ({kb:.1f} KB)")

    print(f"\n✅ Generated {total} articulated Settlers-style units (max={max_kb:.1f} KB)")


if __name__ == "__main__":
    main()
