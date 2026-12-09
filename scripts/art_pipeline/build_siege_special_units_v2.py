#!/usr/bin/env python3
"""
S4WN Art Pipeline — 5 Faction War Machines, Donkey Trade Cart & Dark Shaman (Blender 4.0)

Eliminates the final stand-in unit models by sculpting:
  War Machines (assets/models/war_machines/):
    - romans_catapult.glb   (Roman Onager wheeled catapult + J_WheelL/R + J_Arm)
    - vikings_ram.glb       (Viking roofed dragon battering ram + J_WheelL/R + J_Arm)
    - mayans_cannon.glb     (Mayan carved limestone & gilded bronze bombard + J_WheelL/R + J_Arm)
    - trojans_ballista.glb  (Trojan bronze-plated torsion ballista + J_WheelL/R + J_Arm)
    - dark_engine.glb       (Dark Tribe horned obsidian blight-orb engine + J_WheelL/R + J_Arm)
  Specialists / Logistics (assets/models/specialists/):
    - donkey_cart.glb       (Articulated Donkey pulling 2-wheeled cargo trade cart + J_WheelL/R)
    - shaman.glb            (Dark Blight Shaman with canonical J_Pelvis/Torso/Head/Shoulder/Hip rig)

All models face Blender -Y -> Babylon +Z (forward) and pass gltf-transform WebP optimization.

Usage:
  blender --background --python scripts/art_pipeline/build_siege_special_units_v2.py
"""

import math
import os
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
RMAT_DIR = os.path.join(ROOT, "scripts", "art_pipeline", "roman_materials")
FMAT_DIR = os.path.join(ROOT, "scripts", "art_pipeline", "faction_materials")
WM_DIR = os.path.join(ROOT, "assets", "models", "war_machines")
SPEC_DIR = os.path.join(ROOT, "assets", "models", "specialists")
OPTIMIZER = os.path.join(ROOT, "scripts", "art_pipeline", "optimize_glb.mjs")
os.makedirs(WM_DIR, exist_ok=True)
os.makedirs(SPEC_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_gltf_ao_group():
    name = "glTF Material Output"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]
    group = bpy.data.node_groups.new(name=name, type="ShaderNodeTree")
    group.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return group


