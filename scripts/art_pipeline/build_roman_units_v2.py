#!/usr/bin/env python3
"""
S4WN Art Pipeline (Milestone 4) — "Wuselfaktor" Articulated Roman Units (Blender 4.0)

Rebuilds all 4 Roman unit .glb models under assets/models/romans/units/:
  - settler.glb   (Roman civilian carrier/worker: linen tunic, crimson sash, leather apron, cap)
  - pioneer.glb   (Roman border surveyor: olive cloak, field hat, scroll backpack & boundary stake)
  - swordsman.glb (Roman Legionary: lorica segmentata, crested galea helmet, scutum shield, gladius)
  - bowman.glb    (Roman Auxiliary Archer: hooded tunic, quiver with feathered arrows, recurve bow)

Every unit exports the exact hierarchical joint rig driven at 60 FPS by UnitRenderer.ts:
  J_Pelvis -> { J_Torso -> { J_Head, J_ShoulderL, J_ShoulderR }, J_HipL, J_HipR }
and is optimized via scripts/art_pipeline/optimize_glb.mjs.

Usage:
  blender --background --python scripts/art_pipeline/build_roman_units_v2.py
"""

import math
import os
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "assets", "models", "romans", "units")
OPTIMIZER = os.path.join(ROOT, "scripts", "art_pipeline", "optimize_glb.mjs")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name: str, color, roughness: float = 0.72, metallic: float = 0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return m


def palette():
    return {
        "skin": mat("Skin", (0.86, 0.66, 0.50), 0.68),
        "hair": mat("Hair", (0.22, 0.14, 0.09), 0.85),
        "tunic_cream": mat("TunicCream", (0.84, 0.77, 0.64), 0.82),
        "tunic_olive": mat("TunicOlive", (0.36, 0.44, 0.24), 0.82),
        "crimson": mat("RomanCrimson", (0.58, 0.09, 0.09), 0.72),
        "leather": mat("Leather", (0.32, 0.20, 0.11), 0.76),
        "dark_leather": mat("DarkLeather", (0.18, 0.11, 0.07), 0.78),
        "straw": mat("StrawHat", (0.78, 0.64, 0.34), 0.86),
        "steel": mat("RomanSteel", (0.76, 0.78, 0.84), 0.34, metallic=0.48),
        "gold": mat("RomanGold", (0.90, 0.72, 0.28), 0.32, metallic=0.52),
        "wood": mat("Wood", (0.44, 0.28, 0.14), 0.80),
        "feather": mat("Feather", (0.92, 0.90, 0.84), 0.70),
        "eye_dark": mat("EyeDark", (0.06, 0.05, 0.05), 0.25),
        "rosy": mat("RosyCheek", (0.88, 0.48, 0.42), 0.75),
    }


def make_joint(name: str, loc, parent=None):
    j = bpy.data.objects.new(name, None)
    j.empty_display_type = "PLAIN_AXES"
    j.empty_display_size = 0.08
    j.location = Vector(loc)
    bpy.context.collection.objects.link(j)
    if parent:
        j.parent = parent
    return j


class PartGroup:
    """Builds smooth stylized character parts parented cleanly to a joint pivot."""

    def __init__(self, name_prefix: str, parent, pal: dict):
        self.prefix = name_prefix
        self.parent = parent
        self.pal = pal
        self.bms: dict[str, bmesh.types.BMesh] = {}

    def bm(self, key: str):
        if key not in self.bms:
            self.bms[key] = bmesh.new()
        return self.bms[key]

    def box(self, key: str, loc, size, rot=(0, 0, 0)):
        m = Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
        bmesh.ops.create_cube(self.bm(key), size=1.0, matrix=m)

    def cyl(self, key: str, loc, r1: float, r2: float, h: float, segs: int = 10, rot=(0, 0, 0)):
        m = Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        bmesh.ops.create_cone(self.bm(key), cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=h, matrix=m)

    def sphere(self, key: str, loc, r: float, scale=(1, 1, 1), subdiv: int = 2):
        m = Matrix.Translation(loc) @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
        bmesh.ops.create_icosphere(self.bm(key), subdivisions=subdiv, radius=r, matrix=m)

    def build(self):
        for key, bm in self.bms.items():
            # Flip authored front (+Y) to Blender -Y -> Babylon +Z (forward!) while keeping ShoulderL/R X-axis exact
            for v in bm.verts:
                v.co.y = -v.co.y
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            mesh = bpy.data.meshes.new(f"{self.prefix}_{key}")
            bm.to_mesh(mesh)
            bm.free()
            for p in mesh.polygons:
                p.use_smooth = True
            obj = bpy.data.objects.new(f"{self.prefix}_{key}", mesh)
            obj.data.materials.append(self.pal[key])
            bpy.context.collection.objects.link(obj)
            obj.parent = self.parent


