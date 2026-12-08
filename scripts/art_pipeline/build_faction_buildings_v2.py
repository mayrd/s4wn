#!/usr/bin/env python3
"""
S4WN Art Pipeline (Milestone 5) — All Remaining Factions Architecture Overhaul (Blender 4.0)

Rebuilds all 69 remaining faction buildings under assets/models/{vikings,mayans,trojans,dark}/buildings/
with unmistakable cultural silhouettes, faction-specific PBR ORM material suites, storytelling
props, preserved socket_* nodes, and gltf-transform WebP optimization:
  - Vikings (17): Steep slate gables, crossed dragon-prow ridge beams, Nordic timber longhouses,
                  fjord granite plinths, cobalt banners + unique apiary & mead_maker
  - Mayans  (17): Stepped limestone pyramid terraces, jade-gold lintels, tropical palm thatch,
                  emerald banners + unique agave_farm & distillery
  - Trojans (17): Sun-bleached Aegean marble ashlar, bronze-capped columns, golden-ochre terracotta
                  roofs, amber/Aegean-blue banners + unique oil_press & powder_mill
  - Dark    (18): Fractured obsidian basalt keeps, jagged spires, glowing violet blight crystals +
                  unique dark_garden, mushroom_farm & dark_temple

Usage:
  blender --background --python scripts/art_pipeline/build_faction_buildings_v2.py
"""

import math
import os
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
FMAT_DIR = os.path.join(ROOT, "scripts", "art_pipeline", "faction_materials")
RMAT_DIR = os.path.join(ROOT, "scripts", "art_pipeline", "roman_materials")
MODELS_DIR = os.path.join(ROOT, "assets", "models")
OPTIMIZER = os.path.join(ROOT, "scripts", "art_pipeline", "optimize_glb.mjs")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def add_socket(name: str, loc, rot=(0, 0, 0)):
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = "PLAIN_AXES"
    empty.empty_display_size = 0.2
    empty.location = Vector(loc)
    empty.rotation_euler = Euler(rot, "XYZ")
    bpy.context.collection.objects.link(empty)
    return empty


def get_gltf_ao_group():
    name = "glTF Material Output"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]
    group = bpy.data.node_groups.new(name=name, type="ShaderNodeTree")
    group.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return group


def make_pbr_tex(key: str, search_dirs: list[str], normal_strength: float = 1.0):
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    mat = bpy.data.materials.new(name=key)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    base_dir = None
    for d in search_dirs:
        if os.path.exists(os.path.join(d, f"{key}_albedo.png")):
            base_dir = d
            break

    if base_dir:
        alb = os.path.join(base_dir, f"{key}_albedo.png")
        nrm = os.path.join(base_dir, f"{key}_normal.png")
        orm = os.path.join(base_dir, f"{key}_orm.png")
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(alb, check_existing=True)
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if os.path.exists(nrm):
            tn = nt.nodes.new("ShaderNodeTexImage")
            tn.image = bpy.data.images.load(nrm, check_existing=True)
            tn.image.colorspace_settings.name = "Non-Color"
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nm.inputs["Strength"].default_value = normal_strength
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
            ao_node = nt.nodes.new("ShaderNodeGroup")
            ao_node.node_tree = get_gltf_ao_group()
            nt.links.new(sep.outputs["Red"], ao_node.inputs["Occlusion"])
    return mat


def make_solid(name: str, color, roughness: float = 0.65, metallic: float = 0.0, emission=None):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 2.0
    return mat


FACTION_PROFILES = {
    "vikings": {
        "stone": "viking_fjord_stone",
        "wall": "viking_timber",
        "roof": "viking_slate_roof",
        "thatch": "roman_thatch",
        "wood": "roman_wood_planks",
        "trim": "roman_iron",
        "banner_col": (0.09, 0.28, 0.68),
        "accent_col": (0.76, 0.56, 0.18),
        "accent_metal": 0.80,
        "roof_pitch": 1.32,   # Steep Nordic gables
        "style": "nordic",
    },
    "mayans": {
        "stone": "mayan_limestone",
        "wall": "mayan_limestone",
        "roof": "mayan_palm_thatch",
        "thatch": "mayan_palm_thatch",
        "wood": "roman_wood_planks",
        "trim": "mayan_jade_relief",
        "banner_col": (0.08, 0.50, 0.30),
        "accent_col": (0.86, 0.64, 0.16),
        "accent_metal": 0.84,
        "roof_pitch": 0.78,   # Stepped pyramid & tropical thatch
        "style": "mayan",
    },
    "trojans": {
        "stone": "trojan_marble",
        "wall": "trojan_marble",
        "roof": "trojan_ochre_roof",
        "thatch": "roman_thatch",
        "wood": "roman_wood_planks",
        "trim": "trojan_bronze",
        "banner_col": (0.78, 0.46, 0.10),
        "accent_col": (0.10, 0.26, 0.62),
        "accent_metal": 0.30,
        "roof_pitch": 0.92,   # Classical Aegean pediment
        "style": "aegean",
    },
    "dark": {
        "stone": "dark_basalt",
        "wall": "dark_basalt",
        "roof": "dark_slate_roof",
        "thatch": "dark_slate_roof",
        "wood": "dark_slate_roof",
        "trim": "roman_iron",
        "banner_col": (0.42, 0.12, 0.72),
        "accent_col": (0.64, 0.22, 0.96),
        "accent_metal": 0.20,
        "roof_pitch": 1.45,   # Jagged obsidian spires
        "style": "dark",
    },
}


