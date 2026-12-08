#!/usr/bin/env python3
"""
S4WN Art Pipeline (Milestone 6) — All Remaining Faction Units & Shared Specialists (Blender 4.0)

Rebuilds 19 articulated character .glb models with canonical 60 FPS Wuselfaktor joint rigs
(J_Pelvis -> { J_Torso -> { J_Head, J_ShoulderL, J_ShoulderR }, J_HipL, J_HipR }):
  - Vikings (4): settler, pioneer, swordsman (horned helm + battle-axe + round shield), bowman
  - Mayans  (4): settler, pioneer, swordsman (feathered headdress + macuahuitl + sun shield), bowman
  - Trojans (4): settler, pioneer, swordsman (Corinthian bronze helm + hoplon + kopis), bowman
  - Dark    (4): settler, pioneer, swordsman (obsidian horned helm + violet runeblade), bowman
  - Shared Specialists (3) under assets/models/specialists/:
      geologist.glb (miner's lamp cap, ore rucksack & rock pickaxe)
      thief.glb     (charcoal stealth hood/cape, golden coin pouch & twin daggers)
      gardener.glb  (floral laurel straw hat, herbal seed satchel & blooming purification staff)

Usage:
  blender --background --python scripts/art_pipeline/build_faction_units_v2.py
"""

import math
import os
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MODELS_DIR = os.path.join(ROOT, "assets", "models")
OPTIMIZER = os.path.join(ROOT, "scripts", "art_pipeline", "optimize_glb.mjs")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name: str, color, roughness: float = 0.72, metallic: float = 0.0, emission=None):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 2.0
    return m


def make_palette(theme: str):
    is_dark = theme == "dark"
    skin_col = {
        "vikings": (0.89, 0.72, 0.58),
        "mayans": (0.68, 0.48, 0.34),
        "trojans": (0.84, 0.65, 0.48),
        "dark": (0.42, 0.38, 0.48),
        "specialist": (0.86, 0.66, 0.50),
    }[theme]
    hair_col = {
        "vikings": (0.78, 0.56, 0.22),
        "mayans": (0.10, 0.09, 0.10),
        "trojans": (0.20, 0.14, 0.09),
        "dark": (0.12, 0.10, 0.16),
        "specialist": (0.24, 0.16, 0.10),
    }[theme]
    primary_col = {
        "vikings": (0.10, 0.30, 0.72),
        "mayans": (0.08, 0.52, 0.30),
        "trojans": (0.80, 0.48, 0.10),
        "dark": (0.44, 0.12, 0.74),
        "specialist": (0.24, 0.46, 0.22),
    }[theme]
    tunic_col = {
        "vikings": (0.66, 0.62, 0.54),
        "mayans": (0.82, 0.74, 0.56),
        "trojans": (0.88, 0.84, 0.74),
        "dark": (0.16, 0.14, 0.22),
        "specialist": (0.76, 0.68, 0.54),
    }[theme]
    metal_col = {
        "vikings": (0.72, 0.76, 0.82),
        "mayans": (0.90, 0.72, 0.24),
        "trojans": (0.84, 0.64, 0.30),
        "dark": (0.34, 0.28, 0.44),
        "specialist": (0.72, 0.74, 0.78),
    }[theme]

    return {
        "skin": make_mat("Skin", skin_col, 0.68),
        "hair": make_mat("Hair", hair_col, 0.85),
        "primary": make_mat("Primary", primary_col, 0.72),
        "tunic": make_mat("Tunic", tunic_col, 0.82),
        "metal": make_mat("Metal", metal_col, 0.34, metallic=0.48),
        "gold": make_mat("Gold", (0.90, 0.72, 0.26), 0.32, metallic=0.52),
        "leather": make_mat("Leather", (0.32, 0.20, 0.11), 0.76),
        "dark_leather": make_mat("DarkLeather", (0.16, 0.11, 0.08), 0.78),
        "fur": make_mat("Fur", (0.52, 0.42, 0.32), 0.92),
        "wood": make_mat("Wood", (0.42, 0.26, 0.13), 0.80),
        "straw": make_mat("Straw", (0.80, 0.66, 0.34), 0.86),
        "feather": make_mat("Feather", (0.94, 0.92, 0.86), 0.68),
        "stealth": make_mat("Stealth", (0.14, 0.15, 0.20), 0.82),
        "emerald": make_mat("Emerald", (0.16, 0.58, 0.26), 0.68),
        "blossom": make_mat("Blossom", (0.94, 0.78, 0.20), 0.52),
        "glow": make_mat("Glow", (0.72, 0.24, 1.0) if is_dark else (1.0, 0.82, 0.26),
                         0.25, emission=(0.74, 0.22, 1.0) if is_dark else (1.0, 0.78, 0.20)),
        "horn": make_mat("Horn", (0.88, 0.84, 0.72), 0.62),
        "eye_dark": make_mat("EyeDark", (0.06, 0.05, 0.05), 0.25),
        "rosy": make_mat("RosyCheek", (0.88, 0.48, 0.42), 0.75),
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
    def __init__(self, prefix: str, parent, pal: dict):
        self.prefix = prefix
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
            # Flip authored front (+Y) to Blender -Y -> Babylon +Z (forward!) while preserving ShoulderL/R X-axis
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


def export_unit(out_path: str):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_yup=True,
    )
    subprocess.run(["node", OPTIMIZER, out_path, out_path, "--max-tex=256"], check=True)


