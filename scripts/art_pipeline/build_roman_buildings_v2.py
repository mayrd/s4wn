#!/usr/bin/env python3
"""
S4WN Art Pipeline (Milestone 3) — Roman Architecture Overhaul (Blender 4.0)

Rebuilds all 17 Roman buildings under assets/models/romans/buildings/ using:
  - Unified Art-Bible Roman PBR materials (Albedo + Normal + packed glTF ORM)
  - Modular Roman architectural vocabulary: -0.46m travertine retaining plinths,
    corner quoins, overhanging terracotta imbrex & tegula roofs with exposed rafter
    tails & ridge caps, Tuscan portico columns, recessed arched doorways, shuttered
    mullioned windows, and rich workshop storytelling props
  - Preserved socket_* Empty nodes matching src/game/BuildingSockets.ts
  - Post-export gltf-transform WebP optimization (<= 512 KB budget)

Usage:
  blender --background --python scripts/art_pipeline/build_roman_buildings_v2.py
"""

import math
import os
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MAT_DIR = os.path.join(ROOT, "scripts", "art_pipeline", "roman_materials")
OUT_DIR = os.path.join(ROOT, "assets", "models", "romans", "buildings")
OPTIMIZER = os.path.join(ROOT, "scripts", "art_pipeline", "optimize_glb.mjs")
os.makedirs(OUT_DIR, exist_ok=True)


# ── Scene, Sockets & Material Helpers ─────────────────────────────────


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


def make_roman_pbr(key: str, normal_strength: float = 1.0):
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    mat = bpy.data.materials.new(name=key)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    alb = os.path.join(MAT_DIR, f"{key}_albedo.png")
    nrm = os.path.join(MAT_DIR, f"{key}_normal.png")
    orm = os.path.join(MAT_DIR, f"{key}_orm.png")

    if os.path.exists(alb):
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


def make_solid_mat(name: str, color, roughness: float = 0.65, metallic: float = 0.0, emission=None):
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
            bsdf.inputs["Emission Strength"].default_value = 1.8
    return mat


def mats():
    return {
        "stone": make_roman_pbr("roman_travertine", 1.0),
        "roof": make_roman_pbr("roman_terracotta_roof", 1.15),
        "wall": make_roman_pbr("roman_plaster_timber", 0.95),
        "wood": make_roman_pbr("roman_wood_planks", 0.90),
        "thatch": make_roman_pbr("roman_thatch", 1.05),
        "iron": make_roman_pbr("roman_iron", 0.85),
        "crimson": make_solid_mat("Roman_Crimson", (0.56, 0.09, 0.09), 0.72),
        "gold": make_solid_mat("Roman_Gold", (0.82, 0.63, 0.22), 0.30, metallic=0.82),
        "dark_wood": make_solid_mat("Roman_DarkOak", (0.24, 0.16, 0.10), 0.84),
        "glass": make_solid_mat("Roman_WindowGlass", (0.28, 0.36, 0.44), 0.18, metallic=0.1),
        "ember": make_solid_mat("Roman_Ember", (0.95, 0.36, 0.06), 0.40, emission=(1.0, 0.38, 0.06)),
        "grain": make_solid_mat("Roman_GrainSack", (0.76, 0.67, 0.46), 0.88),
        "clay": make_solid_mat("Roman_Amphora", (0.68, 0.34, 0.21), 0.72),
        "foliage": make_solid_mat("Roman_Sapling", (0.20, 0.44, 0.15), 0.72),
        "coal": make_solid_mat("Roman_Coal", (0.10, 0.10, 0.12), 0.85),
    }


# ── Modular Architectural Geometry Primitives ─────────────────────────


def apply_box_uv(bm, scale: float = 0.62):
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