def faction_mats(nation: str):
    p = FACTION_PROFILES[nation]
    dirs = [FMAT_DIR, RMAT_DIR]
    is_dark = nation == "dark"
    return {
        "stone": make_pbr_tex(p["stone"], dirs, 1.05),
        "wall": make_pbr_tex(p["wall"], dirs, 1.0),
        "roof": make_pbr_tex(p["roof"], dirs, 1.15),
        "thatch": make_pbr_tex(p["thatch"], dirs, 1.05),
        "wood": make_pbr_tex(p["wood"], dirs, 0.90),
        "trim": make_pbr_tex(p["trim"], dirs, 0.95),
        "iron": make_pbr_tex("roman_iron", dirs, 0.85),
        "banner": make_solid(f"{nation}_Banner", p["banner_col"], 0.70),
        "accent": make_solid(f"{nation}_Accent", p["accent_col"], 0.30, metallic=p["accent_metal"],
                             emission=p["accent_col"] if is_dark else None),
        "dark_wood": make_solid(f"{nation}_DarkWood", (0.16, 0.12, 0.10) if not is_dark else (0.12, 0.10, 0.16), 0.85),
        "glass": make_solid(f"{nation}_Glass", (0.30, 0.38, 0.45) if not is_dark else (0.58, 0.18, 0.88),
                            0.20, emission=(0.55, 0.16, 0.86) if is_dark else None),
        "ember": make_solid(f"{nation}_Ember", (0.95, 0.38, 0.06) if not is_dark else (0.68, 0.20, 0.98),
                            0.35, emission=(1.0, 0.38, 0.06) if not is_dark else (0.72, 0.20, 1.0)),
        "grain": make_solid(f"{nation}_Grain", (0.76, 0.67, 0.45), 0.88),
        "clay": make_solid(f"{nation}_Clay", (0.68, 0.34, 0.21), 0.72),
        "foliage": make_solid(f"{nation}_Foliage", (0.20, 0.46, 0.16) if not is_dark else (0.48, 0.18, 0.66),
                              0.70, emission=(0.32, 0.10, 0.48) if is_dark else None),
        "coal": make_solid(f"{nation}_Coal", (0.10, 0.10, 0.12), 0.85),
    }


def apply_box_uv(bm, scale: float = 0.60):
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        for l in f.loops:
            c = l.vert.co
            if abs(n.z) > 0.65:
                l[uv].uv = (c.x * scale, c.y * scale)
            elif abs(n.x) > abs(n.y):
                l[uv].uv = (c.y * scale, c.z * scale)
            else:
                l[uv].uv = (c.x * scale, c.z * scale)