def build_rig():
    pelvis = make_joint("J_Pelvis", (0.0, 0.0, 0.44))
    torso = make_joint("J_Torso", (0.0, 0.0, 0.06), pelvis)
    head = make_joint("J_Head", (0.0, 0.0, 0.46), torso)
    arm_l = make_joint("J_ShoulderL", (-0.21, 0.0, 0.34), torso)
    arm_r = make_joint("J_ShoulderR", (0.21, 0.0, 0.34), torso)
    hip_l = make_joint("J_HipL", (-0.095, 0.0, -0.02), pelvis)
    hip_r = make_joint("J_HipR", (0.095, 0.0, -0.02), pelvis)
    return pelvis, torso, head, arm_l, arm_r, hip_l, hip_r


# ── Faction Units (Vikings, Mayans, Trojans, Dark Tribe) ──────────────


def build_faction_unit(nation: str, kind: str):
    clear_scene()
    pal = make_palette(nation)
    pelvis, torso, head, arm_l, arm_r, hip_l, hip_r = build_rig()

    tunic = "primary" if kind == "swordsman" else "tunic"

    # Pelvis & Belt
    gp = PartGroup("Pelvis", pelvis, pal)
    gp.cyl(tunic, (0, 0, -0.02), 0.19, 0.16, 0.18, segs=12)
    gp.cyl("leather", (0, 0, 0.05), 0.17, 0.17, 0.055, segs=12)
    gp.box("gold", (0, 0.165, 0.05), (0.075, 0.03, 0.06))
    gp.build()

    # Torso
    gt = PartGroup("Torso", torso, pal)
    gt.cyl(tunic, (0, 0, 0.20), 0.16, 0.19, 0.38, segs=12)
    if nation == "vikings":
        # Fur-trimmed Nordic shoulder mantle
        gt.cyl("fur", (0, 0, 0.35), 0.23, 0.18, 0.11, segs=12)
    if kind == "settler":
        gt.box("primary", (0, 0, 0.22), (0.37, 0.28, 0.09), rot=(0, 0.36, 0))
    elif kind == "pioneer":
        gt.cyl("primary", (0, -0.02, 0.34), 0.22, 0.17, 0.12, segs=12)
        gt.box("leather", (0, -0.18, 0.22), (0.24, 0.14, 0.28))
        gt.cyl("wood", (0.10, -0.20, 0.32), 0.022, 0.022, 0.52, segs=6, rot=(0.12, -0.18, 0))
    elif kind == "swordsman":
        gt.cyl("metal", (0, 0, 0.21), 0.178, 0.208, 0.30, segs=12)
        gt.box("gold" if nation != "dark" else "glow", (0, 0.195, 0.24), (0.12, 0.03, 0.12))
    elif kind == "bowman":
        gt.cyl("primary", (0, -0.02, 0.34), 0.22, 0.16, 0.14, segs=12)
        gt.cyl("leather", (-0.06, -0.19, 0.22), 0.055, 0.065, 0.34, segs=8, rot=(0.15, 0.32, 0))
        for ax in (-0.09, -0.04, 0.0):
            gt.cyl("feather", (ax, -0.22, 0.42), 0.014, 0.024, 0.08, segs=5, rot=(0.15, 0.32, 0))
    gt.build()

    # Head & Faction Headgear
    gh = PartGroup("Head", head, pal)
    gh.sphere("skin", (0, 0, 0.12), 0.155, scale=(0.95, 1.0, 1.05))
    gh.sphere("skin", (0, 0.148, 0.11), 0.032)
    if nation == "dark":
        if kind != "swordsman":
            for sx in (-0.052, 0.052):
                gh.sphere("glow", (sx, 0.138, 0.148), 0.020, subdiv=1)
                gh.box("hair", (sx, 0.142, 0.178), (0.046, 0.018, 0.015))
    else:
        for sx in (-0.052, 0.052):
            gh.sphere("eye_dark", (sx, 0.138, 0.148), 0.019, subdiv=1)
            gh.box("hair", (sx, 0.142, 0.178), (0.044, 0.018, 0.014))
            gh.sphere("rosy", (sx * 1.48, 0.124, 0.095), 0.024, scale=(1.1, 0.55, 0.8), subdiv=1)
        if kind in ("pioneer", "swordsman") and nation != "vikings":
            gh.sphere("hair", (0, 0.140, 0.072), 0.042, scale=(1.65, 0.60, 0.48), subdiv=1)
    gh.sphere("hair", (0, -0.03, 0.16), 0.145, scale=(1.0, 0.95, 0.85))
    if nation == "vikings" and kind in ("swordsman", "pioneer"):
        # Braided Nordic beard & bushy mustache!
        gh.sphere("hair", (0, 0.142, 0.072), 0.048, scale=(1.75, 0.65, 0.52), subdiv=1)
        gh.cyl("hair", (0, 0.11, 0.01), 0.09, 0.04, 0.14, segs=8)

    if kind == "settler":
        gh.cyl("fur" if nation == "vikings" else ("primary" if nation == "dark" else "straw"),
               (0, -0.01, 0.245), 0.175, 0.13, 0.11, segs=12)
    elif kind == "pioneer":
        gh.cyl("fur" if nation == "vikings" else "straw", (0, 0, 0.215), 0.25, 0.23, 0.035, segs=14)
        gh.cyl("fur" if nation == "vikings" else "straw", (0, 0, 0.265), 0.15, 0.11, 0.10, segs=12)
        gh.cyl("primary", (0, 0, 0.23), 0.158, 0.158, 0.03, segs=12)
    elif kind == "swordsman":
        if nation == "vikings":
            # Viking Iron Horned Helmet!
            gh.sphere("metal", (0, -0.01, 0.205), 0.166, scale=(1.02, 1.04, 0.82))
            for sx in (-1, 1):
                gh.cyl("horn", (sx * 0.20, 0.0, 0.29), 0.042, 0.012, 0.22, segs=7, rot=(0, sx * 0.62, 0))
        elif nation == "mayans":
            # Mayan Plumed Feathered Jaguar Headdress!
            gh.cyl("gold", (0, 0, 0.22), 0.175, 0.165, 0.08, segs=12)
            for i in range(5):
                ang = (i - 2) * 0.34
                gh.box("primary" if i % 2 == 0 else "gold",
                       (math.sin(ang) * 0.16, -0.04, 0.34 + math.cos(ang) * 0.08),
                       (0.05, 0.03, 0.24), rot=(0, ang, 0))
        elif nation == "trojans":
            # Corinthian Bronze Helmet with Transverse Aegean Plume!
            gh.sphere("metal", (0, -0.01, 0.205), 0.168, scale=(1.02, 1.04, 0.84))
            gh.box("primary", (0, -0.01, 0.37), (0.06, 0.30, 0.13))
            gh.box("gold", (0, -0.01, 0.31), (0.04, 0.20, 0.04))
        else:
            # Dark Tribe Horned Obsidian Shadow-Helm + Glowing Eyes!
            gh.sphere("metal", (0, -0.01, 0.19), 0.172, scale=(1.02, 1.04, 0.88))
            for sx in (-1, 1):
                gh.cyl("metal", (sx * 0.17, 0.0, 0.33), 0.04, 0.008, 0.24, segs=6, rot=(0, sx * 0.38, 0))
            gh.box("glow", (0, 0.155, 0.145), (0.14, 0.03, 0.035))
    elif kind == "bowman":
        gh.sphere("primary", (0, -0.03, 0.16), 0.172, scale=(1.02, 1.06, 1.02))
        gh.cyl("primary", (0, -0.14, 0.20), 0.10, 0.02, 0.16, segs=8, rot=(-0.65, 0, 0))
    gh.build()

    # Arms & Iconic Faction Weapons/Shields
    for side, j_arm, nm in ((-1, arm_l, "ArmL"), (1, arm_r, "ArmR")):
        ga = PartGroup(nm, j_arm, pal)
        sleeve = "metal" if kind == "swordsman" else tunic
        ga.sphere(sleeve, (0, 0, 0.0), 0.075)
        ga.cyl("skin", (0, 0, -0.14), 0.055, 0.048, 0.24, segs=8)
        ga.sphere("skin", (0, 0, -0.27), 0.052)

        if kind == "swordsman" and side == -1:
            if nation == "vikings":
                # Painted round Viking shield with iron boss
                ga.cyl("primary", (-0.09, 0.06, -0.18), 0.22, 0.22, 0.045, segs=12, rot=(0, math.pi * 0.5, 0.2))
                ga.sphere("metal", (-0.12, 0.06, -0.18), 0.065)
            elif nation == "mayans":
                # Golden Mayan Sun-Disc shield
                ga.cyl("gold", (-0.09, 0.06, -0.18), 0.21, 0.21, 0.045, segs=12, rot=(0, math.pi * 0.5, 0.2))
                ga.sphere("primary", (-0.12, 0.06, -0.18), 0.07)
            elif nation == "trojans":
                # Bronze Hoplon shield
                ga.cyl("metal", (-0.09, 0.06, -0.18), 0.23, 0.23, 0.05, segs=14, rot=(0, math.pi * 0.5, 0.2))
                ga.sphere("primary", (-0.12, 0.06, -0.18), 0.07)
            else:
                # Spiked Dark Shadow Shield
                ga.box("metal", (-0.09, 0.06, -0.18), (0.05, 0.28, 0.44), rot=(0, 0, 0.2))
                ga.sphere("glow", (-0.12, 0.06, -0.18), 0.065)
        elif kind == "swordsman" and side == 1:
            if nation == "vikings":
                # Bearded Viking Battle-Axe!
                ga.cyl("wood", (0, 0.18, -0.27), 0.022, 0.022, 0.46, segs=6, rot=(math.pi * 0.5, 0, 0))
                ga.box("metal", (0, 0.34, -0.27), (0.03, 0.16, 0.18))
            elif nation == "mayans":
                # Obsidian-edged Macuahuitl club
                ga.box("wood", (0, 0.24, -0.27), (0.045, 0.40, 0.075))
                ga.box("stealth", (0, 0.28, -0.27), (0.055, 0.30, 0.095))
            elif nation == "trojans":
                # Bronze Kopis sword
                ga.box("gold", (0, 0.08, -0.27), (0.09, 0.04, 0.03))
                ga.box("metal", (0, 0.26, -0.27), (0.045, 0.38, 0.022))
            else:
                # Glowing Violet Runeblade!
                ga.box("metal", (0, 0.08, -0.27), (0.10, 0.04, 0.03))
                ga.box("glow", (0, 0.28, -0.27), (0.048, 0.42, 0.022))
        elif kind == "bowman" and side == -1:
            ga.cyl("wood", (-0.04, 0.14, -0.22), 0.022, 0.016, 0.58, segs=6, rot=(0.15, 0, 0))
        ga.build()

    # Legs & Boots
    for j_hip, nm in ((hip_l, "LegL"), (hip_r, "LegR")):
        gl = PartGroup(nm, j_hip, pal)
        gl.cyl("skin", (0, 0, -0.14), 0.064, 0.056, 0.26, segs=8)
        gl.cyl("dark_leather", (0, 0.02, -0.34), 0.068, 0.062, 0.16, segs=8)
        gl.box("dark_leather", (0, 0.055, -0.40), (0.11, 0.17, 0.07))
        gl.build()

    export_unit(os.path.join(MODELS_DIR, nation, "units", f"{kind}.glb"))


