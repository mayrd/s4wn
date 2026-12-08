#!/usr/bin/env python3
"""
S4WN Art Pipeline — 15 Sculpted Faction Monuments / Zierobjekte (Blender 4.0)

Replaces legacy primitive monuments with 15 culturally iconic Settlers IV
Zierobjekte under assets/models/monuments/{nation}_{tier}.glb, reusing the
unified Art-Bible PBR ORM material suites and gltf-transform WebP optimization.
All monuments face Blender -Y -> Babylon +Z (front camera-facing) and include
-0.20m subterranean foundation skirts for slope-proof terrain grounding.

Usage:
  blender --background --python scripts/art_pipeline/build_monuments_v2.py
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
MON_DIR = os.path.join(ROOT, "assets", "models", "monuments")
OPTIMIZER = os.path.join(ROOT, "scripts", "art_pipeline", "optimize_glb.mjs")
os.makedirs(MON_DIR, exist_ok=True)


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


def make_solid(name: str, color, roughness: float = 0.62, metallic: float = 0.0, emission=None, em_str: float = 2.4):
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
        "travertine": make_pbr_tex("roman_travertine", RMAT_DIR),
        "wood": make_pbr_tex("roman_wood_planks", RMAT_DIR),
        "fjord_stone": make_pbr_tex("viking_fjord_stone", FMAT_DIR),
        "viking_timber": make_pbr_tex("viking_timber", FMAT_DIR),
        "limestone": make_pbr_tex("mayan_limestone", FMAT_DIR),
        "jade": make_pbr_tex("mayan_jade_relief", FMAT_DIR),
        "marble": make_pbr_tex("trojan_marble", FMAT_DIR),
        "bronze_tex": make_pbr_tex("trojan_bronze", FMAT_DIR),
        "basalt": make_pbr_tex("dark_basalt", FMAT_DIR),
        "gold": make_solid("MonumentGold", (0.92, 0.74, 0.24), 0.30, 0.52),
        "bronze": make_solid("MonumentBronze", (0.82, 0.58, 0.24), 0.34, 0.48),
        "steel": make_solid("MonumentSteel", (0.74, 0.78, 0.84), 0.34, 0.48),
        "crimson": make_solid("RomanCrimson", (0.66, 0.12, 0.12), 0.70),
        "nordic_blue": make_solid("NordicBlue", (0.14, 0.36, 0.76), 0.70),
        "laurel": make_solid("LaurelGreen", (0.20, 0.48, 0.20), 0.68),
        "cream_marble": make_solid("CreamMarble", (0.90, 0.87, 0.81), 0.44, 0.04),
        "flame": make_solid("BrazierFlame", (1.0, 0.68, 0.18), 0.35, 0.0, emission=(1.0, 0.52, 0.10), em_str=2.8),
        "violet_glow": make_solid("DarkCrystalGlow", (0.74, 0.28, 1.0), 0.22, 0.15, emission=(0.66, 0.18, 0.96), em_str=3.0),
        "portal_glow": make_solid("ShadowPortal", (0.46, 0.14, 0.86), 0.18, 0.0, emission=(0.54, 0.14, 0.92), em_str=2.4),
    }


def apply_box_uv(bm: bmesh.types.BMesh, scale: float = 0.65):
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


class Sculptor:
    """Groups meshes by material, adds -0.20m skirted plinths, and exports facing -Y -> Babylon +Z."""

    def __init__(self, pal: dict):
        self.pal = pal
        self.bms: dict[str, bmesh.types.BMesh] = {}

    def _bm(self, mk: str) -> bmesh.types.BMesh:
        if mk not in self.bms:
            self.bms[mk] = bmesh.new()
        return self.bms[mk]

    def _xform(self, loc, rot=(0, 0, 0), scale=(1, 1, 1)) -> Matrix:
        return Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1.0))

    def box(self, mk: str, loc, size, rot=(0, 0, 0)):
        bm = self._bm(mk)
        mat = self._xform(loc, rot, size)
        bmesh.ops.create_cube(bm, size=1.0, matrix=mat)

    def cyl(self, mk: str, loc, r1, r2, h, segs=12, rot=(0, 0, 0)):
        bm = self._bm(mk)
        mat = self._xform(loc, rot)
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=h, matrix=mat)

    def sphere(self, mk: str, loc, r, scale=(1, 1, 1), subdiv=2, rot=(0, 0, 0)):
        bm = self._bm(mk)
        mat = self._xform(loc, rot, scale)
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r, matrix=mat)

    def torus(self, mk: str, loc, major_r, minor_r, maj_segs=20, min_segs=8, rot=(0, 0, 0)):
        bm = self._bm(mk)
        xform = self._xform(loc, rot)
        rings = []
        for i in range(maj_segs):
            a = 2.0 * math.pi * i / maj_segs
            ca, sa = math.cos(a), math.sin(a)
            ring = []
            for j in range(min_segs):
                b = 2.0 * math.pi * j / min_segs
                cb, sb = math.cos(b), math.sin(b)
                r = major_r + minor_r * cb
                pt = xform @ Vector((r * ca, minor_r * sb, r * sa))
                ring.append(bm.verts.new(pt))
            rings.append(ring)
        for i in range(maj_segs):
            r0 = rings[i]
            r1 = rings[(i + 1) % maj_segs]
            for j in range(min_segs):
                j1 = (j + 1) % min_segs
                try:
                    bm.faces.new((r0[j], r1[j], r1[j1], r0[j1]))
                except ValueError:
                    pass

    def stepped_plinth(self, mk: str, width: float, height: float = 0.28):
        # Subterranean foundation skirt (-0.20m to 0.02m) + stepped terrace
        self.box(mk, (0, 0, -0.09), (width * 1.06, width * 1.06, 0.22))
        self.box(mk, (0, 0, height * 0.40), (width, width, height * 0.80))
        self.box(mk, (0, 0, height * 0.90), (width * 0.84, width * 0.84, height * 0.28))

    def export(self, filepath: str, face_front_neg_y: bool = True):
        # By default build scripts author fronts at +Y; rotate 180° around Z so front is Blender -Y -> Babylon +Z
        rot180 = Matrix.Rotation(math.pi, 4, "Z") if face_front_neg_y else Matrix.Identity(4)
        for mk, bm in self.bms.items():
            if len(bm.verts) == 0:
                bm.free()
                continue
            if face_front_neg_y:
                bmesh.ops.transform(bm, matrix=rot180, verts=bm.verts)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            apply_box_uv(bm, scale=0.68)
            mesh = bpy.data.meshes.new(f"Mon_{mk}")
            bm.to_mesh(mesh)
            bm.free()
            obj = bpy.data.objects.new(f"Mon_{mk}", mesh)
            bpy.context.collection.objects.link(obj)
            obj.data.materials.append(self.pal[mk])

        bpy.ops.export_scene.gltf(
            filepath=filepath,
            export_format="GLB",
            export_yup=True,
            export_apply=True,
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
            export_cameras=False,
            export_lights=False,
        )
        subprocess.run(["node", OPTIMIZER, filepath], check=True)


# ── ROMANS ────────────────────────────────────────────────────────────


def build_romans_small(s: Sculptor):
    """Roman Marble Bust on Fluted Pedestal with Golden Laurel."""
    s.stepped_plinth("travertine", 0.96, 0.28)
    s.cyl("travertine", (0, 0, 0.68), 0.26, 0.22, 0.78, segs=12)
    s.box("travertine", (0, 0, 1.10), (0.56, 0.56, 0.10))
    # Sculpted marble shoulders, neck & imperial head
    s.sphere("cream_marble", (0, 0, 1.28), 0.24, scale=(1.15, 0.72, 0.78))
    s.cyl("cream_marble", (0, 0, 1.46), 0.08, 0.075, 0.18, segs=10)
    s.sphere("cream_marble", (0, 0.02, 1.62), 0.16, scale=(0.90, 1.0, 1.12))
    s.sphere("cream_marble", (0, 0.16, 1.60), 0.032)
    # Golden laurel wreath & front tablet
    s.torus("gold", (0, 0.0, 1.68), 0.155, 0.024, maj_segs=14, min_segs=6, rot=(math.pi * 0.52, 0, 0))
    s.box("gold", (0, 0.24, 0.70), (0.28, 0.04, 0.22))


def build_romans_medium(s: Sculptor):
    """Roman Travertine Obelisk with Golden Pyramidion & Crimson Banners."""
    s.stepped_plinth("travertine", 1.24, 0.34)
    # Corner gilded bronze corner-balls
    for sx in (-0.42, 0.42):
        for sy in (-0.42, 0.42):
            s.sphere("gold", (sx, sy, 0.44), 0.085)
    # Tapered square travertine shaft
    s.cyl("travertine", (0, 0, 1.38), 0.36, 0.18, 1.98, segs=4, rot=(0, 0, math.pi * 0.25))
    # Golden pyramidion tip
    s.cyl("gold", (0, 0, 2.58), 0.18, 0.01, 0.44, segs=4, rot=(0, 0, math.pi * 0.25))
    # Crimson SPQR front banner & gilded wreath medallion
    s.box("crimson", (0, 0.29, 1.08), (0.28, 0.05, 0.72))
    s.cyl("gold", (0, 0.31, 1.48), 0.13, 0.13, 0.04, segs=12, rot=(math.pi * 0.5, 0, 0))


def build_romans_grand(s: Sculptor):
    """Roman Triumphal Arch with Twin Columns, Recessed Vault & Golden Eagle."""
    s.stepped_plinth("travertine", 1.78, 0.32)
    # Twin massive piers & engaged fluted columns
    for sx in (-0.56, 0.56):
        s.box("travertine", (sx, 0, 1.12), (0.48, 0.58, 1.64))
        for sy in (-0.30, 0.30):
            s.cyl("cream_marble", (sx, sy, 1.10), 0.11, 0.095, 1.54, segs=10)
            s.box("gold", (sx, sy, 1.90), (0.24, 0.24, 0.08))
    # Arch spandrels & stepped attic entablature
    s.box("travertine", (0, 0, 1.96), (1.72, 0.64, 0.38))
    s.box("cream_marble", (0, 0, 2.22), (1.84, 0.74, 0.14))
    s.box("travertine", (0, 0, 2.48), (1.36, 0.54, 0.38))
    # Crimson flanking banners & golden frieze plaque
    s.box("gold", (0, 0.29, 2.48), (0.86, 0.05, 0.22))
    for sx in (-0.56, 0.56):
        s.box("crimson", (sx, 0.32, 1.16), (0.20, 0.04, 0.78))
    # Golden Imperial Eagle perched atop the Triumphal Arch
    s.box("gold", (0, 0, 2.74), (0.42, 0.30, 0.12))
    s.sphere("gold", (0, 0.02, 2.94), 0.14, scale=(0.85, 1.1, 1.2))
    for sx in (-1, 1):
        s.box("gold", (sx * 0.28, -0.02, 2.98), (0.36, 0.07, 0.22), rot=(0, -sx * 0.42, 0))


# ── VIKINGS ───────────────────────────────────────────────────────────


def build_vikings_small(s: Sculptor):
    """Viking Carved Standing Runestone."""
    s.stepped_plinth("fjord_stone", 0.96, 0.24)
    # Tapered natural faceted monolith
    s.cyl("fjord_stone", (0, 0, 0.96), 0.36, 0.20, 1.46, segs=6, rot=(0.04, -0.03, 0.2))
    s.sphere("fjord_stone", (0, 0.02, 1.66), 0.21, scale=(1.0, 0.78, 0.95), subdiv=1)
    # Carved Nordic blue & golden rune band on front face
    s.box("nordic_blue", (0, 0.24, 0.96), (0.28, 0.04, 0.92))
    s.box("gold", (0, 0.27, 1.05), (0.05, 0.04, 0.66))
    s.box("gold", (0.07, 0.27, 1.16), (0.14, 0.04, 0.05), rot=(0, 0.6, 0))
    s.box("gold", (-0.07, 0.27, 0.94), (0.14, 0.04, 0.05), rot=(0, -0.6, 0))


def build_vikings_medium(s: Sculptor):
    """Viking Crossed Battle-Axes & Shield Statue."""
    s.stepped_plinth("fjord_stone", 1.24, 0.30)
    s.cyl("viking_timber", (0, 0, 0.72), 0.32, 0.28, 0.86, segs=8)
    # Twin crossed bearded battle-axes
    for sx in (-1, 1):
        s.cyl("viking_timber", (sx * 0.04, 0, 1.48), 0.048, 0.042, 1.62, segs=8, rot=(0, sx * 0.56, 0))
        s.box("steel", (sx * 0.44, 0.02, 1.94), (0.36, 0.08, 0.38), rot=(0, sx * 0.32, 0))
    # Iconic Viking round shield & steel boss mounted center-front
    s.cyl("nordic_blue", (0, 0.12, 1.42), 0.42, 0.42, 0.08, segs=14, rot=(math.pi * 0.5, 0, 0))
    s.torus("steel", (0, 0.14, 1.42), 0.42, 0.04, maj_segs=14, min_segs=6, rot=(0, 0, 0))
    s.sphere("gold", (0, 0.18, 1.42), 0.12)


def build_vikings_grand(s: Sculptor):
    """Viking Clinker Dragon Ship Prow Monument."""
    s.stepped_plinth("fjord_stone", 1.76, 0.30)
    # Timber keel cradle & sweeping curved longship bow
    s.box("viking_timber", (0, 0, 0.68), (0.86, 1.44, 0.56))
    s.box("viking_timber", (0, 0.56, 1.08), (0.58, 0.56, 0.56), rot=(-0.38, 0, 0))
    s.cyl("viking_timber", (0, 0.74, 1.68), 0.14, 0.08, 0.92, segs=8, rot=(-0.22, 0, 0))
    # Golden carved Dragon Figurehead facing +Y (flipped to -Y on export)
    s.sphere("gold", (0, 0.86, 2.16), 0.20, scale=(0.85, 1.35, 0.95))
    s.box("gold", (0, 1.06, 2.12), (0.16, 0.24, 0.14))
    for sx in (-1, 1):
        s.cyl("gold", (sx * 0.14, 0.78, 2.34), 0.036, 0.01, 0.26, segs=6, rot=(-0.3, sx * 0.45, 0))
    # Gunwale round shields along both flanks
    for sx in (-1, 1):
        for sy in (-0.36, 0.04, 0.44):
            s.cyl("nordic_blue" if sy == 0.04 else "crimson", (sx * 0.46, sy, 0.86), 0.19, 0.19, 0.05, segs=12, rot=(0, math.pi * 0.5, 0))
            s.sphere("gold", (sx * 0.49, sy, 0.86), 0.055)
    # Short memorial mast & furled yardarm
    s.cyl("viking_timber", (0, -0.22, 1.56), 0.075, 0.055, 1.78, segs=8)
    s.cyl("viking_timber", (0, -0.22, 2.12), 0.045, 0.045, 1.24, segs=8, rot=(0, math.pi * 0.5, 0))
    s.box("nordic_blue", (0, -0.15, 1.80), (1.06, 0.06, 0.56))


# ── MAYANS ────────────────────────────────────────────────────────────


def build_mayans_small(s: Sculptor):
    """Mayan Carved Jade-Inlaid Stela."""
    s.stepped_plinth("limestone", 0.96, 0.28)
    s.box("limestone", (0, 0, 1.04), (0.50, 0.34, 1.52))
    s.box("jade", (0, 0.16, 1.06), (0.34, 0.06, 1.18))
    # Carved stepped crown & gold sun medallion
    s.box("limestone", (0, 0, 1.88), (0.62, 0.40, 0.18))
    s.box("gold", (0, 0.20, 1.46), (0.20, 0.06, 0.20))
    s.sphere("gold", (0, 0.20, 1.00), 0.09)


def build_mayans_medium(s: Sculptor):
    """Mayan Seated Jaguar Statue on Stepped Temple Altar."""
    s.stepped_plinth("limestone", 1.26, 0.36)
    s.box("limestone", (0, 0, 0.52), (0.86, 0.86, 0.34))
    # Seated stylized stone jaguar haunches, chest & fierce head
    s.box("limestone", (0, -0.06, 0.96), (0.52, 0.62, 0.56))
    s.cyl("limestone", (0, 0.12, 1.26), 0.24, 0.19, 0.54, segs=8, rot=(0.24, 0, 0))
    s.sphere("limestone", (0, 0.24, 1.58), 0.22, scale=(1.05, 1.15, 0.95))
    # Front legs & golden collar + jade eyes
    for sx in (-0.18, 0.18):
        s.cyl("limestone", (sx, 0.24, 0.98), 0.085, 0.075, 0.56, segs=8)
        s.sphere("gold", (sx * 0.55, 0.42, 1.62), 0.036)
        s.box("limestone", (sx * 0.82, 0.18, 1.76), (0.09, 0.08, 0.10))
    s.torus("gold", (0, 0.18, 1.38), 0.22, 0.045, maj_segs=12, min_segs=6, rot=(math.pi * 0.45, 0, 0))
    s.box("jade", (0, 0.44, 0.52), (0.48, 0.06, 0.22))


def build_mayans_grand(s: Sculptor):
    """Mayan Golden Sun Calendar Wheel atop Stepped Pyramid Plinth."""
    s.stepped_plinth("limestone", 1.76, 0.36)
    s.box("limestone", (0, 0, 0.54), (1.28, 1.12, 0.34))
    s.box("jade", (0, 0, 0.78), (0.98, 0.82, 0.18))
    # Massive vertical Golden Sun Wheel facing +Y (flipped to -Y on export)
    s.torus("gold", (0, 0, 1.74), 0.74, 0.14, maj_segs=20, min_segs=8)
    s.cyl("jade", (0, 0, 1.74), 0.56, 0.56, 0.14, segs=16, rot=(math.pi * 0.5, 0, 0))
    s.sphere("gold", (0, 0.06, 1.74), 0.24)
    # 12 radiant golden sun spikes around the wheel
    for i in range(12):
        ang = 2.0 * math.pi * i / 12
        rx = math.cos(ang) * 0.94
        rz = 1.74 + math.sin(ang) * 0.94
        s.cyl("gold", (rx, 0, rz), 0.08, 0.015, 0.28, segs=4, rot=(0, -ang + math.pi * 0.5, 0))


# ── TROJANS ───────────────────────────────────────────────────────────


def build_trojans_small(s: Sculptor):
    """Trojan Fluted Marble Pillar with Glowing Bronze Brazier."""
    s.stepped_plinth("marble", 0.96, 0.28)
    s.cyl("marble", (0, 0, 0.92), 0.24, 0.20, 1.24, segs=12)
    s.box("marble", (0, 0, 1.56), (0.56, 0.56, 0.12))
    # Flared bronze fire-bowl & glowing flame
    s.cyl("bronze", (0, 0, 1.72), 0.16, 0.28, 0.22, segs=12)
    s.sphere("flame", (0, 0, 1.92), 0.16, scale=(0.85, 0.85, 1.35))


def build_trojans_medium(s: Sculptor):
    """Iconic Sculpted Wooden Trojan Horse on Wheeled Siege Plinth."""
    s.stepped_plinth("marble", 1.34, 0.24)
    # Rolling timber platform with 4 bronze-rimmed siege wheels
    s.box("wood", (0, 0, 0.42), (0.94, 1.22, 0.14))
    for sx in (-0.50, 0.50):
        for sy in (-0.38, 0.38):
            s.cyl("bronze", (sx, sy, 0.34), 0.18, 0.18, 0.08, segs=12, rot=(0, math.pi * 0.5, 0))
    # 4 sturdy timber legs
    for sx in (-0.22, 0.22):
        for sy in (-0.32, 0.32):
            s.box("wood", (sx, sy, 0.82), (0.14, 0.16, 0.72))
    # Sculpted barrel-chested wooden horse torso & tail
    s.box("wood", (0, 0.0, 1.32), (0.54, 0.98, 0.48))
    s.box("bronze", (0, 0.0, 1.32), (0.58, 0.18, 0.52))
    s.box("wood", (0, -0.56, 1.18), (0.14, 0.18, 0.46), rot=(0.35, 0, 0))
    # Arched timber neck, sculpted horse head, snout, ears & bronze mane crest!
    s.box("wood", (0, 0.44, 1.72), (0.30, 0.34, 0.64), rot=(-0.34, 0, 0))
    s.box("wood", (0, 0.64, 2.02), (0.24, 0.50, 0.24), rot=(0.32, 0, 0))
    s.box("bronze", (0, 0.34, 1.84), (0.10, 0.22, 0.56), rot=(-0.30, 0, 0))
    for sx in (-0.09, 0.09):
        s.box("wood", (sx, 0.50, 2.22), (0.06, 0.08, 0.16))


def build_trojans_grand(s: Sculptor):
    """Trojan Aegean Marble & Bronze-Domed Triumphal Arch."""
    s.stepped_plinth("marble", 1.78, 0.32)
    for sx in (-0.56, 0.56):
        s.box("marble", (sx, 0, 1.12), (0.46, 0.54, 1.62))
        s.cyl("bronze", (sx, 0.30, 1.24), 0.24, 0.24, 0.06, segs=14, rot=(math.pi * 0.5, 0, 0))
        s.sphere("gold", (sx, 0.34, 1.24), 0.075)
    s.box("marble", (0, 0, 1.96), (1.72, 0.62, 0.34))
    s.box("bronze", (0, 0, 2.18), (1.54, 0.56, 0.14))
    # Iconic Aegean bronze dome & golden finial
    s.sphere("bronze", (0, 0, 2.28), 0.56, scale=(1.0, 0.92, 0.78))
    s.cyl("gold", (0, 0, 2.84), 0.06, 0.01, 0.36, segs=8)


# ── DARK TRIBE ────────────────────────────────────────────────────────


def build_dark_small(s: Sculptor):
    """Dark Tribe Obsidian Rune Totem with Glowing Violet Crystal."""
    s.stepped_plinth("basalt", 0.96, 0.26)
    s.cyl("basalt", (0, 0, 0.88), 0.30, 0.16, 1.26, segs=6)
    for sx in (-1, 1):
        s.cyl("basalt", (sx * 0.26, 0, 1.26), 0.08, 0.01, 0.52, segs=5, rot=(0, -sx * 0.52, 0))
    # Levitating glowing violet crystal shard
    s.cyl("violet_glow", (0, 0, 1.72), 0.14, 0.01, 0.34, segs=5)
    s.cyl("violet_glow", (0, 0, 1.46), 0.01, 0.14, 0.24, segs=5)


def build_dark_medium(s: Sculptor):
    """Dark Tribe Jagged Obsidian Spire."""
    s.stepped_plinth("basalt", 1.26, 0.32)
    s.cyl("basalt", (0, 0, 1.34), 0.38, 0.06, 2.08, segs=5)
    for i in range(4):
        ang = i * math.pi * 0.5 + 0.4
        s.cyl("basalt", (math.cos(ang) * 0.36, math.sin(ang) * 0.36, 0.86), 0.12, 0.01, 0.98, segs=5,
              rot=(math.sin(ang) * 0.25, -math.cos(ang) * 0.25, 0))
    s.sphere("violet_glow", (0, 0, 2.48), 0.16)
    s.torus("basalt", (0, 0, 1.76), 0.32, 0.055, maj_segs=10, min_segs=5, rot=(math.pi * 0.42, 0.2, 0))


def build_dark_grand(s: Sculptor):
    """Dark Tribe Horned Shadow Gate with Glowing Portal."""
    s.stepped_plinth("basalt", 1.80, 0.32)
    for sx in (-0.58, 0.58):
        s.cyl("basalt", (sx, 0, 1.18), 0.30, 0.18, 1.78, segs=6)
        s.cyl("basalt", (sx * 1.12, 0, 2.28), 0.14, 0.015, 0.96, segs=5, rot=(0, -sx * 0.38, 0))
    s.box("basalt", (0, 0, 2.06), (1.64, 0.46, 0.36))
    s.sphere("violet_glow", (0, 0.24, 2.06), 0.16)
    # Eerie glowing portal sheet inside the Shadow Gate
    s.box("portal_glow", (0, 0, 1.16), (0.86, 0.08, 1.48))


BUILDERS = {
    ("romans", "small"): build_romans_small,
    ("romans", "medium"): build_romans_medium,
    ("romans", "grand"): build_romans_grand,
    ("vikings", "small"): build_vikings_small,
    ("vikings", "medium"): build_vikings_medium,
    ("vikings", "grand"): build_vikings_grand,
    ("mayans", "small"): build_mayans_small,
    ("mayans", "medium"): build_mayans_medium,
    ("mayans", "grand"): build_mayans_grand,
    ("trojans", "small"): build_trojans_small,
    ("trojans", "medium"): build_trojans_medium,
    ("trojans", "grand"): build_trojans_grand,
    ("dark", "small"): build_dark_small,
    ("dark", "medium"): build_dark_medium,
    ("dark", "grand"): build_dark_grand,
}


def main():
    print("=== S4WN Art Pipeline: Building 15 Sculpted Faction Monuments (Zierobjekte) ===")
    for (nation, tier), fn in BUILDERS.items():
        clear_scene()
        pal = make_palette()
        s = Sculptor(pal)
        fn(s)
        out = os.path.join(MON_DIR, f"{nation}_{tier}.glb")
        s.export(out)
        print(f"  Built {nation}_{tier}.glb")
    print("=== All 15 Sculpted Faction Monuments Complete ===")


if __name__ == "__main__":
    main()