def make_pbr_tex(key: str, folder: str):
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    m = bpy.data.materials.new(name=key)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    alb = os.path.join(folder, f"{key}_albedo.png")
    nrm = os.path.join(folder, f"{key}_normal.png")
    orm = os.path.join(folder, f"{key}_orm.png")
    if os.path.exists(alb):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(alb, check_existing=True)
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
    if os.path.exists(nrm):
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = bpy.data.images.load(nrm, check_existing=True)
        tn.image.colorspace_settings.name = "Non-Color"
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = 0.85
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if os.path.exists(orm):
        to = nt.nodes.new("ShaderNodeTexImage")
        to.image = bpy.data.images.load(orm, check_existing=True)
        to.image.colorspace_settings.name = "Non-Color"
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(to.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
        ao = nt.nodes.new("ShaderNodeGroup")
        ao.node_tree = get_gltf_ao_group()
        nt.links.new(sep.outputs["Red"], ao.inputs["Occlusion"])
    return m


def make_solid(name: str, color, roughness: float = 0.65, metallic: float = 0.0, emission=None, em_str: float = 2.6):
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
            bsdf.inputs["Emission Strength"].default_value = em_str
    return m


def make_palette():
    return {
        "wood": make_pbr_tex("roman_wood_planks", RMAT_DIR),
        "viking_timber": make_pbr_tex("viking_timber", FMAT_DIR),
        "limestone": make_pbr_tex("mayan_limestone", FMAT_DIR),
        "jade": make_pbr_tex("mayan_jade_relief", FMAT_DIR),
        "basalt": make_pbr_tex("dark_basalt", FMAT_DIR),
        "dark_wood": make_solid("DarkTimber", (0.28, 0.18, 0.10), 0.78),
        "steel": make_solid("SiegeSteel", (0.72, 0.76, 0.82), 0.34, 0.48),
        "iron": make_solid("ForgedIron", (0.38, 0.40, 0.44), 0.42, 0.46),
        "bronze": make_solid("SiegeBronze", (0.84, 0.60, 0.24), 0.34, 0.50),
        "gold": make_solid("SiegeGold", (0.92, 0.74, 0.24), 0.30, 0.52),
        "crimson": make_solid("RomanCrimson", (0.66, 0.12, 0.12), 0.70),
        "nordic_blue": make_solid("NordicBlue", (0.14, 0.36, 0.76), 0.70),
        "boulder": make_solid("SiegeBoulder", (0.58, 0.56, 0.52), 0.88),
        "rope": make_solid("HempRope", (0.76, 0.64, 0.40), 0.88),
        "burlap": make_solid("BurlapSack", (0.78, 0.68, 0.48), 0.90),
        "donkey_coat": make_solid("DonkeyCoat", (0.52, 0.46, 0.40), 0.84),
        "donkey_muzzle": make_solid("DonkeyMuzzle", (0.78, 0.72, 0.64), 0.82),
        "donkey_mane": make_solid("DonkeyMane", (0.20, 0.16, 0.14), 0.86),
        "flame": make_solid("FuseFlame", (1.0, 0.68, 0.16), 0.30, 0.0, emission=(1.0, 0.50, 0.10), em_str=3.0),
        "violet_glow": make_solid("BlightOrb", (0.74, 0.26, 1.0), 0.22, 0.12, emission=(0.66, 0.18, 0.96), em_str=3.2),
        # Dark Shaman palette
        "shaman_skin": make_solid("ShamanSkin", (0.42, 0.38, 0.48), 0.68),
        "shaman_robe": make_solid("ShamanRobe", (0.16, 0.12, 0.22), 0.82),
        "shaman_trim": make_solid("ShamanTrim", (0.48, 0.14, 0.78), 0.68),
        "bone": make_solid("SkullBone", (0.88, 0.85, 0.76), 0.66),
        "leather": make_solid("DarkLeather", (0.20, 0.14, 0.12), 0.78),
    }


def apply_box_uv(bm: bmesh.types.BMesh, scale: float = 0.75):
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for l in f.loops:
            c = l.vert.co
            if az >= ax and az >= ay:
                u, v = c.x * scale, c.y * scale
            elif ax >= ay:
                u, v = c.y * scale, c.z * scale
            else:
                u, v = c.x * scale, c.z * scale
            l[uv_layer].uv = (u, v)


def make_joint(name: str, loc, parent=None):
    j = bpy.data.objects.new(name, None)
    j.empty_display_type = "PLAIN_AXES"
    j.empty_display_size = 0.10
    j.location = Vector(loc)
    bpy.context.collection.objects.link(j)
    if parent:
        j.parent = parent
    return j


class PartGroup:
    """Multi-material bmesh builder parented to a joint. Flips Y so authored +Y -> Blender -Y (Babylon +Z)."""

    def __init__(self, prefix: str, parent, pal: dict):
        self.prefix = prefix
        self.parent = parent
        self.pal = pal
        self.bms: dict[str, bmesh.types.BMesh] = {}

    def _bm(self, mk: str) -> bmesh.types.BMesh:
        if mk not in self.bms:
            self.bms[mk] = bmesh.new()
        return self.bms[mk]

    def _xform(self, loc, rot=(0, 0, 0), scale=(1, 1, 1)) -> Matrix:
        return Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1.0))

    def box(self, mk: str, loc, size, rot=(0, 0, 0)):
        bmesh.ops.create_cube(self._bm(mk), size=1.0, matrix=self._xform(loc, rot, size))

    def cyl(self, mk: str, loc, r1, r2, h, segs=10, rot=(0, 0, 0)):
        bmesh.ops.create_cone(
            self._bm(mk), cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=h,
            matrix=self._xform(loc, rot),
        )

    def sphere(self, mk: str, loc, r, scale=(1, 1, 1), subdiv=2, rot=(0, 0, 0)):
        bmesh.ops.create_icosphere(self._bm(mk), subdivisions=subdiv, radius=r, matrix=self._xform(loc, rot, scale))

    def wheel(self, rim_mk: str, hub_mk: str, loc, radius: float = 0.26, width: float = 0.08):
        self.cyl(rim_mk, loc, radius, radius, width, segs=12, rot=(0, math.pi * 0.5, 0))
        self.cyl(hub_mk, loc, radius * 0.68, radius * 0.68, width * 1.12, segs=10, rot=(0, math.pi * 0.5, 0))
        self.cyl(rim_mk, loc, radius * 0.24, radius * 0.24, width * 1.45, segs=8, rot=(0, math.pi * 0.5, 0))

    def build(self, flip_y: bool = True):
        for mk, bm in self.bms.items():
            if len(bm.verts) == 0:
                bm.free()
                continue
            if flip_y:
                for v in bm.verts:
                    v.co.y = -v.co.y
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            apply_box_uv(bm, scale=0.75)
            mesh = bpy.data.meshes.new(f"{self.prefix}_{mk}")
            bm.to_mesh(mesh)
            bm.free()
            obj = bpy.data.objects.new(f"{self.prefix}_{mk}", mesh)
            bpy.context.collection.objects.link(obj)
            obj.parent = self.parent
            obj.data.materials.append(self.pal[mk])