class KitBuilder:
    """Accumulates geometry per material for clean draw-call-minimized glTF meshes."""

    def __init__(self, mat_map: dict):
        self.mat_map = mat_map
        self.bms: dict[str, bmesh.types.BMesh] = {}
        self.smooth_keys = {"clay", "foliage", "coal"}

    def bm(self, key: str):
        if key not in self.bms:
            self.bms[key] = bmesh.new()
        return self.bms[key]

    def box(self, key: str, center, size, rot=(0, 0, 0)):
        m = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
        bmesh.ops.create_cube(self.bm(key), size=1.0, matrix=m)

    def cyl(self, key: str, center, r_bot: float, r_top: float, height: float, segs: int = 12, rot=(0, 0, 0)):
        m = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        bmesh.ops.create_cone(
            self.bm(key),
            cap_ends=True,
            cap_tris=False,
            segments=segs,
            radius1=r_bot,
            radius2=r_top,
            depth=height,
            matrix=m,
        )

    def sphere(self, key: str, center, radius: float, scale=(1, 1, 1), subdiv: int = 2):
        m = Matrix.Translation(center) @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
        bmesh.ops.create_icosphere(self.bm(key), subdivisions=subdiv, radius=radius, matrix=m)

    def plinth(self, w: float, d: float, h_above: float = 0.24):
        """Underground -0.46m battered travertine foundation skirt + dressed step."""
        skirt_h = 0.46 + h_above
        self.box("stone", (0, 0, h_above - skirt_h * 0.5), (w + 0.18, d + 0.18, skirt_h))
        # Subtle protruding stone water-table molding
        self.box("stone", (0, 0, h_above + 0.03), (w + 0.24, d + 0.24, 0.06))

    def gabled_roof(self, roof_key: str, cx: float, cy: float, base_z: float, w: float, d: float,
                    ridge_h: float, overhang: float = 0.24, along_x: bool = True):
        """Pitched Roman gabled roof with overhanging eaves, terracotta ridge cap & exposed rafter tails."""
        bm = self.bm(roof_key)
        hw = w * 0.5 + overhang
        hd = d * 0.5 + overhang
        t = 0.10  # roof slab thickness

        if along_x:
            # Ridge runs along X; slopes fall along +/-Y
            for sy in (-1, 1):
                p0 = Vector((cx - hw, cy, base_z + ridge_h))
                p1 = Vector((cx + hw, cy, base_z + ridge_h))
                p2 = Vector((cx + hw, cy + sy * hd, base_z - 0.05))
                p3 = Vector((cx - hw, cy + sy * hd, base_z - 0.05))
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
            # Terracotta ridge cap beam
            self.box(roof_key, (cx, cy, base_z + ridge_h + t + 0.03), (w + overhang * 2.04, 0.16, 0.12))
            # Gable end triangles (wall infill)
            bm_w = self.bm("wall")
            for sx in (-1, 1):
                gx = cx + sx * (w * 0.5 - 0.02)
                v0 = bm_w.verts.new((gx, cy - d * 0.5, base_z))
                v1 = bm_w.verts.new((gx, cy + d * 0.5, base_z))
                v2 = bm_w.verts.new((gx, cy, base_z + ridge_h + 0.02))
                bm_w.faces.new((v0, v1, v2) if sx > 0 else (v1, v0, v2))
            # Exposed wooden rafter tails along both eaves
            n_raf = max(3, int(w * 2.2))
            for i in range(n_raf):
                rx = cx - w * 0.45 + (w * 0.90) * (i / max(1, n_raf - 1))
                for sy in (-1, 1):
                    self.box("dark_wood", (rx, cy + sy * (d * 0.5 + overhang * 0.55), base_z - 0.02), (0.07, overhang * 0.9, 0.07))
        else:
            # Ridge runs along Y; slopes fall along +/-X
            for sx in (-1, 1):
                p0 = Vector((cx, cy - hd, base_z + ridge_h))
                p1 = Vector((cx, cy + hd, base_z + ridge_h))
                p2 = Vector((cx + sx * hw, cy + hd, base_z - 0.05))
                p3 = Vector((cx + sx * hw, cy - hd, base_z - 0.05))
                off = Vector((0, 0, t))
                verts = [bm.verts.new(p) for p in (p0, p1, p2, p3, p0 + off, p1 + off, p2 + off, p3 + off)]
                if sx > 0:
                    bm.faces.new((verts[7], verts[6], verts[5], verts[4]))
                    bm.faces.new((verts[1], verts[2], verts[3], verts[0]))
                else:
                    bm.faces.new((verts[4], verts[5], verts[6], verts[7]))
                    bm.faces.new((verts[0], verts[3], verts[2], verts[1]))
                for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
                    bm.faces.new((verts[a], verts[b], verts[b + 4], verts[a + 4]))
            self.box(roof_key, (cx, cy, base_z + ridge_h + t + 0.03), (0.16, d + overhang * 2.04, 0.12))
            bm_w = self.bm("wall")
            for sy in (-1, 1):
                gy = cy + sy * (d * 0.5 - 0.02)
                v0 = bm_w.verts.new((cx - w * 0.5, gy, base_z))
                v1 = bm_w.verts.new((cx + w * 0.5, gy, base_z))
                v2 = bm_w.verts.new((cx, gy, base_z + ridge_h + 0.02))
                bm_w.faces.new((v1, v0, v2) if sy > 0 else (v0, v1, v2))

    def tuscan_column(self, x: float, y: float, z0: float, height: float, r: float = 0.10):
        """Classical Roman Tuscan column with square plinth, tapered shaft & capital."""
        self.box("stone", (x, y, z0 + 0.05), (r * 2.8, r * 2.8, 0.10))
        self.cyl("stone", (x, y, z0 + height * 0.5), r, r * 0.86, height - 0.16, segs=10)
        self.box("stone", (x, y, z0 + height - 0.05), (r * 2.7, r * 2.7, 0.10))

    def doorway(self, x: float, y: float, z0: float, w: float = 0.52, h: float = 0.86, facing_y: int = 1):
        """Recessed Roman stone-framed doorway with timber lintel & socket_door."""
        s = float(facing_y)
        self.box("stone", (x - w * 0.5 - 0.06, y + s * 0.03, z0 + h * 0.5), (0.12, 0.14, h))
        self.box("stone", (x + w * 0.5 + 0.06, y + s * 0.03, z0 + h * 0.5), (0.12, 0.14, h))
        self.box("stone", (x, y + s * 0.04, z0 + h + 0.07), (w + 0.30, 0.18, 0.14))
        self.box("dark_wood", (x, y - s * 0.02, z0 + h * 0.5), (w, 0.08, h))
        add_socket("socket_door", (x, y + s * 0.06, z0 + h * 0.5))

    def window(self, x: float, y: float, z: float, facing: str = "front", idx: int = 0, w: float = 0.34, h: float = 0.40):
        """Shuttered Roman mullioned window + socket_window_<facing>_<idx>."""
        if facing in ("front", "back"):
            s = 1.0 if facing == "front" else -1.0
            self.box("dark_wood", (x, y + s * 0.04, z - h * 0.5 - 0.03), (w + 0.12, 0.12, 0.06))
            self.box("dark_wood", (x, y + s * 0.03, z + h * 0.5 + 0.03), (w + 0.10, 0.10, 0.05))
            self.box("glass", (x, y + s * 0.02, z), (w, 0.04, h))
            # Open wooden shutters flanking the window
            self.box("wood", (x - w * 0.5 - 0.08, y + s * 0.05, z), (0.13, 0.04, h))
            self.box("wood", (x + w * 0.5 + 0.08, y + s * 0.05, z), (0.13, 0.04, h))
            add_socket(f"socket_window_{facing}_{idx}", (x, y + s * 0.05, z))
        else:
            s = 1.0 if facing == "right" else -1.0
            self.box("dark_wood", (x + s * 0.04, y, z - h * 0.5 - 0.03), (0.12, w + 0.12, 0.06))
            self.box("dark_wood", (x + s * 0.03, y, z + h * 0.5 + 0.03), (0.10, w + 0.10, 0.05))
            self.box("glass", (x + s * 0.02, y, z), (0.04, w, h))
            self.box("wood", (x + s * 0.05, y - w * 0.5 - 0.08, z), (0.04, 0.13, h))
            self.box("wood", (x + s * 0.05, y + w * 0.5 + 0.08, z), (0.04, 0.13, h))
            add_socket(f"socket_window_{facing}_{idx}", (x + s * 0.05, y, z))

    def chimney(self, x: float, y: float, z0: float, h: float):
        self.box("stone", (x, y, z0 + h * 0.5), (0.34, 0.34, h))
        self.box("roof", (x, y, z0 + h + 0.05), (0.44, 0.44, 0.10))
        add_socket("socket_chimney", (x, y, z0 + h + 0.14))

    def log_stack(self, cx: float, cy: float, z0: float, rot_z: float = 0.0):
        for row, cnt in ((0, 3), (1, 2)):
            for i in range(cnt):
                lx = (i - (cnt - 1) * 0.5) * 0.17
                lz = z0 + 0.08 + row * 0.14
                p = Vector((cx, cy, lz)) + Euler((0, 0, rot_z), "XYZ").to_matrix() @ Vector((lx, 0, 0))
                self.cyl("dark_wood", p, 0.075, 0.072, 0.72, segs=7, rot=(math.pi * 0.5, 0, rot_z))

    def amphora(self, x: float, y: float, z0: float, scale: float = 1.0):
        self.cyl("clay", (x, y, z0 + 0.16 * scale), 0.06 * scale, 0.11 * scale, 0.22 * scale, segs=8)
        self.cyl("clay", (x, y, z0 + 0.32 * scale), 0.11 * scale, 0.05 * scale, 0.14 * scale, segs=8)
        self.cyl("clay", (x, y, z0 + 0.41 * scale), 0.05 * scale, 0.07 * scale, 0.06 * scale, segs=8)

    def barrel(self, x: float, y: float, z0: float):
        self.cyl("wood", (x, y, z0 + 0.20), 0.15, 0.15, 0.40, segs=9)
        self.cyl("iron", (x, y, z0 + 0.11), 0.156, 0.156, 0.03, segs=9)
        self.cyl("iron", (x, y, z0 + 0.29), 0.156, 0.156, 0.03, segs=9)

    def crate(self, x: float, y: float, z0: float, s: float = 0.34, rot_z: float = 0.0):
        self.box("wood", (x, y, z0 + s * 0.5), (s, s, s), rot=(0, 0, rot_z))

    def finalize_and_export(self, filename: str, max_tex: int = 512):
        # Rotate 180 deg around Z so authored front (+Y) becomes Blender -Y -> Babylon +Z (facing RTS camera)
        rot180 = Matrix.Rotation(math.pi, 4, "Z")
        for key, bm in self.bms.items():
            bmesh.ops.transform(bm, matrix=rot180, verts=bm.verts)
            apply_box_uv(bm, 0.65 if key in ("roof", "thatch") else 0.55)
            mesh = bpy.data.meshes.new(f"Roman_{key}")
            bm.to_mesh(mesh)
            bm.free()
            is_smooth = key in self.smooth_keys
            for p in mesh.polygons:
                p.use_smooth = is_smooth
            obj = bpy.data.objects.new(f"Roman_{key}", mesh)
            obj.data.materials.append(self.mat_map[key])
            bpy.context.collection.objects.link(obj)

        for obj in bpy.data.objects:
            if obj.type == "EMPTY":
                obj.location.x = -obj.location.x
                obj.location.y = -obj.location.y

        out_path = os.path.join(OUT_DIR, filename)
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
            export_yup=True,
        )
        subprocess.run(["node", OPTIMIZER, out_path, out_path, f"--max-tex={max_tex}"], check=True)


