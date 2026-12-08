#!/usr/bin/env python3
"""
S4WN Art Pipeline (Milestone 7B) — Tall Ships & Living-City Props (Blender 4.0)

Rebuilds all 3 maritime ships under assets/models/ships/ and all 4 living-city
props under assets/models/props/ using the unified Art-Bible Roman PBR materials
and gltf-transform WebP optimization:
  Ships: cargo_ship.glb, ferry_ship.glb, warship.glb
  Props: market_stall.glb, barrel_cart.glb, street_lantern.glb, timber_fence.glb

Usage:
  blender --background --python scripts/art_pipeline/build_ships_props_v2.py
"""

import math
import os
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
RMAT_DIR = os.path.join(ROOT, "scripts", "art_pipeline", "roman_materials")
SHIPS_DIR = os.path.join(ROOT, "assets", "models", "ships")
PROPS_DIR = os.path.join(ROOT, "assets", "models", "props")
OPTIMIZER = os.path.join(ROOT, "scripts", "art_pipeline", "optimize_glb.mjs")
os.makedirs(SHIPS_DIR, exist_ok=True)
os.makedirs(PROPS_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_gltf_ao_group():
    name = "glTF Material Output"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]
    group = bpy.data.node_groups.new(name=name, type="ShaderNodeTree")
    group.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return group


def make_pbr_tex(key: str):
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    m = bpy.data.materials.new(name=key)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    alb = os.path.join(RMAT_DIR, f"{key}_albedo.png")
    nrm = os.path.join(RMAT_DIR, f"{key}_normal.png")
    orm = os.path.join(RMAT_DIR, f"{key}_orm.png")
    if os.path.exists(alb):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(alb, check_existing=True)
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
    if os.path.exists(nrm):
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = bpy.data.images.load(nrm, check_existing=True)
        tn.image.colorspace_settings.name = "Non-Color"
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = 0.9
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


def make_solid(name: str, color, roughness: float = 0.68, metallic: float = 0.0, emission=None):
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
            bsdf.inputs["Emission Strength"].default_value = 2.6
    return m


def mats():
    return {
        "wood": make_pbr_tex("roman_wood_planks"),
        "stone": make_pbr_tex("roman_travertine"),
        "iron": make_pbr_tex("roman_iron"),
        "dark_wood": make_solid("DarkWood", (0.24, 0.16, 0.10), 0.84),
        "sail": make_solid("SailCream", (0.90, 0.85, 0.74), 0.82),
        "crimson": make_solid("Crimson", (0.58, 0.09, 0.09), 0.72),
        "gold": make_solid("BronzeGold", (0.82, 0.60, 0.20), 0.28, metallic=0.86),
        "clay": make_solid("Amphora", (0.68, 0.32, 0.19), 0.72),
        "lantern_glow": make_solid("LanternGlow", (1.0, 0.84, 0.42), 0.25, emission=(1.0, 0.76, 0.26)),
        "foliage": make_solid("PlanterLeaf", (0.20, 0.46, 0.16), 0.70),
        "flower": make_solid("PlanterFlower", (0.90, 0.28, 0.22), 0.55),
    }


def apply_box_uv(bm, scale: float = 0.55):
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


class AssetKit:
    def __init__(self, m: dict):
        self.m = m
        self.bms: dict[str, bmesh.types.BMesh] = {}
        self.smooth_keys = {"sail", "clay", "foliage", "flower", "gold"}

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

    def hull(self, length: float, beam: float, depth: float):
        """Sculpted tapered wooden boat hull with raised prow and stern."""
        bm = self.bm("wood")
        rings = []
        # 5 cross-sections along Y from stern (-L/2) to prow (+L/2)
        profiles = [
            (-0.50, 0.25, 0.16),
            (-0.28, 0.90, 0.00),
            (0.00, 1.00, -0.04),
            (0.30, 0.85, 0.02),
            (0.54, 0.16, 0.24),
        ]
        for yf, wf, zoff in profiles:
            y = yf * length
            hw = wf * beam * 0.5
            pts = [
                Vector((-hw, y, depth + zoff)),
                Vector((-hw * 0.72, y, zoff)),
                Vector((0.0, y, -depth * 0.35 + zoff)),
                Vector((hw * 0.72, y, zoff)),
                Vector((hw, y, depth + zoff)),
            ]
            rings.append([bm.verts.new(p) for p in pts])
        for i in range(len(rings) - 1):
            for s in range(4):
                bm.faces.new((rings[i][s], rings[i][s + 1], rings[i + 1][s + 1], rings[i + 1][s]))
            # Deck plank cap between gunwales
            bm.faces.new((rings[i][0], rings[i + 1][0], rings[i + 1][4], rings[i][4]))
        # Stern & prow end caps
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))

    def billowing_sail(self, key: str, cy: float, cz: float, width: float, height: float, belly: float = 0.28):
        bm = self.bm(key)
        rows = []
        for iz in range(5):
            vz = iz / 4.0
            z = cz + (vz - 0.5) * height
            bulge = math.sin(vz * math.pi) * belly
            row = []
            for ix in range(4):
                ux = ix / 3.0
                x = (ux - 0.5) * width
                y = cy + bulge * (1.0 - 0.35 * abs(ux - 0.5))
                row.append(bm.verts.new((x, y, z)))
            rows.append(row)
        for iz in range(4):
            for ix in range(3):
                bm.faces.new((rows[iz][ix], rows[iz][ix + 1], rows[iz + 1][ix + 1], rows[iz + 1][ix]))

    def export(self, out_dir: str, filename: str):
        for key, bm in self.bms.items():
            apply_box_uv(bm, 0.55)
            mesh = bpy.data.meshes.new(f"SP_{key}")
            bm.to_mesh(mesh)
            bm.free()
            is_smooth = key in self.smooth_keys
            for p in mesh.polygons:
                p.use_smooth = is_smooth
            obj = bpy.data.objects.new(f"SP_{key}", mesh)
            obj.data.materials.append(self.m[key])
            bpy.context.collection.objects.link(obj)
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