def export_glb(filepath: str):
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
    )
    subprocess.run(["node", OPTIMIZER, filepath], check=True)


# ── 1. ROMAN CATAPULT (ONAGER) ────────────────────────────────────────


def build_romans_catapult():
    clear_scene()
    pal = make_palette()
    root = make_joint("J_Root", (0, 0, 0))
    wheel_l = make_joint("J_WheelL", (-0.54, 0, 0.28), root)
    wheel_r = make_joint("J_WheelR", (0.54, 0, 0.28), root)
    arm_j = make_joint("J_Arm", (0, -0.08, 0.54), root)

    # Heavy timber frame + upright stanchions + crossbeam + crimson side shields
    gb = PartGroup("Body", root, pal)
    for sx in (-0.42, 0.42):
        gb.box("wood", (sx, 0, 0.34), (0.14, 1.38, 0.14))
        gb.box("wood", (sx, 0.18, 0.78), (0.13, 0.16, 0.86))
        gb.box("wood", (sx, -0.18, 0.62), (0.11, 0.62, 0.11), rot=(0.62, 0, 0))
        gb.box("crimson", (sx * 1.16, 0.08, 0.52), (0.05, 0.72, 0.36))
        gb.box("gold", (sx * 1.20, 0.08, 0.52), (0.02, 0.46, 0.08))
    gb.box("wood", (0, 0.58, 0.36), (0.96, 0.18, 0.14))
    gb.box("wood", (0, -0.58, 0.36), (0.96, 0.18, 0.14))
    gb.box("wood", (0, 0.18, 1.16), (0.98, 0.18, 0.16))
    gb.cyl("rope", (0, 0.08, 0.42), 0.09, 0.09, 0.84, segs=8, rot=(0, math.pi * 0.5, 0))
    gb.build()

    # Rolling left & right wheel pairs
    for jw, nm in ((wheel_l, "WheelL"), (wheel_r, "WheelR")):
        gw = PartGroup(nm, jw, pal)
        gw.wheel("bronze", "dark_wood", (0, 0.44, 0), 0.28, 0.09)
        gw.wheel("bronze", "dark_wood", (0, -0.44, 0), 0.28, 0.09)
        gw.build()

    # Throwing arm + cup + granite boulder
    ga = PartGroup("Arm", arm_j, pal)
    ga.box("wood", (0, -0.34, 0.36), (0.11, 0.96, 0.11), rot=(-0.62, 0, 0))
    ga.cyl("bronze", (0, -0.72, 0.68), 0.18, 0.22, 0.16, segs=10)
    ga.sphere("boulder", (0, -0.72, 0.82), 0.18, subdiv=1)
    ga.build()

    export_glb(os.path.join(WM_DIR, "romans_catapult.glb"))


# ── 2. VIKING BATTERING RAM ───────────────────────────────────────────