# ── All 17 Roman Building Builders ────────────────────────────────────


def build_castle():
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(3.6, 3.6, 0.30)
    # Main stone citadel walls
    k.box("stone", (0, 0, 1.05), (3.1, 3.1, 1.50))
    # Upper Roman imperial palace hall
    k.box("wall", (0, -0.25, 2.25), (2.2, 1.9, 1.05))
    k.gabled_roof("roof", 0, -0.25, 2.75, 2.25, 1.95, 0.72, overhang=0.22)
    # 4 corner watchtowers with terracotta pyramidal caps & battlements
    for sx in (-1, 1):
        for sy in (-1, 1):
            tx, ty = sx * 1.48, sy * 1.48
            k.box("stone", (tx, ty, 1.55), (0.86, 0.86, 2.50))
            k.box("stone", (tx, ty, 2.86), (0.96, 0.96, 0.14))
            # Pyramidal terracotta tower roof
            k.cyl("roof", (tx, ty, 3.22), 0.72, 0.05, 0.62, segs=4, rot=(0, 0, math.pi * 0.25))
            k.sphere("gold", (tx, ty, 3.58), 0.08)
    # Grand arched Roman gatehouse & Tuscan portico
    k.box("stone", (0, 1.62, 1.02), (1.35, 0.42, 1.44))
    k.doorway(0, 1.82, 0.30, w=0.72, h=1.02, facing_y=1)
    k.tuscan_column(-0.62, 1.85, 0.30, 1.38, 0.09)
    k.tuscan_column(0.62, 1.85, 0.30, 1.38, 0.09)
    # Crimson & gold imperial crest banners on front wall
    k.box("crimson", (-0.88, 1.58, 1.35), (0.30, 0.04, 0.68))
    k.box("crimson", (0.88, 1.58, 1.35), (0.30, 0.04, 0.68))
    k.box("gold", (0, 1.84, 1.54), (0.52, 0.06, 0.14))
    # Windows, chimney & banner socket
    k.window(-0.65, 0.72, 2.25, "front", 0)
    k.window(0.65, 0.72, 2.25, "front", 1)
    k.window(1.10, -0.25, 2.25, "right", 0)
    k.window(-1.10, -0.25, 2.25, "left", 0)
    k.chimney(0.75, -0.85, 2.75, 0.95)
    add_socket("socket_banner", (0, -0.25, 3.65))
    k.finalize_and_export("castle.glb")


