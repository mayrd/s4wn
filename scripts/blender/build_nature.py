"""
S4WN — Blender 4.0 High-Detail Painterly Nature Models Generator

Generates 5 sculpted, painterly-textured nature .glb models under assets/models/nature/:
  pine_tree.glb, oak_tree.glb, meadow_bush.glb, mountain_boulder.glb, stone_bridge.glb

Usage:
  blender --background --python scripts/blender/build_nature.py
"""

import math
import os
import sys
import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import build_blender_assets as gen
import build_resources as resgen

NATURE_MODELS_DIR = os.path.join(gen.MODELS_DIR, "nature")
os.makedirs(NATURE_MODELS_DIR, exist_ok=True)


def build_pine_tree(tex):
    bark = resgen.make_res_mat("pine_bark", tex, "bark", roughness=0.90)
    pine_dark = resgen.make_simple_mat("pine_needles_dark", (0.11, 0.30, 0.12, 1.0), roughness=0.84)
    pine_mid = resgen.make_simple_mat("pine_needles_mid", (0.16, 0.42, 0.16, 1.0), roughness=0.82)
    pine_tip = resgen.make_simple_mat("pine_needles_tip", (0.24, 0.52, 0.20, 1.0), roughness=0.80)

    # Tapered bark trunk + roots
    gen.add_cylinder("trunk", 0.18, 0.08, 1.45, (0, 0, 0.72), bark, segs=10)
    for i in range(4):
        ang = (i / 4) * math.pi * 2 + 0.3
        gen.add_cylinder(f"root_{i}", 0.09, 0.04, 0.35, (math.cos(ang) * 0.18, math.sin(ang) * 0.18, 0.10), bark, rot=(math.sin(ang) * 0.8, -math.cos(ang) * 0.8, 0), segs=6)

    # 4 sculpted overlapping pine bough tiers with subtle star/fluted branch clusters
    tiers = [
        (0.95, 0.88, 0.22, 0.72, pine_dark),
        (1.45, 0.72, 0.18, 0.65, pine_mid),
        (1.90, 0.54, 0.14, 0.58, pine_mid),
        (2.30, 0.36, 0.01, 0.54, pine_tip),
    ]
    for idx, (z, r_bot, r_top, h, mat) in enumerate(tiers):
        gen.add_cylinder(f"tier_{idx}", r_bot, r_top, h, (0, 0, z), mat, rot=(0, 0, idx * 0.45), segs=8)
        # Bough clusters poking outward
        for k in range(5):
            a = (k / 5) * math.pi * 2 + idx * 0.6
            gen.add_sphere(
                f"bough_{idx}_{k}",
                r_bot * 0.38,
                (math.cos(a) * r_bot * 0.55, math.sin(a) * r_bot * 0.55, z - h * 0.18),
                mat,
                segs=7,
                rings=5,
                scale=(1.2, 1.0, 0.55),
            )


def build_oak_tree(tex):
    bark = resgen.make_res_mat("oak_bark", tex, "bark", roughness=0.88)
    leaf_dark = resgen.make_simple_mat("oak_leaf_dark", (0.18, 0.42, 0.14, 1.0), roughness=0.82)
    leaf_mid = resgen.make_simple_mat("oak_leaf_mid", (0.28, 0.56, 0.20, 1.0), roughness=0.80)
    leaf_sun = resgen.make_simple_mat("oak_leaf_sun", (0.42, 0.68, 0.24, 1.0), roughness=0.78)

    # Gnarled oak trunk + forked upper branches
    gen.add_cylinder("oak_trunk", 0.24, 0.16, 1.15, (0, 0, 0.57), bark, segs=10)
    for i in range(3):
        a = (i / 3) * math.pi * 2
        gen.add_cylinder(f"branch_{i}", 0.11, 0.06, 0.65, (math.cos(a) * 0.22, math.sin(a) * 0.22, 1.18), bark, rot=(math.sin(a) * 0.55, -math.cos(a) * 0.55, 0), segs=7)

    # Lush multi-lobed sunlit broadleaf crown
    clusters = [
        (0.0, 0.0, 1.65, 0.68, (1.1, 1.05, 0.82), leaf_mid),
        (-0.48, 0.22, 1.48, 0.48, (1.05, 0.95, 0.80), leaf_dark),
        (0.46, -0.24, 1.50, 0.50, (1.0, 1.05, 0.82), leaf_dark),
        (0.22, 0.45, 1.56, 0.46, (1.0, 1.0, 0.84), leaf_mid),
        (-0.28, -0.42, 1.46, 0.44, (1.05, 0.95, 0.82), leaf_dark),
        (0.10, 0.06, 2.04, 0.46, (1.15, 1.05, 0.72), leaf_sun),
    ]
    for i, (x, y, z, r, sc, mat) in enumerate(clusters):
        gen.add_sphere(f"crown_{i}", r, (x, y, z), mat, segs=10, rings=7, scale=sc)