def build_vikings_ram():
    clear_scene()
    pal = make_palette()
    root = make_joint("J_Root", (0, 0, 0))
    wheel_l = make_joint("J_WheelL", (-0.56, 0, 0.26), root)
    wheel_r = make_joint("J_WheelR", (0.56, 0, 0.26), root)
    arm_j = make_joint("J_Arm", (0, 0.0, 0.66), root)

    gb = PartGroup("Body", root, pal)
    # Sturdy timber base & corner posts
    for sx in (-0.46, 0.46):
        gb.box("viking_timber", (sx, 0, 0.30), (0.14, 1.48, 0.14))
        for sy in (-0.52, 0.52):
            gb.box("viking_timber", (sx, sy, 0.72), (0.12, 0.12, 0.74))
        # Pitched Nordic A-frame clinker roof panels meeting at the ridge beam
        gb.box("viking_timber", (sx * 0.36, 0, 1.32), (0.76, 1.62, 0.10), rot=(0, sx * 0.64, 0))
        # Flanking Nordic round shields
        for sy in (-0.34, 0.34):
            gb.cyl("nordic_blue" if sy > 0 else "crimson", (sx * 1.16, sy, 0.70), 0.22, 0.22, 0.05, segs=12, rot=(0, math.pi * 0.5, 0))
            gb.sphere("gold", (sx * 1.20, sy, 0.70), 0.06)
    gb.box("dark_wood", (0, 0, 1.52), (0.16, 1.68, 0.12))
    gb.build()

    for jw, nm in ((wheel_l, "WheelL"), (wheel_r, "WheelR")):
        gw = PartGroup(nm, jw, pal)
        gw.wheel("iron", "dark_wood", (0, 0.46, 0), 0.26, 0.10)
        gw.wheel("iron", "dark_wood", (0, -0.46, 0), 0.26, 0.10)
        gw.build()

    # Hanging dragon-headed iron-capped battering ram beam
    ga = PartGroup("Arm", arm_j, pal)
    ga.cyl("dark_wood", (0, 0.14, 0), 0.16, 0.14, 1.66, segs=10, rot=(math.pi * 0.5, 0, 0))
    ga.cyl("steel", (0, 0.94, 0), 0.19, 0.12, 0.38, segs=8, rot=(math.pi * 0.5, 0, 0))
    for sx in (-1, 1):
        ga.cyl("gold", (sx * 0.14, 0.88, 0.14), 0.036, 0.01, 0.24, segs=6, rot=(0.2, sx * 0.45, 0))
    ga.build()

    export_glb(os.path.join(WM_DIR, "vikings_ram.glb"))


# ── 3. MAYAN CANNON (GILDED BOMBARD) ──────────────────────────────────


def build_mayans_cannon():
    clear_scene()
    pal = make_palette()
    root = make_joint("J_Root", (0, 0, 0))
    wheel_l = make_joint("J_WheelL", (-0.52, 0, 0.30), root)
    wheel_r = make_joint("J_WheelR", (0.52, 0, 0.30), root)
    arm_j = make_joint("J_Arm", (0, -0.05, 0.68), root)

    gb = PartGroup("Body", root, pal)
    gb.box("limestone", (0, -0.08, 0.42), (0.84, 1.24, 0.26))
    gb.box("jade", (0, -0.10, 0.60), (0.68, 0.92, 0.16))
    for sx in (-0.34, 0.34):
        gb.box("limestone", (sx, 0.05, 0.72), (0.14, 0.72, 0.36))
    # Rear powder keg
    gb.cyl("dark_wood", (0, -0.52, 0.72), 0.16, 0.16, 0.30, segs=10)
    gb.build()

    for jw, nm in ((wheel_l, "WheelL"), (wheel_r, "WheelR")):
        gw = PartGroup(nm, jw, pal)
        gw.wheel("gold", "limestone", (0, 0.34, 0), 0.30, 0.10)
        gw.wheel("gold", "limestone", (0, -0.36, 0), 0.24, 0.09)
        gw.build()

    # Heavy gilded bronze bombard barrel + glowing fuse
    ga = PartGroup("Arm", arm_j, pal)
    ga.cyl("bronze", (0, 0.22, 0.08), 0.22, 0.16, 1.32, segs=14, rot=(math.pi * 0.46, 0, 0))
    ga.cyl("gold", (0, 0.80, 0.14), 0.20, 0.20, 0.12, segs=14, rot=(math.pi * 0.46, 0, 0))
    ga.cyl("gold", (0, -0.10, 0.04), 0.24, 0.24, 0.12, segs=14, rot=(math.pi * 0.46, 0, 0))
    ga.sphere("flame", (0, -0.38, 0.22), 0.07, subdiv=1)
    ga.build()

    export_glb(os.path.join(WM_DIR, "mayans_cannon.glb"))


# ── 4. TROJAN BALLISTA ────────────────────────────────────────────────