def build_residence(v2: bool = False):
    clear_scene()
    k = KitBuilder(mats())
    w, d = (2.15, 1.85) if not v2 else (2.35, 1.95)
    k.plinth(w, d, 0.22)
    # Ground floor dressed travertine + upper Roman cream half-timber story
    k.box("stone", (0, 0, 0.62), (w - 0.12, d - 0.12, 0.80))
    k.box("wall", (0, 0, 1.42), (w, d, 0.84))
    k.box("dark_wood", (0, 0, 1.02), (w + 0.08, d + 0.08, 0.08))
    k.gabled_roof("roof", 0, 0, 1.82, w, d, 0.66, overhang=0.24)
    k.doorway(-0.28, (d - 0.12) * 0.5, 0.22, w=0.46, h=0.76)
    k.window(0.42, d * 0.5, 1.44, "front", 0)
    k.window(-0.42, d * 0.5, 1.44, "front", 1)
    k.window(w * 0.5, 0.0, 1.44, "right", 0)
    k.chimney(0.62, -0.45, 1.82, 0.86)
    # Front portico columns + terracotta amphorae
    k.tuscan_column(-0.72, d * 0.5 + 0.28, 0.22, 0.82, 0.07)
    k.tuscan_column(0.16, d * 0.5 + 0.28, 0.22, 0.82, 0.07)
    k.box("roof", (-0.28, d * 0.5 + 0.18, 1.06), (1.06, 0.44, 0.09), rot=(0.22, 0, 0))
    k.amphora(0.76, d * 0.5 + 0.12, 0.22)
    if v2:
        # Side loggia wing & barrel
        k.box("wall", (w * 0.5 + 0.32, -0.15, 0.82), (0.72, 1.10, 1.20))
        k.gabled_roof("roof", w * 0.5 + 0.32, -0.15, 1.42, 0.72, 1.10, 0.36, overhang=0.16, along_x=False)
        k.barrel(-0.92, d * 0.5 + 0.14, 0.22)
    k.finalize_and_export("residence_v2.glb" if v2 else "residence.glb")