class FactionKit:
    def __init__(self, nation: str):
        self.nation = nation
        self.profile = FACTION_PROFILES[nation]
        self.mat_map = faction_mats(nation)
        self.bms: dict[str, bmesh.types.BMesh] = {}
        self.smooth_keys = {"clay", "foliage", "coal"}

    def bm(self, key: str):
        if key not in self.bms:
            self.bms[key] = bmesh.new()
        return self.bms[key]

    def box(self, key: str, center, size, rot=(0, 0, 0)):
        m = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
        bmesh.ops.create_cube(self.bm(key), size=1.0, matrix=m)

    def cyl(self, key: str, center, r1: float, r2: float, h: float, segs: int = 10, rot=(0, 0, 0)):
        m = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        bmesh.ops.create_cone(self.bm(key), cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=h, matrix=m)

    def sphere(self, key: str, center, r: float, scale=(1, 1, 1), subdiv: int = 2):
        m = Matrix.Translation(center) @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
        bmesh.ops.create_icosphere(self.bm(key), subdivisions=subdiv, radius=r, matrix=m)

    def plinth(self, w: float, d: float, h_above: float = 0.24):
        skirt_h = 0.46 + h_above
        self.box("stone", (0, 0, h_above - skirt_h * 0.5), (w + 0.18, d + 0.18, skirt_h))
        self.box("stone", (0, 0, h_above + 0.03), (w + 0.24, d + 0.24, 0.06))

    def roof_styled(self, roof_key: str, cx: float, cy: float, base_z: float, w: float, d: float,
                    ridge_h: float, overhang: float = 0.24):
        """Builds culturally authentic roofs per faction (Nordic dragon-prow, Mayan terraced/thatch, Aegean gable, Dark spire)."""
        style = self.profile["style"]
        rh = ridge_h * self.profile["roof_pitch"]

        if style == "mayan" and roof_key == "stone":
            # Stepped Mesoamerican flat stone temple terrace with jade/gold trim cornice
            self.box("stone", (cx, cy, base_z + 0.14), (w + 0.16, d + 0.16, 0.28))
            self.box("trim", (cx, cy, base_z + 0.30), (w + 0.22, d + 0.22, 0.10))
            self.box("stone", (cx, cy, base_z + 0.48), (w * 0.72, d * 0.72, 0.28))
            return

        bm = self.bm(roof_key)
        hw = w * 0.5 + overhang
        hd = d * 0.5 + overhang
        t = 0.10
        for sy in (-1, 1):
            p0 = Vector((cx - hw, cy, base_z + rh))
            p1 = Vector((cx + hw, cy, base_z + rh))
            p2 = Vector((cx + hw, cy + sy * hd, base_z - 0.06))
            p3 = Vector((cx - hw, cy + sy * hd, base_z - 0.06))
            off = Vector((0, 0, t))
            verts = [bm.verts.new(p) for p in (p0, p1, p2, p3, p0 + off, p1 + off, p2 + off, p3 + off)]
            if sy > 0:
                bm.faces.new((verts[4], verts[5], verts[6], verts[7]))
                bm.faces.new((verts[0], verts[3], verts[2], verts[1]))
            else:
                bm.faces.new((verts[7], verts[6], verts[5], verts[4]))
                bm.faces.new((verts[1], verts[2], verts[3], verts[0]))
            for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
                bm.faces.new((verts[a], verts[b], verts[b + 4], verts[a + 4]))

        # Gable end triangles
        bm_w = self.bm("wall")
        for sx in (-1, 1):
            gx = cx + sx * (w * 0.5 - 0.02)
            v0 = bm_w.verts.new((gx, cy - d * 0.5, base_z))
            v1 = bm_w.verts.new((gx, cy + d * 0.5, base_z))
            v2 = bm_w.verts.new((gx, cy, base_z + rh + 0.02))
            bm_w.faces.new((v0, v1, v2) if sx > 0 else (v1, v0, v2))

        self.box(roof_key, (cx, cy, base_z + rh + t + 0.03), (w + overhang * 2.04, 0.16, 0.12))

        if style == "nordic":
            # Iconic Viking crossed dragon-prow bargeboard horns on both gable peaks!
            for sx in (-1, 1):
                gx = cx + sx * (hw + 0.04)
                self.box("dark_wood", (gx, cy - 0.12, base_z + rh + 0.24), (0.09, 0.10, 0.52), rot=(0.48, 0, 0))
                self.box("dark_wood", (gx, cy + 0.12, base_z + rh + 0.24), (0.09, 0.10, 0.52), rot=(-0.48, 0, 0))
                self.sphere("accent", (gx, cy, base_z + rh + 0.18), 0.07)
        elif style == "aegean":
            # Bronze acroterion ornaments on Trojan pediment peaks
            for sx in (-1, 1):
                self.sphere("trim", (cx + sx * hw, cy, base_z + rh + 0.18), 0.08)
        elif style == "dark":
            # Jagged obsidian spine fins along ridge
            for rx in (-w * 0.35, 0.0, w * 0.35):
                self.cyl("accent", (cx + rx, cy, base_z + rh + 0.28), 0.10, 0.01, 0.42, segs=5)

    def column(self, x: float, y: float, z0: float, h: float, r: float = 0.09):
        col_mat = "stone" if self.profile["style"] in ("aegean", "mayan") else "dark_wood"
        self.box(col_mat, (x, y, z0 + 0.05), (r * 2.6, r * 2.6, 0.10))
        self.cyl(col_mat, (x, y, z0 + h * 0.5), r, r * 0.88, h - 0.14, segs=9)
        cap_mat = "trim" if self.profile["style"] in ("aegean", "mayan") else col_mat
        self.box(cap_mat, (x, y, z0 + h - 0.05), (r * 2.6, r * 2.6, 0.10))

    def doorway(self, x: float, y: float, z0: float, w: float = 0.50, h: float = 0.84):
        frame = "trim" if self.profile["style"] == "mayan" else "stone"
        self.box(frame, (x - w * 0.5 - 0.06, y + 0.03, z0 + h * 0.5), (0.12, 0.14, h))
        self.box(frame, (x + w * 0.5 + 0.06, y + 0.03, z0 + h * 0.5), (0.12, 0.14, h))
        self.box(frame, (x, y + 0.04, z0 + h + 0.07), (w + 0.28, 0.18, 0.14))
        self.box("dark_wood", (x, y - 0.02, z0 + h * 0.5), (w, 0.08, h))
        add_socket("socket_door", (x, y + 0.06, z0 + h * 0.5))

    def window(self, x: float, y: float, z: float, facing: str = "front", idx: int = 0):
        w, h = 0.34, 0.38
        if facing in ("front", "back"):
            s = 1.0 if facing == "front" else -1.0
            self.box("dark_wood", (x, y + s * 0.04, z - h * 0.5 - 0.03), (w + 0.12, 0.12, 0.06))
            self.box("glass", (x, y + s * 0.02, z), (w, 0.04, h))
            add_socket(f"socket_window_{facing}_{idx}", (x, y + s * 0.05, z))
        else:
            s = 1.0 if facing == "right" else -1.0
            self.box("dark_wood", (x + s * 0.04, y, z - h * 0.5 - 0.03), (0.12, w + 0.12, 0.06))
            self.box("glass", (x + s * 0.02, y, z), (0.04, w, h))
            add_socket(f"socket_window_{facing}_{idx}", (x + s * 0.05, y, z))

    def chimney(self, x: float, y: float, z0: float, h: float):
        self.box("stone", (x, y, z0 + h * 0.5), (0.34, 0.34, h))
        self.box("roof", (x, y, z0 + h + 0.05), (0.44, 0.44, 0.10))
        add_socket("socket_chimney", (x, y, z0 + h + 0.14))

    def log_stack(self, cx: float, cy: float, z0: float):
        for row, cnt in ((0, 3), (1, 2)):
            for i in range(cnt):
                lx = (i - (cnt - 1) * 0.5) * 0.17
                self.cyl("dark_wood", (cx + lx, cy, z0 + 0.08 + row * 0.14), 0.075, 0.072, 0.70, segs=7, rot=(math.pi * 0.5, 0, 0))

    def barrel(self, x: float, y: float, z0: float):
        self.cyl("wood", (x, y, z0 + 0.20), 0.15, 0.15, 0.40, segs=9)
        self.cyl("iron", (x, y, z0 + 0.11), 0.156, 0.156, 0.03, segs=9)
        self.cyl("iron", (x, y, z0 + 0.29), 0.156, 0.156, 0.03, segs=9)

    def export(self, filename: str):
        out_dir = os.path.join(MODELS_DIR, self.nation, "buildings")
        os.makedirs(out_dir, exist_ok=True)
        # Rotate 180 deg around Z so authored front (+Y) becomes Blender -Y -> Babylon +Z (facing RTS camera)
        rot180 = Matrix.Rotation(math.pi, 4, "Z")
        for key, bm in self.bms.items():
            bmesh.ops.transform(bm, matrix=rot180, verts=bm.verts)
            apply_box_uv(bm, 0.62 if key in ("roof", "thatch") else 0.55)
            mesh = bpy.data.meshes.new(f"{self.nation}_{key}")
            bm.to_mesh(mesh)
            bm.free()
            is_smooth = key in self.smooth_keys
            for p in mesh.polygons:
                p.use_smooth = is_smooth
            obj = bpy.data.objects.new(f"{self.nation}_{key}", mesh)
            obj.data.materials.append(self.mat_map[key])
            bpy.context.collection.objects.link(obj)

        for obj in bpy.data.objects:
            if obj.type == "EMPTY":
                obj.location.x = -obj.location.x
                obj.location.y = -obj.location.y

        out_path = os.path.join(out_dir, filename)
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
            export_yup=True,
        )
        subprocess.run(["node", OPTIMIZER, out_path, out_path, "--max-tex=512"], check=True)