def build_trojans_ballista():
    clear_scene()
    pal = make_palette()
    root = make_joint("J_Root", (0, 0, 0))
    wheel_l = make_joint("J_WheelL", (-0.50, 0, 0.28), root)
    wheel_r = make_joint("J_WheelR", (0.50, 0, 0.28), root)
    arm_j = make_joint("J_Arm", (0, 0.0, 0.88), root)

    gb = PartGroup("Body", root, pal)
    gb.box("wood", (0, 0, 0.36), (0.86, 1.24, 0.14))
    gb.cyl("bronze", (0, 0, 0.62), 0.20, 0.14, 0.46, segs=10)
    # Curved bronze prow shield at front
    gb.box("bronze", (0, 0.56, 0.62), (0.72, 0.08, 0.44))
    gb.sphere("gold", (0, 0.61, 0.62), 0.10)
    gb.build()

    for jw, nm in ((wheel_l, "WheelL"), (wheel_r, "WheelR")):
        gw = PartGroup(nm, jw, pal)
        gw.wheel("bronze", "wood", (0, 0.38, 0), 0.28, 0.09)
        gw.wheel("bronze", "wood", (0, -0.38, 0), 0.24, 0.09)
        gw.build()

    # Torsion crossbow frame, twin curved bow arms, taut rope & iron siege bolt
    ga = PartGroup("Arm", arm_j, pal)
    ga.box("wood", (0, 0.0, 0.0), (0.20, 1.38, 0.14))
    ga.box("bronze", (0, 0.46, 0.04), (0.64, 0.22, 0.22))
    for sx in (-1, 1):
        ga.cyl("rope", (sx * 0.26, 0.46, 0.04), 0.08, 0.08, 0.34, segs=8)
        ga.box("wood", (sx * 0.64, 0.34, 0.04), (0.68, 0.10, 0.09), rot=(0, 0, -sx * 0.34))
        ga.box("rope", (sx * 0.46, -0.02, 0.06), (0.94, 0.028, 0.028), rot=(0, 0, sx * 0.64))
    # Heavy steel-tipped bolt
    ga.cyl("dark_wood", (0, 0.18, 0.12), 0.036, 0.030, 1.28, segs=6, rot=(math.pi * 0.5, 0, 0))
    ga.cyl("steel", (0, 0.88, 0.12), 0.075, 0.01, 0.22, segs=4, rot=(math.pi * 0.5, 0, 0))
    ga.build()

    export_glb(os.path.join(WM_DIR, "trojans_ballista.glb"))


# ── 5. DARK TRIBE SIEGE ENGINE ────────────────────────────────────────


def build_dark_engine():
    clear_scene()
    pal = make_palette()
    root = make_joint("J_Root", (0, 0, 0))
    wheel_l = make_joint("J_WheelL", (-0.54, 0, 0.30), root)
    wheel_r = make_joint("J_WheelR", (0.54, 0, 0.30), root)
    arm_j = make_joint("J_Arm", (0, 0.0, 0.92), root)

    gb = PartGroup("Body", root, pal)
    gb.box("basalt", (0, 0, 0.42), (0.92, 1.38, 0.26))
    for sx in (-0.42, 0.42):
        gb.cyl("basalt", (sx, 0.36, 0.92), 0.14, 0.03, 0.92, segs=5, rot=(0.24, -sx * 0.28, 0))
        gb.cyl("basalt", (sx, -0.36, 0.84), 0.12, 0.03, 0.78, segs=5, rot=(-0.22, -sx * 0.24, 0))
    gb.build()

    for jw, nm in ((wheel_l, "WheelL"), (wheel_r, "WheelR")):
        gw = PartGroup(nm, jw, pal)
        gw.wheel("iron", "basalt", (0, 0.42, 0), 0.30, 0.10)
        gw.wheel("iron", "basalt", (0, -0.42, 0), 0.30, 0.10)
        gw.build()

    # Levitating glowing violet blight-orb & obsidian prongs
    ga = PartGroup("Arm", arm_j, pal)
    ga.sphere("violet_glow", (0, 0.14, 0.18), 0.26, subdiv=2)
    for sx in (-1, 1):
        ga.cyl("basalt", (sx * 0.28, 0.22, 0.12), 0.06, 0.015, 0.56, segs=5, rot=(0.45, -sx * 0.22, 0))
    ga.build()

    export_glb(os.path.join(WM_DIR, "dark_engine.glb"))


# ── 6. SHARED DONKEY TRADE CART ───────────────────────────────────────