def build_woodcutter(v2: bool = False):
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(2.05, 1.75, 0.20)
    k.box("wall", (-0.18, -0.08, 0.76), (1.50, 1.35, 1.12))
    k.gabled_roof("roof" if not v2 else "thatch", -0.18, -0.08, 1.32, 1.52, 1.38, 0.56, overhang=0.22)
    k.doorway(-0.18, 0.60, 0.20, w=0.46, h=0.76)
    k.window(-0.93, -0.08, 0.86, "left", 0)
    k.chimney(-0.68, -0.45, 1.32, 0.74)
    # Woodcutter storytelling props: stacked timber logs + chopping stump + embedded axe
    k.log_stack(0.84, 0.10, 0.20, rot_z=0.12)
    k.cyl("dark_wood", (0.68, 0.76, 0.36), 0.18, 0.16, 0.32, segs=9)
    k.box("iron", (0.68, 0.76, 0.55), (0.04, 0.16, 0.14), rot=(0, 0.25, 0.3))
    k.box("wood", (0.74, 0.86, 0.68), (0.04, 0.04, 0.38), rot=(-0.4, 0.2, 0.3))
    if v2:
        # Timber lean-to shed over the log stack
        k.tuscan_column(1.06, -0.35, 0.20, 0.88, 0.05)
        k.tuscan_column(1.06, 0.52, 0.20, 0.88, 0.05)
        k.box("wood", (0.84, 0.08, 1.10), (0.76, 1.05, 0.08), rot=(0, 0.26, 0))
    k.finalize_and_export("woodcutter_v2.glb" if v2 else "woodcutter.glb")


def build_sawmill():
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(2.55, 2.05, 0.22)
    # Enclosed carpenter office bay on left + open timber-framed saw shed on right
    k.box("wall", (-0.62, -0.05, 0.82), (1.15, 1.60, 1.20))
    # Open heavy oak saw-shed frame on right
    for sx in (0.05, 1.12):
        for sy in (-0.72, 0.68):
            k.box("dark_wood", (sx, sy, 0.86), (0.14, 0.14, 1.28))
    k.gabled_roof("roof", 0.0, -0.02, 1.42, 2.42, 1.70, 0.64, overhang=0.22)
    k.doorway(-0.62, 0.75, 0.22, w=0.46, h=0.78)
    k.window(-1.20, -0.05, 0.92, "left", 0)
    # Sawbench, log carriage & neatly stacked golden planks
    k.box("wood", (0.58, 0.02, 0.54), (0.92, 0.42, 0.12))
    k.cyl("dark_wood", (0.58, 0.02, 0.68), 0.10, 0.10, 0.98, segs=8, rot=(0, math.pi * 0.5, 0))
    add_socket("socket_saw", (0.58, 0.02, 0.88))
    # Stacked finished planks in front yard
    for p_i in range(4):
        k.box("wood", (0.72, 0.92, 0.26 + p_i * 0.08), (0.86, 0.34, 0.06))
    k.finalize_and_export("sawmill.glb")