def build_ships():
    # 1. cargo_ship.glb — Mediterranean Roman Corbita merchant ship
    clear_scene()
    k = AssetKit(mats())
    k.hull(3.4, 1.35, 0.55)
    # Stern cabin & rudder
    k.box("dark_wood", (0, -1.05, 0.72), (0.86, 0.72, 0.42))
    k.box("crimson", (0, -1.05, 0.96), (0.92, 0.76, 0.08))
    # Main mast, yardarm & billowing striped Roman sail
    k.cyl("dark_wood", (0, 0.10, 1.65), 0.075, 0.055, 2.50, segs=8)
    k.cyl("dark_wood", (0, 0.14, 2.45), 0.045, 0.045, 1.95, segs=8, rot=(0, math.pi * 0.5, 0))
    k.billowing_sail("sail", 0.18, 1.72, 1.75, 1.38, belly=0.34)
    k.billowing_sail("crimson", 0.21, 1.72, 0.42, 1.38, belly=0.36)
    # Deck crates & amphorae
    k.box("wood", (-0.22, 0.65, 0.70), (0.34, 0.34, 0.30))
    k.box("wood", (0.20, 0.72, 0.68), (0.30, 0.30, 0.26))
    k.cyl("clay", (0.24, -0.30, 0.68), 0.08, 0.12, 0.30, segs=8)
    k.export(SHIPS_DIR, "cargo_ship.glb")

    # 2. ferry_ship.glb — Wide low-draft coastal transport barge
    clear_scene()
    k = AssetKit(mats())
    k.hull(2.9, 1.48, 0.38)
    for by in (-0.75, -0.25, 0.25, 0.75):
        k.box("dark_wood", (0, by, 0.48), (1.12, 0.22, 0.08))
    k.cyl("dark_wood", (0, 0.0, 1.28), 0.06, 0.045, 1.75, segs=8)
    k.cyl("dark_wood", (0, 0.06, 1.88), 0.038, 0.038, 1.40, segs=8, rot=(0, math.pi * 0.5, 0))
    k.billowing_sail("sail", 0.10, 1.35, 1.25, 0.98, belly=0.22)
    k.export(SHIPS_DIR, "ferry_ship.glb")

    # 3. warship.glb — Sleek Roman Trireme galley with bronze ram & shields
    clear_scene()
    k = AssetKit(mats())
    k.hull(4.1, 1.18, 0.48)
    # Bronze ramming rostrum at prow!
    k.cyl("gold", (0, 2.38, 0.24), 0.18, 0.03, 0.72, segs=6, rot=(-math.pi * 0.5, 0, 0))
    k.cyl("dark_wood", (0, 0.15, 1.75), 0.075, 0.055, 2.75, segs=8)
    k.cyl("dark_wood", (0, 0.18, 2.65), 0.045, 0.045, 2.15, segs=8, rot=(0, math.pi * 0.5, 0))
    k.billowing_sail("crimson", 0.22, 1.88, 1.95, 1.46, belly=0.38)
    k.box("gold", (0, 0.56, 1.88), (0.48, 0.05, 0.48))
    # Banks of oars & shields mounted along both gunwales
    for oi in range(5):
        oy = -0.95 + oi * 0.48
        for sx in (-1, 1):
            k.cyl("dark_wood", (sx * 0.95, oy, 0.16), 0.024, 0.018, 1.15, segs=6, rot=(0, sx * 1.18, 0))
            k.cyl("crimson", (sx * 0.58, oy, 0.58), 0.16, 0.16, 0.04, segs=10, rot=(0, math.pi * 0.5, 0))
            k.sphere("gold", (sx * 0.61, oy, 0.58), 0.045)
    k.export(SHIPS_DIR, "warship.glb")