def build_meadow_bush(tex):
    leaf_dark = resgen.make_simple_mat("bush_dark", (0.16, 0.40, 0.15, 1.0), roughness=0.84)
    leaf_mid = resgen.make_simple_mat("bush_mid", (0.24, 0.52, 0.18, 1.0), roughness=0.82)
    berry = resgen.make_simple_mat("bush_berry", (0.86, 0.16, 0.18, 1.0), roughness=0.32)

    gen.add_sphere("bush_main", 0.44, (0, 0, 0.34), leaf_mid, segs=10, rings=7, scale=(1.15, 1.0, 0.82))
    gen.add_sphere("bush_l", 0.32, (-0.32, 0.14, 0.25), leaf_dark, segs=8, rings=6, scale=(1.0, 1.05, 0.78))
    gen.add_sphere("bush_r", 0.30, (0.34, -0.12, 0.24), leaf_dark, segs=8, rings=6, scale=(1.05, 0.95, 0.76))
    gen.add_sphere("bush_top", 0.26, (0.04, 0.06, 0.56), leaf_mid, segs=8, rings=6, scale=(1.1, 1.0, 0.72))

    # Bright red woodland berries nestled on the shrub
    for i, (bx, by, bz) in enumerate(((-0.22, -0.28, 0.42), (0.24, 0.26, 0.44), (-0.06, 0.38, 0.36), (0.36, 0.04, 0.32), (0.08, -0.34, 0.38))):
        gen.add_sphere(f"berry_{i}", 0.045, (bx, by, bz), berry, segs=6, rings=4)


def build_mountain_boulder(tex):
    stone_a = resgen.make_res_mat("boulder_a", tex, "stone", roughness=0.90)
    stone_b = resgen.make_res_mat("boulder_b", tex, "stone", roughness=0.92, tint=(0.82, 0.80, 0.76, 1.0))
    moss = resgen.make_simple_mat("boulder_moss", (0.24, 0.46, 0.18, 1.0), roughness=0.88)

    gen.add_sphere("rock_main", 0.52, (0, 0, 0.34), stone_a, segs=7, rings=5, scale=(1.22, 0.98, 0.76))
    gen.add_sphere("rock_side", 0.34, (0.42, 0.18, 0.22), stone_b, segs=6, rings=4, scale=(1.0, 1.1, 0.72))
    gen.add_sphere("rock_small", 0.24, (-0.42, -0.22, 0.16), stone_b, segs=6, rings=4, scale=(1.15, 0.9, 0.68))
    gen.add_sphere("moss_cap", 0.32, (-0.06, 0.08, 0.64), moss, segs=8, rings=5, scale=(1.1, 0.9, 0.28))


def build_stone_bridge(tex):
    stone = resgen.make_res_mat("bridge_stone", tex, "stone", roughness=0.86)
    cobble = resgen.make_res_mat("bridge_cobble", tex, "stone", roughness=0.88, tint=(0.84, 0.80, 0.74, 1.0))
    wood = resgen.make_res_mat("bridge_trim", tex, "planks", roughness=0.80)

    # Gently arched cobblestone bridge deck (3 segments)
    gen.add_box("deck_mid", (1.6, 1.4, 0.22), (0, 0, 0.42), cobble, bevel=0.02)
    gen.add_box("deck_s", (1.6, 1.2, 0.20), (0, -1.22, 0.24), cobble, rot=(0.24, 0, 0), bevel=0.02)
    gen.add_box("deck_n", (1.6, 1.2, 0.20), (0, 1.22, 0.24), cobble, rot=(-0.24, 0, 0), bevel=0.02)

    # Side cut-stone parapets + 6 capped stone bollards + timber rail
    for side in (-1, 1):
        sx = side * 0.76
        gen.add_box(f"wall_m_{side}", (0.18, 1.45, 0.44), (sx, 0, 0.66), stone, bevel=0.02)
        gen.add_box(f"wall_s_{side}", (0.18, 1.22, 0.40), (sx, -1.22, 0.46), stone, rot=(0.24, 0, 0), bevel=0.02)
        gen.add_box(f"wall_n_{side}", (0.18, 1.22, 0.40), (sx, 1.22, 0.46), stone, rot=(-0.24, 0, 0), bevel=0.02)
        for py, pz in ((-1.75, 0.42), (0.0, 0.74), (1.75, 0.42)):
            gen.add_box(f"post_{side}_{py}", (0.28, 0.28, 0.62), (sx, py, pz), stone, bevel=0.025)
        gen.add_box(f"rail_{side}", (0.12, 1.42, 0.08), (sx, 0, 0.92), wood, bevel=0.01)


NATURE_BUILDERS = {
    "pine_tree": build_pine_tree,
    "oak_tree": build_oak_tree,
    "meadow_bush": build_meadow_bush,
    "mountain_boulder": build_mountain_boulder,
    "stone_bridge": build_stone_bridge,
}


def main():
    print(f"Generating 5 sculpted painterly Blender nature GLBs -> {NATURE_MODELS_DIR}")
    tex_paths = resgen.ensure_resource_textures()
    for name, fn in NATURE_BUILDERS.items():
        resgen.clear_scene()
        fn(tex_paths)
        out_path = os.path.join(NATURE_MODELS_DIR, f"{name}.glb")
        resgen.finalize_and_export(name, out_path)
    print("Done generating all 5 nature GLBs!")


if __name__ == "__main__":
    main()