def build_forester():
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(2.05, 1.85, 0.20)
    k.box("wall", (-0.15, -0.10, 0.76), (1.45, 1.32, 1.12))
    k.gabled_roof("thatch", -0.15, -0.10, 1.32, 1.48, 1.36, 0.58, overhang=0.22)
    k.doorway(-0.15, 0.56, 0.20, w=0.44, h=0.74)
    k.window(-0.88, -0.10, 0.84, "left", 0)
    k.chimney(-0.60, -0.45, 1.32, 0.70)
    # Raised timber sapling nursery bed + miniature green seedlings + water barrel
    k.box("wood", (0.80, 0.12, 0.30), (0.64, 1.10, 0.20))
    for sy in (-0.22, 0.12, 0.46):
        k.cyl("dark_wood", (0.80, sy, 0.48), 0.025, 0.015, 0.22, segs=5)
        k.sphere("foliage", (0.80, sy, 0.62), 0.13)
    k.barrel(0.76, 0.82, 0.20)
    k.finalize_and_export("forester.glb")


def build_farm(v2: bool = False):
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(2.75, 2.25, 0.22)
    # Main Mediterranean villa rustica barn
    k.box("stone", (-0.25, -0.12, 0.62), (2.05, 1.65, 0.80))
    k.box("wall", (-0.25, -0.12, 1.34), (2.08, 1.68, 0.68))
    k.gabled_roof("thatch" if not v2 else "roof", -0.25, -0.12, 1.68, 2.12, 1.72, 0.74, overhang=0.24)
    k.doorway(-0.25, 0.72, 0.22, w=0.68, h=0.88)
    k.window(-1.29, -0.12, 1.32, "left", 0)
    k.window(-0.25, 0.72, 1.38, "front", 0, w=0.42, h=0.36)
    k.chimney(-0.92, -0.58, 1.68, 0.88)
    # Golden straw bales, grain sacks & amphorae
    k.box("thatch", (1.06, -0.25, 0.44), (0.52, 0.68, 0.44))
    k.box("thatch", (1.06, 0.45, 0.40), (0.48, 0.56, 0.36))
    k.sphere("grain", (0.52, 0.92, 0.36), 0.18, scale=(1.0, 0.9, 1.25))
    k.amphora(-0.96, 0.90, 0.22)
    if v2:
        # Round travertine Roman grain silo tower
        k.cyl("stone", (1.08, -0.42, 1.10), 0.46, 0.42, 1.76, segs=12)
        k.cyl("roof", (1.08, -0.42, 2.18), 0.56, 0.04, 0.44, segs=12)
    k.finalize_and_export("farm_v2.glb" if v2 else "farm.glb")


def build_mill():
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(2.10, 2.10, 0.24)
    # Tapered cylindrical Roman travertine tower mill
    k.cyl("stone", (0, 0, 1.34), 0.86, 0.62, 2.20, segs=14)
    # Upper wooden gallery collar + conical terracotta cap
    k.cyl("dark_wood", (0, 0, 2.48), 0.68, 0.68, 0.14, segs=14)
    k.cyl("roof", (0, 0, 2.94), 0.78, 0.05, 0.80, segs=14)
    k.sphere("gold", (0, 0, 3.38), 0.07)
    # Entrance porch & grain sacks
    k.box("wall", (0, 0.84, 0.68), (0.76, 0.44, 0.88))
    k.doorway(0, 1.05, 0.24, w=0.44, h=0.74)
    k.sphere("grain", (0.62, 0.86, 0.38), 0.18, scale=(1.0, 0.9, 1.2))
    k.sphere("grain", (-0.60, 0.84, 0.36), 0.16, scale=(1.0, 0.9, 1.15))
    # Rotor hub socket on front face of upper tower
    k.cyl("dark_wood", (0, 0.76, 2.18), 0.14, 0.14, 0.24, segs=8, rot=(math.pi * 0.5, 0, 0))
    add_socket("socket_rotor", (0, 0.88, 2.18))
    k.finalize_and_export("mill.glb")


def build_bakery():
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(2.35, 1.95, 0.22)
    k.box("wall", (-0.24, -0.05, 0.84), (1.65, 1.52, 1.24))
    k.gabled_roof("roof", -0.24, -0.05, 1.46, 1.68, 1.56, 0.62, overhang=0.22)
    k.doorway(-0.24, 0.72, 0.22, w=0.48, h=0.78)
    k.window(-1.07, -0.05, 0.92, "left", 0)
    k.window(-0.24, 0.72, 1.20, "front", 0, w=0.34, h=0.28)
    # Protruding Roman domed brick bake-oven on right side + glowing hearth + chimney
    k.box("stone", (0.86, -0.05, 0.52), (0.72, 0.86, 0.60))
    k.sphere("roof", (0.86, -0.05, 0.86), 0.42, scale=(1.0, 1.05, 0.85))
    k.box("ember", (0.86, 0.38, 0.62), (0.34, 0.08, 0.28))
    add_socket("socket_hearth", (0.86, 0.42, 0.62))
    k.chimney(0.86, -0.30, 1.12, 0.96)
    # Flour sacks & firewood stack
    k.sphere("grain", (-0.84, 0.86, 0.36), 0.17, scale=(1.0, 0.9, 1.2))
    k.log_stack(0.86, 0.76, 0.22, rot_z=0.0)
    k.finalize_and_export("bakery.glb")