# ── 3 Shared Specialists (Geologist, Thief, Gardener) ─────────────────


def build_specialist(spec: str):
    clear_scene()
    pal = make_palette("specialist")
    pelvis, torso, head, arm_l, arm_r, hip_l, hip_r = build_rig()

    tunic = "leather" if spec == "geologist" else ("stealth" if spec == "thief" else "emerald")

    gp = PartGroup("Pelvis", pelvis, pal)
    gp.cyl(tunic, (0, 0, -0.02), 0.19, 0.16, 0.18, segs=12)
    gp.cyl("dark_leather", (0, 0, 0.05), 0.175, 0.175, 0.055, segs=12)
    if spec == "thief":
        # Golden coin pouch hanging from thief's belt!
        gp.sphere("gold", (0.16, 0.06, -0.02), 0.065)
    else:
        gp.box("gold", (0, 0.165, 0.05), (0.075, 0.03, 0.06))
    gp.build()

    gt = PartGroup("Torso", torso, pal)
    gt.cyl(tunic, (0, 0, 0.20), 0.16, 0.19, 0.38, segs=12)
    if spec == "geologist":
        # Heavy ore sample rucksack + brass lantern on shoulder
        gt.box("dark_leather", (0, -0.19, 0.22), (0.26, 0.16, 0.30))
        gt.sphere("metal", (0.06, -0.22, 0.38), 0.065)
        gt.sphere("gold", (-0.06, -0.22, 0.38), 0.055)
    elif spec == "thief":
        # Flowing dark stealth capelet + belt sash
        gt.cyl("stealth", (0, -0.03, 0.34), 0.23, 0.16, 0.15, segs=12)
        gt.box("leather", (0, 0, 0.22), (0.37, 0.28, 0.07), rot=(0, 0.35, 0))
    elif spec == "gardener":
        # Woven herbal seed satchel + leaf sash
        gt.box("straw", (-0.16, -0.08, 0.14), (0.12, 0.18, 0.18))
        gt.box("blossom", (0, 0, 0.22), (0.36, 0.27, 0.07), rot=(0, -0.35, 0))
    gt.build()

    gh = PartGroup("Head", head, pal)
    gh.sphere("skin", (0, 0, 0.12), 0.155, scale=(0.95, 1.0, 1.05))
    gh.sphere("skin", (0, 0.148, 0.11), 0.032)
    for sx in (-0.052, 0.052):
        gh.sphere("eye_dark", (sx, 0.138, 0.148), 0.019, subdiv=1)
        gh.box("hair", (sx, 0.142, 0.178), (0.044, 0.018, 0.014))
        if spec != "thief":
            gh.sphere("rosy", (sx * 1.48, 0.124, 0.095), 0.024, scale=(1.1, 0.55, 0.8), subdiv=1)
    if spec == "geologist":
        gh.sphere("hair", (0, 0.140, 0.072), 0.044, scale=(1.70, 0.60, 0.50), subdiv=1)
    elif spec == "thief":
        # Lower stealth bandana mask covering nose/mouth
        gh.box("stealth", (0, 0.135, 0.078), (0.16, 0.055, 0.068))
    gh.sphere("hair", (0, -0.03, 0.16), 0.145, scale=(1.0, 0.95, 0.85))
    if spec == "geologist":
        # Miner's domed helmet with glowing brass headlamp!
        gh.sphere("metal", (0, 0, 0.18), 0.170, scale=(1.02, 1.04, 0.92))
        gh.cyl("glow", (0, 0.175, 0.21), 0.048, 0.048, 0.04, segs=10, rot=(math.pi * 0.5, 0, 0))
    elif spec == "thief":
        # Deep charcoal stealth hood & face mask
        gh.sphere("stealth", (0, -0.02, 0.16), 0.176, scale=(1.02, 1.08, 1.02))
        gh.cyl("stealth", (0, -0.15, 0.20), 0.11, 0.02, 0.18, segs=8, rot=(-0.65, 0, 0))
    elif spec == "gardener":
        # Wide botanical sun-hat with emerald laurel & golden blossoms!
        gh.cyl("straw", (0, 0, 0.22), 0.27, 0.25, 0.035, segs=14)
        gh.cyl("straw", (0, 0, 0.27), 0.155, 0.115, 0.10, segs=12)
        gh.cyl("emerald", (0, 0, 0.235), 0.165, 0.165, 0.032, segs=12)
        gh.sphere("blossom", (0.14, 0.10, 0.25), 0.045)
    gh.build()

    for side, j_arm, nm in ((-1, arm_l, "ArmL"), (1, arm_r, "ArmR")):
        ga = PartGroup(nm, j_arm, pal)
        ga.sphere(tunic, (0, 0, 0.0), 0.075)
        ga.cyl("skin", (0, 0, -0.14), 0.055, 0.048, 0.24, segs=8)
        ga.sphere("skin", (0, 0, -0.27), 0.052)
        if spec == "geologist" and side == 1:
            # Geologist's rock hammer
            ga.cyl("wood", (0, 0.16, -0.27), 0.02, 0.02, 0.42, segs=6, rot=(math.pi * 0.5, 0, 0))
            ga.box("metal", (0, 0.34, -0.27), (0.04, 0.06, 0.22))
        elif spec == "thief" and side == 1:
            # Curved stealth dagger
            ga.box("metal", (0, 0.20, -0.27), (0.03, 0.26, 0.018))
        elif spec == "gardener" and side == 1:
            # Blooming wooden purification staff
            ga.cyl("wood", (0, 0.12, -0.14), 0.022, 0.018, 0.72, segs=6, rot=(0.15, 0, 0))
            ga.sphere("emerald", (0, 0.17, 0.22), 0.085)
            ga.sphere("blossom", (0, 0.17, 0.29), 0.055)
        ga.build()

    for j_hip, nm in ((hip_l, "LegL"), (hip_r, "LegR")):
        gl = PartGroup(nm, j_hip, pal)
        gl.cyl("skin" if spec != "thief" else "stealth", (0, 0, -0.14), 0.064, 0.056, 0.26, segs=8)
        gl.cyl("dark_leather", (0, 0.02, -0.34), 0.068, 0.062, 0.16, segs=8)
        gl.box("dark_leather", (0, 0.055, -0.40), (0.11, 0.17, 0.07))
        gl.build()

    export_unit(os.path.join(MODELS_DIR, "specialists", f"{spec}.glb"))


def main():
    print("=== S4WN Art Pipeline (Milestone 6): Building 16 Faction Units + 3 Specialists ===")
    for nation in ("vikings", "mayans", "trojans", "dark"):
        for kind in ("settler", "pioneer", "swordsman", "bowman"):
            build_faction_unit(nation, kind)
    for spec in ("geologist", "thief", "gardener"):
        build_specialist(spec)
    print("=== All 19 Articulated Units & Specialists Complete ===")


if __name__ == "__main__":
    main()