def build_props():
    # 1. market_stall.glb — Striped Roman market awning with wares
    clear_scene()
    k = AssetKit(mats())
    for sx in (-0.52, 0.52):
        for sy in (-0.32, 0.32):
            k.box("dark_wood", (sx, sy, 0.58), (0.08, 0.08, 1.16))
    k.box("wood", (0, 0, 0.42), (1.08, 0.64, 0.12))
    # Slanted striped canopy
    for idx, cx in enumerate((-0.44, -0.22, 0.0, 0.22, 0.44)):
        k.box("crimson" if idx % 2 == 0 else "sail", (cx, 0, 1.18), (0.22, 0.88, 0.06), rot=(0.20, 0, 0))
    # Display wares: amphorae & crates
    k.cyl("clay", (-0.30, 0.04, 0.62), 0.07, 0.10, 0.28, segs=8)
    k.box("wood", (0.22, 0.0, 0.58), (0.30, 0.26, 0.20))
    k.sphere("flower", (0.22, 0.0, 0.72), 0.08)
    k.export(PROPS_DIR, "market_stall.glb")

    # 2. barrel_cart.glb — Spoked-wheel wooden handcart with barrels
    clear_scene()
    k = AssetKit(mats())
    k.box("wood", (0, 0, 0.36), (0.68, 0.96, 0.10))
    for sx in (-0.38, 0.38):
        k.cyl("dark_wood", (sx, 0, 0.28), 0.28, 0.28, 0.06, segs=12, rot=(0, math.pi * 0.5, 0))
        k.cyl("iron", (sx, 0, 0.28), 0.07, 0.07, 0.09, segs=8, rot=(0, math.pi * 0.5, 0))
        k.box("dark_wood", (sx * 0.75, 0.68, 0.36), (0.06, 0.52, 0.06))
    k.cyl("wood", (0, -0.14, 0.58), 0.18, 0.18, 0.36, segs=10, rot=(math.pi * 0.5, 0, 0))
    k.cyl("iron", (0, -0.14, 0.58), 0.186, 0.186, 0.04, segs=10, rot=(math.pi * 0.5, 0, 0))
    k.export(PROPS_DIR, "barrel_cart.glb")

    # 3. street_lantern.glb — Dressed stone plinth, iron post & warm brass lantern
    clear_scene()
    k = AssetKit(mats())
    k.box("stone", (0, 0, 0.14), (0.34, 0.34, 0.28))
    k.cyl("iron", (0, 0, 0.88), 0.055, 0.04, 1.32, segs=8)
    k.box("iron", (0, 0.14, 1.50), (0.05, 0.34, 0.05))
    k.cyl("gold", (0, 0.28, 1.40), 0.11, 0.04, 0.10, segs=6)
    k.cyl("lantern_glow", (0, 0.28, 1.28), 0.085, 0.095, 0.16, segs=6)
    k.cyl("gold", (0, 0.28, 1.18), 0.04, 0.09, 0.06, segs=6)
    k.export(PROPS_DIR, "street_lantern.glb")

    # 4. timber_fence.glb — Split-rail oak fence with floral planter
    clear_scene()
    k = AssetKit(mats())
    for px in (-0.56, 0.0, 0.56):
        k.box("dark_wood", (px, 0, 0.36), (0.11, 0.11, 0.72))
    k.box("wood", (0, 0, 0.26), (1.28, 0.06, 0.10))
    k.box("wood", (0, 0, 0.54), (1.28, 0.06, 0.10))
    k.box("wood", (0, 0.18, 0.12), (0.44, 0.22, 0.20))
    k.sphere("foliage", (-0.10, 0.18, 0.28), 0.11)
    k.sphere("foliage", (0.10, 0.18, 0.28), 0.11)
    k.sphere("flower", (0.0, 0.18, 0.34), 0.06)
    k.export(PROPS_DIR, "timber_fence.glb")


if __name__ == "__main__":
    print("=== S4WN Art Pipeline (Milestone 7B): Building 3 Tall Ships & 4 Living-City Props ===")
    build_ships()
    build_props()
    print("=== Ships & City Props Complete ===")