def build_mine():
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(2.15, 2.05, 0.18)
    # Rock-cut mountain portal backing
    k.box("stone", (0, -0.35, 0.86), (1.92, 1.15, 1.36))
    # Heavy timber A-frame adit portal
    k.box("dark_wood", (-0.54, 0.24, 0.76), (0.18, 0.20, 1.16))
    k.box("dark_wood", (0.54, 0.24, 0.76), (0.18, 0.20, 1.16))
    k.box("dark_wood", (0, 0.24, 1.38), (1.42, 0.24, 0.20))
    k.box("coal", (0, 0.16, 0.68), (0.88, 0.16, 0.98))
    # Hoist frame above portal + socket_rotor
    k.box("dark_wood", (-0.42, 0.24, 1.74), (0.12, 0.12, 0.62))
    k.box("dark_wood", (0.42, 0.24, 1.74), (0.12, 0.12, 0.62))
    add_socket("socket_rotor", (0, 0.32, 1.92))
    # Wooden mine rails & ore cart
    k.box("iron", (-0.22, 0.66, 0.20), (0.05, 0.90, 0.04))
    k.box("iron", (0.22, 0.66, 0.20), (0.05, 0.90, 0.04))
    k.box("wood", (0.0, 0.72, 0.44), (0.52, 0.58, 0.34))
    k.sphere("coal", (0.0, 0.72, 0.62), 0.20, scale=(1.1, 1.1, 0.55))
    add_socket("socket_door", (0, 0.34, 0.65))
    k.finalize_and_export("mine.glb")


def build_smelter():
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(2.35, 2.05, 0.22)
    # Stone foundry hall
    k.box("stone", (-0.28, -0.05, 0.86), (1.58, 1.56, 1.28))
    k.gabled_roof("roof", -0.28, -0.05, 1.50, 1.62, 1.60, 0.56, overhang=0.20)
    k.doorway(-0.28, 0.74, 0.22, w=0.48, h=0.78)
    # Tall stone Roman crucible furnace & glowing hearth on right
    k.box("stone", (0.80, -0.08, 0.92), (0.78, 0.88, 1.40))
    k.box("ember", (0.80, 0.38, 0.56), (0.40, 0.08, 0.36))
    add_socket("socket_hearth", (0.80, 0.42, 0.56))
    k.chimney(0.80, -0.08, 1.62, 1.15)
    # Coal heap & metal ingots
    k.sphere("coal", (0.80, 0.80, 0.32), 0.28, scale=(1.2, 1.0, 0.65))
    k.box("iron", (-0.88, 0.86, 0.28), (0.36, 0.22, 0.12))
    k.finalize_and_export("smelter.glb")


def build_weaponsmith():
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(2.45, 2.05, 0.22)
    # Enclosed stone forge + open timbered smithing awning
    k.box("stone", (-0.42, -0.10, 0.84), (1.42, 1.50, 1.24))
    k.gabled_roof("roof", -0.05, -0.10, 1.46, 2.28, 1.56, 0.60, overhang=0.22)
    k.tuscan_column(1.02, -0.78, 0.22, 1.22, 0.07)
    k.tuscan_column(1.02, 0.58, 0.22, 1.22, 0.07)
    k.doorway(-0.42, 0.66, 0.22, w=0.46, h=0.78)
    # Glowing forge hearth + tall chimney
    k.box("ember", (0.32, -0.18, 0.66), (0.10, 0.44, 0.36))
    add_socket("socket_hearth", (0.36, -0.18, 0.66))
    k.chimney(-0.10, -0.45, 1.46, 1.08)
    # Anvil on oak stump, quench barrel & Roman gladius/shield rack
    k.cyl("dark_wood", (0.72, 0.05, 0.38), 0.18, 0.16, 0.32, segs=8)
    k.box("iron", (0.72, 0.05, 0.60), (0.36, 0.18, 0.14))
    k.barrel(0.92, 0.48, 0.22)
    k.box("crimson", (0.58, 0.78, 0.56), (0.34, 0.08, 0.52))
    k.sphere("gold", (0.58, 0.83, 0.56), 0.06)
    k.finalize_and_export("weaponsmith.glb")