# ── Shared + Culturally Distinct Hero Castles & Workshops ─────────────


def build_castle(nation: str):
    clear_scene()
    k = FactionKit(nation)
    k.plinth(3.6, 3.6, 0.30)
    st = k.profile["style"]

    if st == "mayan":
        # Grand 3-Tiered Stepped Mayan Pyramid Citadel + Jade/Gold Summit Sanctuary!
        k.box("stone", (0, 0, 0.78), (3.35, 3.35, 0.96))
        k.box("trim", (0, 0, 1.28), (3.42, 3.42, 0.10))
        k.box("stone", (0, 0, 1.72), (2.48, 2.48, 0.82))
        k.box("trim", (0, 0, 2.16), (2.54, 2.54, 0.10))
        k.box("stone", (0, 0, 2.66), (1.58, 1.58, 0.92))
        k.box("trim", (0, 0, 3.16), (1.68, 1.68, 0.14))
        # Grand front ceremonial staircase
        for step in range(5):
            k.box("stone", (0, 1.65 - step * 0.24, 0.42 + step * 0.36), (0.96, 0.34, 0.36))
        # Twin golden/jade braziers & banners
        for sx in (-0.82, 0.82):
            k.box("banner", (sx, 1.72, 1.10), (0.30, 0.05, 0.64))
            k.sphere("ember", (sx * 0.7, 0.72, 3.30), 0.13)
        k.doorway(0, 0.80, 2.22, w=0.56, h=0.78)
        k.window(0.79, 0.0, 2.68, "right", 0)
        k.window(-0.79, 0.0, 2.68, "left", 0)
        add_socket("socket_banner", (0, 0, 3.60))
    elif st == "nordic":
        # Towering Viking Jarl's Mead Hall Keep + Timber Palisade Towers
        k.box("stone", (0, 0, 0.78), (3.25, 3.10, 0.96))
        k.box("wall", (0, -0.10, 1.82), (2.55, 2.20, 1.25))
        k.roof_styled("roof", 0, -0.10, 2.44, 2.60, 2.25, 0.92, overhang=0.28)
        for sx in (-1, 1):
            for sy in (-1, 1):
                tx, ty = sx * 1.52, sy * 1.42
                k.box("wall", (tx, ty, 1.45), (0.78, 0.78, 2.30))
                k.cyl("roof", (tx, ty, 2.98), 0.68, 0.04, 0.82, segs=4, rot=(0, 0, math.pi * 0.25))
        k.doorway(0, 1.56, 0.30, w=0.70, h=0.98)
        k.box("banner", (-0.85, 1.58, 1.15), (0.34, 0.04, 0.72))
        k.box("banner", (0.85, 1.58, 1.15), (0.34, 0.04, 0.72))
        k.window(-0.62, 1.02, 1.85, "front", 0)
        k.window(0.62, 1.02, 1.85, "front", 1)
        k.chimney(0.72, -0.78, 2.44, 1.15)
        add_socket("socket_banner", (0, -0.10, 3.90))
    elif st == "aegean":
        # Sun-Bleached Trojan Marble Acropolis Palace with Bronze Dome & Colonnade
        k.box("stone", (0, 0, 1.02), (3.18, 3.18, 1.44))
        k.box("wall", (0, -0.18, 2.22), (2.25, 2.05, 1.02))
        k.roof_styled("roof", 0, -0.18, 2.72, 2.32, 2.10, 0.68, overhang=0.24)
        k.sphere("trim", (0, -0.18, 3.48), 0.56, scale=(1.0, 1.0, 0.72))
        for cx in (-1.20, -0.58, 0.58, 1.20):
            k.column(cx, 1.72, 0.30, 1.46, 0.09)
        for sx in (-1, 1):
            for sy in (-1, 1):
                tx, ty = sx * 1.48, sy * 1.48
                k.cyl("stone", (tx, ty, 1.56), 0.46, 0.42, 2.52, segs=12)
                k.cyl("roof", (tx, ty, 3.12), 0.54, 0.05, 0.60, segs=12)
        k.doorway(0, 1.60, 0.30, w=0.72, h=1.02)
        k.box("banner", (-0.90, 1.62, 1.32), (0.32, 0.04, 0.66))
        k.box("banner", (0.90, 1.62, 1.32), (0.32, 0.04, 0.66))
        k.window(-0.62, 0.85, 2.22, "front", 0)
        k.window(0.62, 0.85, 2.22, "front", 1)
        add_socket("socket_banner", (0, -0.18, 4.02))
    else:
        # Dark Tribe Obsidian Citadel with 4 Jagged Spires & Levitating Violet Crystal
        k.box("stone", (0, 0, 1.08), (3.05, 3.05, 1.56))
        k.box("stone", (0, 0, 2.24), (2.00, 2.00, 0.96))
        for sx in (-1, 1):
            for sy in (-1, 1):
                tx, ty = sx * 1.46, sy * 1.46
                k.cyl("stone", (tx, ty, 1.78), 0.48, 0.24, 2.96, segs=6)
                k.cyl("roof", (tx, ty, 3.68), 0.30, 0.02, 0.92, segs=6)
                k.sphere("accent", (tx, ty, 3.30), 0.12)
        k.cyl("accent", (0, 0, 3.55), 0.28, 0.02, 0.90, segs=5)
        k.doorway(0, 1.54, 0.30, w=0.68, h=1.02)
        k.window(-0.55, 1.01, 2.24, "front", 0)
        k.window(0.55, 1.01, 2.24, "front", 1)
        add_socket("socket_banner", (0, 0, 4.18))
    k.export("castle.glb")