def build_donkey_cart():
    clear_scene()
    pal = make_palette()
    root = make_joint("J_Root", (0, 0, 0))
    wheel_l = make_joint("J_WheelL", (-0.46, 0.34, 0.26), root)
    wheel_r = make_joint("J_WheelR", (0.46, 0.34, 0.26), root)

    gb = PartGroup("Body", root, pal)
    # ── Adorable Donkey in front (authored +Y -> flipped to -Y / Babylon +Z!) ──
    # Torso & rump
    gb.sphere("donkey_coat", (0, 0.52, 0.54), 0.22, scale=(0.86, 1.48, 0.92))
    # 4 slender donkey legs & hooves
    for sx in (-0.12, 0.12):
        for sy in (0.30, 0.72):
            gb.cyl("donkey_coat", (sx, sy, 0.24), 0.048, 0.042, 0.42, segs=6)
            gb.cyl("donkey_mane", (sx, sy, 0.05), 0.052, 0.050, 0.08, segs=6)
    # Tail & dark dorsal mane
    gb.cyl("donkey_mane", (0, 0.18, 0.44), 0.025, 0.015, 0.26, segs=5, rot=(-0.45, 0, 0))
    # Neck, head, light muzzle & iconic long donkey ears!
    gb.cyl("donkey_coat", (0, 0.80, 0.70), 0.11, 0.085, 0.34, segs=8, rot=(-0.42, 0, 0))
    gb.box("donkey_mane", (0, 0.74, 0.76), (0.04, 0.08, 0.26), rot=(-0.42, 0, 0))
    gb.sphere("donkey_coat", (0, 0.92, 0.84), 0.12, scale=(0.85, 1.25, 0.92))
    gb.sphere("donkey_muzzle", (0, 1.05, 0.80), 0.085, scale=(0.88, 1.0, 0.85))
    for sx in (-0.07, 0.07):
        gb.box("donkey_coat", (sx, 0.88, 1.02), (0.045, 0.055, 0.22), rot=(-0.22, sx * 2.2, 0))
        gb.sphere("donkey_mane", (sx * 1.15, 0.96, 0.87), 0.022, subdiv=1)

    # Leather collar & wooden harness shafts connecting donkey to cart
    gb.box("leather", (0, 0.72, 0.58), (0.38, 0.09, 0.14))
    for sx in (-0.28, 0.28):
        gb.box("dark_wood", (sx, 0.26, 0.46), (0.055, 0.96, 0.055))

    # ── 2-Wheeled Timber Trade Cart behind donkey (authored -Y) ──
    gb.box("wood", (0, -0.34, 0.36), (0.76, 0.88, 0.10))
    for sx in (-0.36, 0.36):
        gb.box("wood", (sx, -0.34, 0.56), (0.06, 0.88, 0.32))
    gb.box("wood", (0, -0.76, 0.56), (0.76, 0.06, 0.32))
    gb.box("wood", (0, 0.08, 0.56), (0.76, 0.06, 0.32))

    # Cargo load: plump burlap grain sacks + oak barrel + golden trade chest!
    gb.sphere("burlap", (-0.16, -0.24, 0.58), 0.20, scale=(1.0, 1.2, 0.88))
    gb.sphere("burlap", (0.14, -0.22, 0.56), 0.18, scale=(1.0, 1.1, 0.85))
    gb.cyl("dark_wood", (0.12, -0.52, 0.58), 0.16, 0.16, 0.34, segs=10)
    gb.cyl("iron", (0.12, -0.52, 0.66), 0.168, 0.168, 0.04, segs=10)
    gb.box("gold", (-0.16, -0.54, 0.54), (0.24, 0.22, 0.20))
    gb.build()

    # Cart wheels at y = +0.34 in Blender (since cart body y = -0.34 flipped to +0.34!)
    for jw, nm in ((wheel_l, "WheelL"), (wheel_r, "WheelR")):
        gw = PartGroup(nm, jw, pal)
        gw.wheel("iron", "wood", (0, 0, 0), 0.26, 0.08)
        gw.build(flip_y=False)

    export_glb(os.path.join(SPEC_DIR, "donkey_cart.glb"))


# ── 7. DARK TRIBE BLIGHT SHAMAN (CANONICAL WUSELFAKTOR RIG) ───────────