def build_barracks():
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(3.15, 2.45, 0.26)
    # Fortified Roman legionary hall
    k.box("stone", (0, -0.10, 0.82), (2.82, 1.92, 1.12))
    k.box("wall", (0, -0.10, 1.66), (2.74, 1.84, 0.62))
    k.gabled_roof("roof", 0, -0.10, 1.96, 2.82, 1.90, 0.68, overhang=0.24)
    # Tuscan portico colonnade across front
    for cx in (-1.12, -0.42, 0.42, 1.12):
        k.tuscan_column(cx, 1.06, 0.26, 1.12, 0.08)
    k.box("roof", (0, 0.98, 1.42), (2.60, 0.52, 0.10), rot=(0.18, 0, 0))
    k.doorway(0, 0.86, 0.26, w=0.66, h=0.92)
    k.window(-0.85, 0.84, 1.66, "front", 0)
    k.window(0.85, 0.84, 1.66, "front", 1)
    # Imperial banners, training dummy & scutum shield rack
    k.box("crimson", (-0.82, 1.08, 0.88), (0.28, 0.04, 0.58))
    k.box("crimson", (0.82, 1.08, 0.88), (0.28, 0.04, 0.58))
    k.cyl("dark_wood", (1.28, 0.92, 0.68), 0.07, 0.07, 0.84, segs=7)
    k.box("wood", (1.28, 0.92, 0.86), (0.52, 0.09, 0.09))
    add_socket("socket_banner", (0, -0.10, 2.85))
    k.finalize_and_export("barracks.glb")


def build_guard_tower():
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(1.75, 1.75, 0.26)
    # Tall dressed-travertine Roman burgus watchtower
    k.box("stone", (0, 0, 1.38), (1.36, 1.36, 2.24))
    # Overhanging timber/stone watch gallery + merlons
    k.box("dark_wood", (0, 0, 2.54), (1.56, 1.56, 0.16))
    k.box("stone", (0, 0, 2.88), (1.54, 1.54, 0.56))
    # Corner merlon posts + pyramidal terracotta roof
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.box("stone", (sx * 0.68, sy * 0.68, 3.24), (0.26, 0.26, 0.22))
    k.cyl("roof", (0, 0, 3.66), 1.12, 0.06, 0.72, segs=4, rot=(0, 0, math.pi * 0.25))
    k.sphere("gold", (0, 0, 4.06), 0.08)
    k.doorway(0, 0.68, 0.26, w=0.46, h=0.78)
    k.box("crimson", (0, 0.72, 1.92), (0.34, 0.04, 0.68))
    add_socket("socket_banner", (0, 0, 4.18))
    k.finalize_and_export("guard_tower.glb")


def build_storage_yard():
    clear_scene()
    k = KitBuilder(mats())
    k.plinth(2.75, 2.35, 0.22)
    # Covered Roman horreum colonnaded depot
    for sx in (-1.15, 0.0, 1.15):
        for sy in (-0.88, 0.88):
            k.tuscan_column(sx, sy, 0.22, 1.24, 0.08)
    k.gabled_roof("roof", 0, 0, 1.46, 2.56, 2.00, 0.62, overhang=0.22)
    # Organized Roman wares inside: wooden crates, barrels, amphorae, stacked timber & stone blocks
    k.crate(-0.68, -0.32, 0.22, 0.42, 0.08)
    k.crate(-0.66, 0.22, 0.22, 0.38, -0.12)
    k.crate(-0.68, -0.05, 0.62, 0.34, 0.20)
    k.barrel(0.05, -0.35, 0.22)
    k.barrel(0.38, -0.30, 0.22)
    k.amphora(0.76, 0.34, 0.22, 1.1)
    k.amphora(0.98, 0.16, 0.22, 0.95)
    k.log_stack(0.62, -0.32, 0.22, rot_z=0.04)
    k.box("stone", (0.05, 0.38, 0.36), (0.48, 0.36, 0.28))
    add_socket("socket_door", (0, 0.92, 0.60))
    k.finalize_and_export("storage_yard.glb")


def main():
    print("=== S4WN Art Pipeline (Milestone 3): Building All 17 Roman Buildings ===")
    build_castle()
    build_residence(False)
    build_residence(True)
    build_woodcutter(False)
    build_woodcutter(True)
    build_sawmill()
    build_forester()
    build_farm(False)
    build_farm(True)
    build_mill()
    build_bakery()
    build_mine()
    build_smelter()
    build_weaponsmith()
    build_barracks()
    build_guard_tower()
    build_storage_yard()
    print("=== All 17 Roman Buildings Complete ===")


if __name__ == "__main__":
    main()