def build_common(nation: str, kind: str, v2: bool = False):
    clear_scene()
    k = FactionKit(nation)
    st = k.profile["style"]
    fname = f"{kind}_v2.glb" if v2 else f"{kind}.glb"

    if kind == "residence":
        w, d = (2.15, 1.85) if not v2 else (2.35, 1.95)
        k.plinth(w, d, 0.22)
        k.box("stone", (0, 0, 0.62), (w - 0.10, d - 0.10, 0.80))
        k.box("wall", (0, 0, 1.40), (w, d, 0.82))
        k.roof_styled("stone" if (st == "mayan" and not v2) else "roof", 0, 0, 1.80, w, d, 0.64)
        k.doorway(-0.25, (d - 0.10) * 0.5, 0.22, w=0.46, h=0.76)
        k.window(0.42, d * 0.5, 1.42, "front", 0)
        k.window(-0.42, d * 0.5, 1.42, "front", 1)
        k.chimney(0.62, -0.45, 1.80, 0.88)
        if v2:
            k.box("wall", (w * 0.5 + 0.30, -0.15, 0.80), (0.68, 1.05, 1.16))
            k.roof_styled("roof", w * 0.5 + 0.30, -0.15, 1.38, 0.68, 1.05, 0.36, overhang=0.16)
    elif kind == "woodcutter":
        k.plinth(2.05, 1.75, 0.20)
        k.box("wall", (-0.18, -0.08, 0.76), (1.48, 1.34, 1.12))
        k.roof_styled("roof" if not v2 else "thatch", -0.18, -0.08, 1.32, 1.50, 1.36, 0.56)
        k.doorway(-0.18, 0.60, 0.20, w=0.46, h=0.76)
        k.window(-0.92, -0.08, 0.86, "left", 0)
        k.chimney(-0.66, -0.44, 1.32, 0.76)
        k.log_stack(0.84, 0.10, 0.20)
        k.cyl("dark_wood", (0.68, 0.74, 0.36), 0.18, 0.16, 0.32, segs=8)
        if v2:
            k.column(1.06, -0.35, 0.20, 0.88, 0.05)
            k.column(1.06, 0.52, 0.20, 0.88, 0.05)
            k.box("wood", (0.84, 0.08, 1.10), (0.74, 1.04, 0.08), rot=(0, 0.26, 0))
    elif kind == "sawmill":
        k.plinth(2.55, 2.05, 0.22)
        k.box("wall", (-0.62, -0.05, 0.82), (1.15, 1.60, 1.20))
        for sx in (0.05, 1.12):
            for sy in (-0.72, 0.68):
                k.box("dark_wood", (sx, sy, 0.86), (0.14, 0.14, 1.28))
        k.roof_styled("roof", 0.0, -0.02, 1.42, 2.42, 1.70, 0.64)
        k.doorway(-0.62, 0.75, 0.22, w=0.46, h=0.78)
        k.box("wood", (0.58, 0.02, 0.54), (0.92, 0.42, 0.12))
        k.cyl("dark_wood", (0.58, 0.02, 0.68), 0.10, 0.10, 0.96, segs=8, rot=(0, math.pi * 0.5, 0))
        add_socket("socket_saw", (0.58, 0.02, 0.88))
        for p_i in range(4):
            k.box("wood", (0.72, 0.92, 0.26 + p_i * 0.08), (0.86, 0.34, 0.06))
    elif kind == "forester":
        k.plinth(2.05, 1.85, 0.20)
        k.box("wall", (-0.15, -0.10, 0.76), (1.45, 1.32, 1.12))
        k.roof_styled("thatch", -0.15, -0.10, 1.32, 1.48, 1.36, 0.58)
        k.doorway(-0.15, 0.56, 0.20, w=0.44, h=0.74)
        k.box("wood", (0.80, 0.12, 0.30), (0.64, 1.10, 0.20))
        for sy in (-0.22, 0.12, 0.46):
            k.cyl("dark_wood", (0.80, sy, 0.48), 0.025, 0.015, 0.22, segs=5)
            k.sphere("foliage", (0.80, sy, 0.62), 0.13)
        k.barrel(0.76, 0.82, 0.20)
    elif kind == "farm":
        k.plinth(2.75, 2.25, 0.22)
        k.box("stone", (-0.25, -0.12, 0.62), (2.05, 1.65, 0.80))
        k.box("wall", (-0.25, -0.12, 1.34), (2.08, 1.68, 0.68))
        k.roof_styled("thatch" if not v2 else "roof", -0.25, -0.12, 1.68, 2.12, 1.72, 0.72)
        k.doorway(-0.25, 0.72, 0.22, w=0.68, h=0.88)
        k.window(-0.25, 0.72, 1.38, "front", 0)
        k.box("thatch", (1.06, -0.25, 0.44), (0.52, 0.68, 0.44))
        k.sphere("grain", (0.52, 0.92, 0.36), 0.18, scale=(1.0, 0.9, 1.25))
        if v2:
            k.cyl("stone", (1.08, -0.42, 1.10), 0.46, 0.42, 1.76, segs=12)
            k.cyl("roof", (1.08, -0.42, 2.18), 0.56, 0.04, 0.44, segs=12)
    elif kind == "mine":
        k.plinth(2.15, 2.05, 0.18)
        k.box("stone", (0, -0.35, 0.86), (1.92, 1.15, 1.36))
        k.box("dark_wood", (-0.54, 0.24, 0.76), (0.18, 0.20, 1.16))
        k.box("dark_wood", (0.54, 0.24, 0.76), (0.18, 0.20, 1.16))
        k.box("dark_wood", (0, 0.24, 1.38), (1.42, 0.24, 0.20))
        k.box("coal", (0, 0.16, 0.68), (0.88, 0.16, 0.98))
        k.box("dark_wood", (-0.42, 0.24, 1.74), (0.12, 0.12, 0.62))
        k.box("dark_wood", (0.42, 0.24, 1.74), (0.12, 0.12, 0.62))
        add_socket("socket_rotor", (0, 0.32, 1.92))
        k.box("wood", (0.0, 0.72, 0.44), (0.52, 0.58, 0.34))
        k.sphere("coal", (0.0, 0.72, 0.62), 0.20, scale=(1.1, 1.1, 0.55))
        add_socket("socket_door", (0, 0.34, 0.65))
    elif kind == "smelter":
        k.plinth(2.35, 2.05, 0.22)
        k.box("stone", (-0.28, -0.05, 0.86), (1.58, 1.56, 1.28))
        k.roof_styled("roof", -0.28, -0.05, 1.50, 1.62, 1.60, 0.56)
        k.doorway(-0.28, 0.74, 0.22, w=0.48, h=0.78)
        k.box("stone", (0.80, -0.08, 0.92), (0.78, 0.88, 1.40))
        k.box("ember", (0.80, 0.38, 0.56), (0.40, 0.08, 0.36))
        add_socket("socket_hearth", (0.80, 0.42, 0.56))
        k.chimney(0.80, -0.08, 1.62, 1.15)
        k.sphere("coal", (0.80, 0.80, 0.32), 0.28, scale=(1.2, 1.0, 0.65))
    elif kind == "weaponsmith":
        k.plinth(2.45, 2.05, 0.22)
        k.box("stone", (-0.42, -0.10, 0.84), (1.42, 1.50, 1.24))
        k.roof_styled("roof", -0.05, -0.10, 1.46, 2.28, 1.56, 0.60)
        k.column(1.02, -0.78, 0.22, 1.22, 0.07)
        k.column(1.02, 0.58, 0.22, 1.22, 0.07)
        k.doorway(-0.42, 0.66, 0.22, w=0.46, h=0.78)
        k.box("ember", (0.32, -0.18, 0.66), (0.10, 0.44, 0.36))
        add_socket("socket_hearth", (0.36, -0.18, 0.66))
        k.chimney(-0.10, -0.45, 1.46, 1.08)
        k.cyl("dark_wood", (0.72, 0.05, 0.38), 0.18, 0.16, 0.32, segs=8)
        k.box("iron", (0.72, 0.05, 0.60), (0.36, 0.18, 0.14))
        k.barrel(0.92, 0.48, 0.22)
        k.box("banner", (0.58, 0.78, 0.56), (0.34, 0.08, 0.52))
    elif kind == "barracks":
        k.plinth(3.15, 2.45, 0.26)
        k.box("stone", (0, -0.10, 0.82), (2.82, 1.92, 1.12))
        k.box("wall", (0, -0.10, 1.66), (2.74, 1.84, 0.62))
        k.roof_styled("stone" if st == "mayan" else "roof", 0, -0.10, 1.96, 2.82, 1.90, 0.68)
        for cx in (-1.12, -0.42, 0.42, 1.12):
            k.column(cx, 1.06, 0.26, 1.12, 0.08)
        k.doorway(0, 0.86, 0.26, w=0.66, h=0.92)
        k.box("banner", (-0.82, 1.08, 0.88), (0.28, 0.04, 0.58))
        k.box("banner", (0.82, 1.08, 0.88), (0.28, 0.04, 0.58))
        add_socket("socket_banner", (0, -0.10, 2.95))
    elif kind == "guard_tower":
        k.plinth(1.75, 1.75, 0.26)
        if st == "mayan":
            # Stepped Mayan watch pyramid tower
            k.box("stone", (0, 0, 1.02), (1.56, 1.56, 1.52))
            k.box("trim", (0, 0, 1.82), (1.64, 1.64, 0.12))
            k.box("stone", (0, 0, 2.44), (1.16, 1.16, 1.12))
            k.box("trim", (0, 0, 3.06), (1.26, 1.26, 0.14))
        else:
            k.box("stone" if st != "nordic" else "wall", (0, 0, 1.38), (1.36, 1.36, 2.24))
            k.box("dark_wood", (0, 0, 2.54), (1.56, 1.56, 0.16))
            k.box("stone" if st != "nordic" else "wall", (0, 0, 2.88), (1.54, 1.54, 0.56))
            k.cyl("roof", (0, 0, 3.70), 1.12, 0.05, 0.86 if st in ("nordic", "dark") else 0.70, segs=4, rot=(0, 0, math.pi * 0.25))
            k.sphere("accent", (0, 0, 4.18), 0.09)
        k.doorway(0, 0.68, 0.26, w=0.46, h=0.78)
        k.box("banner", (0, 0.72, 1.92), (0.34, 0.04, 0.68))
        add_socket("socket_banner", (0, 0, 4.25))
    elif kind == "storage_yard":
        k.plinth(2.75, 2.35, 0.22)
        for sx in (-1.15, 0.0, 1.15):
            for sy in (-0.88, 0.88):
                k.column(sx, sy, 0.22, 1.24, 0.08)
        k.roof_styled("roof", 0, 0, 1.46, 2.56, 2.00, 0.62)
        k.box("wood", (-0.68, -0.32, 0.43), (0.42, 0.42, 0.42))
        k.box("wood", (-0.66, 0.22, 0.41), (0.38, 0.38, 0.38))
        k.barrel(0.05, -0.35, 0.22)
        k.barrel(0.38, -0.30, 0.22)
        k.log_stack(0.62, -0.32, 0.22)
        k.box("stone", (0.05, 0.38, 0.36), (0.48, 0.36, 0.28))
        add_socket("socket_door", (0, 0.92, 0.60))

    k.export(fname)