def build_dark_shaman():
    clear_scene()
    pal = make_palette()

    pelvis = make_joint("J_Pelvis", (0, 0, 0.44))
    torso = make_joint("J_Torso", (0, 0, 0.10), pelvis)
    head = make_joint("J_Head", (0, 0, 0.42), torso)
    arm_l = make_joint("J_ShoulderL", (-0.23, 0, 0.32), torso)
    arm_r = make_joint("J_ShoulderR", (0.23, 0, 0.32), torso)
    hip_l = make_joint("J_HipL", (-0.10, 0, 0.0), pelvis)
    hip_r = make_joint("J_HipR", (0.10, 0, 0.0), pelvis)

    # Flowing dark robe skirt + violet sash
    gp = PartGroup("Pelvis", pelvis, pal)
    gp.cyl("shaman_robe", (0, 0, -0.06), 0.24, 0.17, 0.30, segs=12)
    gp.cyl("shaman_trim", (0, 0, 0.05), 0.185, 0.185, 0.06, segs=12)
    gp.sphere("violet_glow", (0, 0.18, 0.05), 0.045, subdiv=1)
    gp.build()

    # Robed torso + bone shoulder pauldrons & ritual mantle
    gt = PartGroup("Torso", torso, pal)
    gt.cyl("shaman_robe", (0, 0, 0.20), 0.17, 0.21, 0.38, segs=12)
    gt.cyl("shaman_trim", (0, -0.02, 0.34), 0.25, 0.18, 0.14, segs=12)
    for sx in (-0.21, 0.21):
        gt.sphere("bone", (sx, 0.02, 0.36), 0.085, subdiv=1)
    gt.build()

    # Hooded cowl + carved bone skull-mask + twisted horns + glowing violet eyes!
    gh = PartGroup("Head", head, pal)
    gh.sphere("shaman_skin", (0, 0, 0.12), 0.15, scale=(0.95, 1.0, 1.05))
    gh.sphere("shaman_robe", (0, -0.03, 0.17), 0.185, scale=(1.04, 1.12, 1.08))
    gh.cyl("shaman_robe", (0, -0.16, 0.22), 0.12, 0.02, 0.22, segs=8, rot=(-0.62, 0, 0))
    # Bone mask plate & glowing eyes
    gh.sphere("bone", (0, 0.12, 0.12), 0.115, scale=(0.95, 0.45, 1.05))
    for sx in (-0.050, 0.050):
        gh.sphere("violet_glow", (sx, 0.155, 0.145), 0.022, subdiv=1)
    for sx in (-1, 1):
        gh.cyl("bone", (sx * 0.16, 0.02, 0.32), 0.038, 0.008, 0.26, segs=6, rot=(0.1, sx * 0.45, 0))
    gh.build()

    # Arms + tall twisted obsidian & glowing violet crystal blight-staff in right hand
    for side, j_arm, nm in ((-1, arm_l, "ArmL"), (1, arm_r, "ArmR")):
        ga = PartGroup(nm, j_arm, pal)
        ga.sphere("shaman_robe", (0, 0, 0.0), 0.078)
        ga.cyl("shaman_robe", (0, 0, -0.14), 0.068, 0.056, 0.24, segs=8)
        ga.sphere("shaman_skin", (0, 0, -0.27), 0.050)
        if side == 1:
            ga.cyl("basalt", (0, 0.12, -0.08), 0.024, 0.020, 0.88, segs=6, rot=(0.14, 0, 0))
            ga.sphere("violet_glow", (0, 0.18, 0.36), 0.085, subdiv=1)
            for sx in (-0.07, 0.07):
                ga.cyl("bone", (sx, 0.17, 0.34), 0.022, 0.006, 0.20, segs=5, rot=(0.1, -sx * 4.0, 0))
        ga.build()

    for j_hip, nm in ((hip_l, "LegL"), (hip_r, "LegR")):
        gl = PartGroup(nm, j_hip, pal)
        gl.cyl("shaman_robe", (0, 0, -0.14), 0.065, 0.056, 0.26, segs=8)
        gl.box("leather", (0, 0.05, -0.39), (0.11, 0.17, 0.07))
        gl.build()

    export_glb(os.path.join(SPEC_DIR, "shaman.glb"))


def main():
    print("=== S4WN Art Pipeline: Building 5 War Machines, Donkey Cart & Dark Shaman ===")
    build_romans_catapult()
    print("  Built romans_catapult.glb")
    build_vikings_ram()
    print("  Built vikings_ram.glb")
    build_mayans_cannon()
    print("  Built mayans_cannon.glb")
    build_trojans_ballista()
    print("  Built trojans_ballista.glb")
    build_dark_engine()
    print("  Built dark_engine.glb")
    build_donkey_cart()
    print("  Built donkey_cart.glb")
    build_dark_shaman()
    print("  Built shaman.glb")
    print("=== All 7 Siege & Special Unit Models Complete ===")


if __name__ == "__main__":
    main()