def build_unit(kind: str, filename: str):
    clear_scene()
    pal = palette()

    # Canonical hierarchical rig (Blender Z-up -> glTF Y-up)
    pelvis = make_joint("J_Pelvis", (0.0, 0.0, 0.44))
    torso = make_joint("J_Torso", (0.0, 0.0, 0.06), pelvis)
    head = make_joint("J_Head", (0.0, 0.0, 0.46), torso)
    arm_l = make_joint("J_ShoulderL", (-0.21, 0.0, 0.34), torso)
    arm_r = make_joint("J_ShoulderR", (0.21, 0.0, 0.34), torso)
    hip_l = make_joint("J_HipL", (-0.095, 0.0, -0.02), pelvis)
    hip_r = make_joint("J_HipR", (0.095, 0.0, -0.02), pelvis)

    tunic = "crimson" if kind == "swordsman" else ("tunic_olive" if kind == "pioneer" else "tunic_cream")

    # ── Pelvis / Skirt & Belt ─────────────────────────────────────────
    g_pelv = PartGroup("Pelvis", pelvis, pal)
    g_pelv.cyl(tunic, (0, 0, -0.02), 0.19, 0.16, 0.18, segs=12)
    g_pelv.cyl("leather", (0, 0, 0.05), 0.17, 0.17, 0.055, segs=12)
    g_pelv.box("gold", (0, 0.165, 0.05), (0.075, 0.03, 0.06))
    if kind == "settler":
        # Artisan leather work apron hanging in front
        g_pelv.box("leather", (0, 0.14, -0.06), (0.18, 0.04, 0.24))
    g_pelv.build()

    # ── Torso / Tunic / Armor / Packs ─────────────────────────────────
    g_tor = PartGroup("Torso", torso, pal)
    g_tor.cyl(tunic, (0, 0, 0.20), 0.16, 0.19, 0.38, segs=12)
    if kind == "settler":
        # Imperial crimson shoulder sash
        g_tor.box("crimson", (0, 0, 0.22), (0.37, 0.28, 0.09), rot=(0, 0.38, 0))
    elif kind == "pioneer":
        # Crimson Roman shoulder cloak + leather surveyor backpack & scroll
        g_tor.cyl("crimson", (0, -0.02, 0.34), 0.22, 0.17, 0.12, segs=12)
        g_tor.box("leather", (0, -0.18, 0.22), (0.24, 0.14, 0.28))
        g_tor.cyl("tunic_cream", (0, -0.22, 0.38), 0.045, 0.045, 0.26, segs=8, rot=(0, math.pi * 0.5, 0))
        g_tor.cyl("wood", (0.10, -0.20, 0.32), 0.022, 0.022, 0.52, segs=6, rot=(0.12, -0.18, 0))
    elif kind == "swordsman":
        # Lorica segmentata steel cuirass + layered pauldrons
        g_tor.cyl("steel", (0, 0, 0.21), 0.175, 0.205, 0.32, segs=12)
        g_tor.box("gold", (0, 0.195, 0.24), (0.12, 0.03, 0.12))
    elif kind == "bowman":
        # Crimson hooded capelet + leather quiver with feathered arrows
        g_tor.cyl("crimson", (0, -0.02, 0.34), 0.22, 0.16, 0.14, segs=12)
        g_tor.cyl("leather", (-0.06, -0.19, 0.22), 0.055, 0.065, 0.34, segs=8, rot=(0.15, 0.32, 0))
        for ax in (-0.09, -0.04, 0.0):
            g_tor.cyl("feather", (ax, -0.22, 0.42), 0.014, 0.024, 0.08, segs=5, rot=(0.15, 0.32, 0))
    g_tor.build()

    # ── Head & Iconic Roman Headgear ──────────────────────────────────
    g_head = PartGroup("Head", head, pal)
    g_head.sphere("skin", (0, 0, 0.12), 0.155, scale=(0.95, 1.0, 1.05))
    # Expressive Settlers face: nose, eyes, brows, rosy cheeks & mustache
    g_head.sphere("skin", (0, 0.148, 0.11), 0.032)
    for sx in (-0.052, 0.052):
        g_head.sphere("eye_dark", (sx, 0.138, 0.148), 0.019, subdiv=1)
        g_head.box("hair", (sx, 0.142, 0.178), (0.044, 0.018, 0.014))
        g_head.sphere("rosy", (sx * 1.48, 0.124, 0.095), 0.024, scale=(1.1, 0.55, 0.8), subdiv=1)
    if kind in ("pioneer", "swordsman"):
        g_head.sphere("hair", (0, 0.140, 0.072), 0.042, scale=(1.65, 0.60, 0.48), subdiv=1)
    g_head.sphere("hair", (0, -0.03, 0.16), 0.145, scale=(1.0, 0.95, 0.85))
    if kind == "settler":
        # Warm woven Roman worker cap
        g_head.cyl("straw", (0, -0.01, 0.245), 0.175, 0.13, 0.11, segs=12)
    elif kind == "pioneer":
        # Wide-brimmed traveler/surveyor hat
        g_head.cyl("straw", (0, 0, 0.21), 0.26, 0.24, 0.03, segs=14)
        g_head.cyl("straw", (0, 0, 0.26), 0.15, 0.11, 0.10, segs=12)
        g_head.cyl("crimson", (0, 0, 0.225), 0.158, 0.158, 0.028, segs=12)
    elif kind == "swordsman":
        # Imperial Roman Galea helmet + golden cheek guards + crimson horsehair crest!
        g_head.sphere("steel", (0, -0.01, 0.205), 0.165, scale=(1.02, 1.04, 0.82))
        g_head.cyl("gold", (0, 0.01, 0.195), 0.174, 0.174, 0.024, segs=14)
        g_head.box("crimson", (0, -0.01, 0.365), (0.055, 0.28, 0.12))
        g_head.box("gold", (0, -0.01, 0.315), (0.04, 0.18, 0.04))
    elif kind == "bowman":
        # Pointed Roman auxiliary hood
        g_head.sphere("crimson", (0, -0.03, 0.16), 0.172, scale=(1.02, 1.06, 1.02))
        g_head.cyl("crimson", (0, -0.14, 0.20), 0.10, 0.02, 0.16, segs=8, rot=(-0.65, 0, 0))
    g_head.build()

    # ── Left & Right Arms + Weapons/Shields ───────────────────────────
    for side, j_arm, nm in ((-1, arm_l, "ArmL"), (1, arm_r, "ArmR")):
        ga = PartGroup(nm, j_arm, pal)
        sleeve = "steel" if kind == "swordsman" else tunic
        ga.sphere(sleeve, (0, 0, 0.0), 0.075)
        ga.cyl("skin", (0, 0, -0.14), 0.055, 0.048, 0.24, segs=8)
        ga.sphere("skin", (0, 0, -0.27), 0.052)
        if kind == "swordsman" and side == -1:
            # Curved Roman Scutum shield with golden boss
            ga.box("crimson", (-0.08, 0.06, -0.18), (0.05, 0.30, 0.46), rot=(0, 0, 0.2))
            ga.box("gold", (-0.11, 0.06, -0.18), (0.02, 0.32, 0.04), rot=(0, 0, 0.2))
            ga.sphere("gold", (-0.115, 0.06, -0.18), 0.055)
        elif kind == "swordsman" and side == 1:
            # Roman Gladius short sword
            ga.box("gold", (0, 0.08, -0.27), (0.09, 0.04, 0.03))
            ga.box("steel", (0, 0.26, -0.27), (0.045, 0.36, 0.018))
        elif kind == "bowman" and side == -1:
            # Recurve wooden bow held vertically
            ga.cyl("wood", (-0.04, 0.14, -0.22), 0.022, 0.016, 0.56, segs=6, rot=(0.15, 0, 0))
        ga.build()

    # ── Left & Right Legs + Roman Sandals/Boots ───────────────────────
    for j_hip, nm in ((hip_l, "LegL"), (hip_r, "LegR")):
        gl = PartGroup(nm, j_hip, pal)
        gl.cyl("skin", (0, 0, -0.14), 0.064, 0.056, 0.26, segs=8)
        gl.cyl("dark_leather", (0, 0.02, -0.34), 0.068, 0.062, 0.16, segs=8)
        gl.box("dark_leather", (0, 0.055, -0.40), (0.11, 0.17, 0.07))
        gl.build()

    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_yup=True,
    )
    subprocess.run(["node", OPTIMIZER, out_path, out_path, "--max-tex=256"], check=True)


def main():
    print("=== S4WN Art Pipeline (Milestone 4): Building Articulated Roman Units ===")
    build_unit("settler", "settler.glb")
    build_unit("pioneer", "pioneer.glb")
    build_unit("swordsman", "swordsman.glb")
    build_unit("bowman", "bowman.glb")
    print("=== All 4 Roman Units Complete ===")


if __name__ == "__main__":
    main()