# ── Faction-Unique Iconic Buildings ───────────────────────────────────


def build_unique(nation: str, kind: str):
    clear_scene()
    k = FactionKit(nation)
    k.plinth(2.35, 2.00, 0.22)

    if kind == "apiary":
        # Viking Apiary: rustic timber hut + 4 golden wicker skep beehives + honey barrels
        k.box("wall", (-0.38, -0.10, 0.76), (1.35, 1.40, 1.08))
        k.roof_styled("thatch", -0.38, -0.10, 1.30, 1.38, 1.44, 0.56)
        k.doorway(-0.38, 0.62, 0.22, w=0.44, h=0.74)
        for sx, sy in ((0.64, -0.40), (0.98, -0.40), (0.64, 0.18), (0.98, 0.18)):
            k.cyl("thatch", (sx, sy, 0.44), 0.18, 0.11, 0.42, segs=10)
            k.sphere("accent", (sx, sy, 0.66), 0.10)
        k.barrel(0.78, 0.74, 0.22)
    elif kind == "mead_maker":
        # Viking Mead Maker: timber brewhouse + bronze brew kettle hearth + stacked mead casks
        k.box("wall", (-0.25, -0.06, 0.84), (1.62, 1.52, 1.24))
        k.roof_styled("roof", -0.25, -0.06, 1.46, 1.66, 1.56, 0.64)
        k.doorway(-0.25, 0.70, 0.22, w=0.48, h=0.78)
        k.box("stone", (0.84, -0.08, 0.58), (0.72, 0.82, 0.72))
        k.box("ember", (0.84, 0.34, 0.52), (0.36, 0.08, 0.28))
        k.cyl("accent", (0.84, -0.08, 1.08), 0.34, 0.28, 0.36, segs=12)
        add_socket("socket_hearth", (0.84, 0.38, 0.52))
        k.chimney(0.84, -0.36, 1.26, 0.96)
        k.barrel(0.82, 0.76, 0.22)
        k.barrel(-0.88, 0.80, 0.22)
    elif kind == "agave_farm":
        # Mayan Agave Farm: limestone planter house + spiky emerald agave rosettes
        k.box("wall", (-0.34, -0.10, 0.80), (1.42, 1.38, 1.16))
        k.roof_styled("thatch", -0.34, -0.10, 1.38, 1.46, 1.42, 0.54)
        k.doorway(-0.34, 0.60, 0.22, w=0.46, h=0.76)
        for ax, ay in ((0.72, -0.38), (0.72, 0.34)):
            k.box("stone", (ax, ay, 0.32), (0.58, 0.58, 0.20))
            for i in range(6):
                ang = i * math.tau / 6.0
                k.cyl("foliage", (ax + math.cos(ang) * 0.14, ay + math.sin(ang) * 0.14, 0.56), 0.06, 0.01, 0.36, segs=4,
                      rot=(math.sin(ang) * 0.6, -math.cos(ang) * 0.6, 0))
    elif kind == "distillery":
        # Mayan Tequila Distillery: stepped stone hall + copper alembic still & hearth
        k.box("stone", (-0.28, -0.06, 0.86), (1.56, 1.50, 1.28))
        k.roof_styled("stone", -0.28, -0.06, 1.50, 1.56, 1.50, 0.45)
        k.doorway(-0.28, 0.70, 0.22, w=0.48, h=0.78)
        k.box("stone", (0.82, -0.08, 0.60), (0.74, 0.82, 0.76))
        k.box("ember", (0.82, 0.34, 0.54), (0.36, 0.08, 0.30))
        k.sphere("accent", (0.82, -0.08, 1.14), 0.32)
        add_socket("socket_hearth", (0.82, 0.38, 0.54))
        k.chimney(0.82, -0.34, 1.28, 0.96)
    elif kind == "oil_press":
        # Trojan Olive Oil Press: Aegean marble shed + heavy timber screw press + clay amphorae
        k.box("wall", (-0.34, -0.06, 0.84), (1.46, 1.50, 1.24))
        k.roof_styled("roof", 0.0, -0.06, 1.46, 2.24, 1.56, 0.58)
        k.column(0.98, -0.74, 0.22, 1.24, 0.07)
        k.column(0.98, 0.62, 0.22, 1.24, 0.07)
        k.doorway(-0.34, 0.70, 0.22, w=0.46, h=0.78)
        k.cyl("stone", (0.66, -0.06, 0.46), 0.34, 0.34, 0.44, segs=12)
        k.cyl("dark_wood", (0.66, -0.06, 0.92), 0.08, 0.08, 0.64, segs=8)
        k.box("dark_wood", (0.66, -0.06, 1.06), (0.68, 0.12, 0.12))
        for ax, ay in ((0.76, 0.66), (0.98, 0.48)):
            k.cyl("clay", (ax, ay, 0.42), 0.10, 0.14, 0.36, segs=8)
    elif kind == "powder_mill":
        # Trojan Alchemical Powder Mill: reinforced marble dome vault + bronze sulfur chimney
        k.box("stone", (-0.22, -0.06, 0.88), (1.66, 1.56, 1.32))
        k.roof_styled("roof", -0.22, -0.06, 1.54, 1.70, 1.60, 0.56)
        k.doorway(-0.22, 0.72, 0.22, w=0.50, h=0.80)
        k.cyl("stone", (0.86, -0.08, 0.72), 0.42, 0.36, 1.00, segs=10)
        k.sphere("trim", (0.86, -0.08, 1.26), 0.36, scale=(1.0, 1.0, 0.75))
        k.box("ember", (0.86, 0.32, 0.56), (0.32, 0.08, 0.28))
        add_socket("socket_hearth", (0.86, 0.36, 0.56))
        k.chimney(0.86, -0.34, 1.34, 1.02)
        k.barrel(0.76, 0.76, 0.22)
    elif kind in ("mushroom_farm", "dark_garden"):
        # Dark Tribe Spore/Mushroom Farm: obsidian shelter + giant glowing violet toadstools
        k.box("stone", (-0.40, -0.10, 0.78), (1.32, 1.38, 1.12))
        k.roof_styled("roof", -0.40, -0.10, 1.34, 1.36, 1.42, 0.58)
        k.doorway(-0.40, 0.60, 0.22, w=0.46, h=0.76)
        for mx, my, mh, mr in ((0.66, -0.28, 0.62, 0.34), (0.96, 0.28, 0.48, 0.26), (0.58, 0.52, 0.38, 0.22)):
            k.cyl("dark_wood", (mx, my, 0.22 + mh * 0.5), 0.09, 0.06, mh, segs=7)
            k.sphere("foliage", (mx, my, 0.22 + mh), mr, scale=(1.0, 1.0, 0.52))
            k.sphere("accent", (mx, my, 0.22 + mh + mr * 0.42), mr * 0.24)
    elif kind == "dark_temple":
        # Dark Tribe Obsidian Temple: twin jagged obelisks + levitating violet corruption crystal
        k.box("stone", (0, 0, 0.58), (2.25, 1.95, 0.72))
        for sx in (-0.82, 0.82):
            k.cyl("stone", (sx, -0.18, 1.62), 0.34, 0.14, 2.28, segs=6)
            k.cyl("accent", (sx, -0.18, 2.94), 0.16, 0.01, 0.54, segs=5)
        k.cyl("accent", (0, 0.0, 2.25), 0.32, 0.02, 0.88, segs=5)
        k.cyl("accent", (0, 0.0, 1.55), 0.02, 0.32, 0.54, segs=5)
        add_socket("socket_door", (0, 0.96, 0.65))
        add_socket("socket_banner", (0, 0, 3.15))

    k.export(f"{kind}.glb")


COMMON_KINDS = [
    ("residence", False),
    ("residence", True),
    ("woodcutter", False),
    ("woodcutter", True),
    ("sawmill", False),
    ("forester", False),
    ("farm", False),
    ("farm", True),
    ("mine", False),
    ("smelter", False),
    ("weaponsmith", False),
    ("barracks", False),
    ("guard_tower", False),
    ("storage_yard", False),
]

UNIQUE_BY_NATION = {
    "vikings": ["apiary", "mead_maker"],
    "mayans": ["agave_farm", "distillery"],
    "trojans": ["oil_press", "powder_mill"],
    "dark": ["dark_garden", "mushroom_farm", "dark_temple"],
}


def main():
    print("=== S4WN Art Pipeline (Milestone 5): Building All 69 Remaining Faction Buildings ===")
    for nation in ("vikings", "mayans", "trojans", "dark"):
        print(f"\n--- Building {nation.upper()} ---")
        build_castle(nation)
        for kind, is_v2 in COMMON_KINDS:
            build_common(nation, kind, is_v2)
        for ukind in UNIQUE_BY_NATION[nation]:
            build_unique(nation, ukind)
    print("\n=== All 69 Faction Buildings Complete ===")


if __name__ == "__main__":
    main()
