#!/usr/bin/env python3
"""
S4WN Art Pipeline (Milestone 7) — All 19 3D Carried Resource Wares (Blender 4.0)

Rebuilds all 19 Settlers-IV 3D resource models under assets/models/resources/
calibrated to scripts/art_pipeline/art_bible.json with crisp silhouettes
readable both on the ground and cradled in a settler's arms:
  wood, planks, stone, grain, flour, bread, fish, meat, water, wine,
  honey, mead, coal, iron_ore, iron_ingots, gold, sulfur, tools, weapons.

Usage:
  blender --background --python scripts/art_pipeline/build_resources_v2.py
"""

import math
import os
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "assets", "models", "resources")
OPTIMIZER = os.path.join(ROOT, "scripts", "art_pipeline", "optimize_glb.mjs")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name: str, color, roughness: float = 0.72, metallic: float = 0.0, emission=None):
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
            bsdf.inputs["Emission Strength"].default_value = 0.8
    return m


def pal():
    return {
        "bark": mat("Bark", (0.28, 0.18, 0.10), 0.90),
        "wood_cut": mat("WoodCut", (0.72, 0.56, 0.34), 0.78),
        "plank": mat("Plank", (0.58, 0.40, 0.21), 0.76),
        "stone": mat("Travertine", (0.74, 0.70, 0.62), 0.84),
        "wheat": mat("Wheat", (0.84, 0.68, 0.22), 0.78),
        "linen": mat("Linen", (0.86, 0.80, 0.66), 0.88),
        "rope": mat("Rope", (0.56, 0.42, 0.22), 0.90),
        "bread": mat("Bread", (0.76, 0.44, 0.16), 0.72),
        "wicker": mat("Wicker", (0.62, 0.46, 0.24), 0.86),
        "fish": mat("FishSilver", (0.46, 0.64, 0.78), 0.32, metallic=0.35),
        "meat": mat("RoastMeat", (0.64, 0.20, 0.16), 0.56),
        "bone": mat("Bone", (0.90, 0.86, 0.76), 0.65),
        "water": mat("Water", (0.14, 0.56, 0.78), 0.12, metallic=0.10),
        "iron": mat("Iron", (0.36, 0.38, 0.42), 0.36, metallic=0.86),
        "steel": mat("Steel", (0.68, 0.70, 0.76), 0.26, metallic=0.90),
        "gold": mat("Gold", (0.90, 0.70, 0.18), 0.22, metallic=0.92),
        "clay": mat("Terracotta", (0.68, 0.30, 0.18), 0.72),
        "honey": mat("Honey", (0.92, 0.66, 0.10), 0.26),
        "coal": mat("Coal", (0.10, 0.10, 0.13), 0.78),
        "ore_rock": mat("OreRock", (0.34, 0.32, 0.34), 0.86),
        "sulfur": mat("Sulfur", (0.90, 0.82, 0.12), 0.48, emission=(0.45, 0.40, 0.04)),
        "crimson": mat("Crimson", (0.58, 0.09, 0.09), 0.70),
    }


class PropBuilder:
    def __init__(self, p: dict):
        self.p = p
        self.bms: dict[str, bmesh.types.BMesh] = {}
        self.flat_keys = {"stone", "gold", "steel", "iron", "sulfur", "coal", "ore_rock", "plank"}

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

    def export(self, filename: str):
        for key, bm in self.bms.items():
            mesh = bpy.data.meshes.new(f"Res_{key}")
            bm.to_mesh(mesh)
            bm.free()
            smooth = key not in self.flat_keys
            for poly in mesh.polygons:
                poly.use_smooth = smooth
            obj = bpy.data.objects.new(f"Res_{key}", mesh)
            obj.data.materials.append(self.p[key])
            bpy.context.collection.objects.link(obj)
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


def build_all():
    # 1. wood.glb — 3 lashed bark logs with pale cut ends
    clear_scene()
    b = PropBuilder(pal())
    for lx, lz in ((-0.12, 0.11), (0.12, 0.11), (0.0, 0.28)):
        b.cyl("bark", (lx, 0, lz), 0.105, 0.10, 0.64, segs=10, rot=(math.pi * 0.5, 0, 0))
        b.cyl("wood_cut", (lx, 0, lz), 0.088, 0.088, 0.652, segs=10, rot=(math.pi * 0.5, 0, 0))
    b.cyl("rope", (0, -0.16, 0.18), 0.22, 0.22, 0.035, segs=12, rot=(math.pi * 0.5, 0, 0))
    b.cyl("rope", (0, 0.16, 0.18), 0.22, 0.22, 0.035, segs=12, rot=(math.pi * 0.5, 0, 0))
    b.export("wood.glb")

    # 2. planks.glb — neatly stacked golden cut planks with rope strap
    clear_scene()
    b = PropBuilder(pal())
    for i in range(4):
        b.box("plank", (0, 0, 0.045 + i * 0.082), (0.36, 0.66, 0.068), rot=(0, 0, (i % 2 - 0.5) * 0.06))
    b.box("rope", (0, 0, 0.17), (0.39, 0.05, 0.34))
    b.export("planks.glb")

    # 3. stone.glb — 3 chiseled travertine ashlar blocks
    clear_scene()
    b = PropBuilder(pal())
    b.box("stone", (-0.13, 0.02, 0.11), (0.24, 0.34, 0.20), rot=(0, 0, 0.08))
    b.box("stone", (0.14, -0.02, 0.11), (0.24, 0.32, 0.20), rot=(0, 0, -0.10))
    b.box("stone", (0.0, 0.0, 0.30), (0.28, 0.30, 0.18), rot=(0, 0, 0.05))
    b.export("stone.glb")

    # 4. grain.glb — tied golden wheat sheaf
    clear_scene()
    b = PropBuilder(pal())
    b.cyl("wheat", (0, 0, 0.14), 0.20, 0.11, 0.28, segs=12)
    b.cyl("wheat", (0, 0, 0.40), 0.11, 0.22, 0.28, segs=12)
    b.cyl("rope", (0, 0, 0.27), 0.125, 0.125, 0.05, segs=12)
    b.export("grain.glb")

    # 5. flour.glb — plump tied linen flour sack
    clear_scene()
    b = PropBuilder(pal())
    b.sphere("linen", (0, 0, 0.22), 0.22, scale=(1.0, 0.88, 1.15))
    b.cyl("rope", (0, 0, 0.42), 0.095, 0.095, 0.04, segs=10)
    b.cyl("linen", (0, 0, 0.48), 0.08, 0.13, 0.10, segs=10)
    b.export("flour.glb")

    # 6. bread.glb — 2 warm artisan loaves on wicker tray
    clear_scene()
    b = PropBuilder(pal())
    b.cyl("wicker", (0, 0, 0.04), 0.30, 0.32, 0.07, segs=14)
    b.sphere("bread", (-0.09, 0, 0.14), 0.15, scale=(0.85, 1.35, 0.72))
    b.sphere("bread", (0.10, 0.02, 0.15), 0.14, scale=(0.85, 1.30, 0.72))
    b.export("bread.glb")

    # 7. fish.glb — wooden crate with 2 gleaming silver-blue fish
    clear_scene()
    b = PropBuilder(pal())
    b.box("plank", (0, 0, 0.11), (0.44, 0.34, 0.20))
    for fy in (-0.07, 0.07):
        b.sphere("fish", (0, fy, 0.25), 0.10, scale=(1.85, 0.55, 0.65))
        b.cyl("fish", (-0.21, fy, 0.25), 0.06, 0.01, 0.09, segs=4, rot=(0, math.pi * 0.5, 0))
    b.export("fish.glb")

    # 8. meat.glb — roast ham on oak platter with bone end
    clear_scene()
    b = PropBuilder(pal())
    b.box("plank", (0, 0, 0.04), (0.46, 0.34, 0.07))
    b.sphere("meat", (0.04, 0, 0.17), 0.16, scale=(1.25, 0.92, 0.78))
    b.cyl("bone", (-0.18, 0, 0.17), 0.035, 0.045, 0.16, segs=8, rot=(0, math.pi * 0.5, 0))
    b.export("meat.glb")

    # 9. water.glb — iron-hooped oak bucket with clear blue water
    clear_scene()
    b = PropBuilder(pal())
    b.cyl("plank", (0, 0, 0.20), 0.16, 0.21, 0.38, segs=12)
    b.cyl("iron", (0, 0, 0.12), 0.18, 0.185, 0.03, segs=12)
    b.cyl("iron", (0, 0, 0.30), 0.202, 0.206, 0.03, segs=12)
    b.cyl("water", (0, 0, 0.36), 0.185, 0.185, 0.04, segs=12)
    b.export("water.glb")

    # 10. wine.glb — Roman terracotta amphora with twin handles
    clear_scene()
    b = PropBuilder(pal())
    b.cyl("clay", (0, 0, 0.16), 0.07, 0.16, 0.26, segs=12)
    b.cyl("clay", (0, 0, 0.35), 0.16, 0.065, 0.16, segs=12)
    b.cyl("clay", (0, 0, 0.48), 0.065, 0.09, 0.12, segs=12)
    for sx in (-1, 1):
        b.box("clay", (sx * 0.11, 0, 0.42), (0.04, 0.04, 0.18))
    b.export("wine.glb")

    # 11. honey.glb — round wax-sealed golden honey pot
    clear_scene()
    b = PropBuilder(pal())
    b.sphere("clay", (0, 0, 0.19), 0.20, scale=(1.0, 1.0, 1.05))
    b.cyl("clay", (0, 0, 0.38), 0.12, 0.14, 0.08, segs=12)
    b.sphere("honey", (0, 0, 0.42), 0.12, scale=(1.0, 1.0, 0.45))
    b.export("honey.glb")

    # 12. mead.glb — banded Nordic oak mead keg
    clear_scene()
    b = PropBuilder(pal())
    b.cyl("plank", (0, 0, 0.22), 0.17, 0.17, 0.42, segs=12)
    b.cyl("iron", (0, 0, 0.12), 0.18, 0.18, 0.035, segs=12)
    b.cyl("iron", (0, 0, 0.32), 0.18, 0.18, 0.035, segs=12)
    b.cyl("gold", (0, 0.18, 0.18), 0.025, 0.02, 0.08, segs=8, rot=(math.pi * 0.5, 0, 0))
    b.export("mead.glb")

    # 13. coal.glb — faceted anthracite coal chunks in wicker basket
    clear_scene()
    b = PropBuilder(pal())
    b.cyl("wicker", (0, 0, 0.12), 0.18, 0.24, 0.22, segs=12)
    for cx, cy, cz, r in ((-0.08, 0.04, 0.26, 0.09), (0.09, -0.03, 0.25, 0.09), (0.0, 0.0, 0.33, 0.10), (0.02, 0.09, 0.26, 0.08)):
        b.sphere("coal", (cx, cy, cz), r, subdiv=1)
    b.export("coal.glb")

    # 14. iron_ore.glb — craggy dark ore rock studded with metallic iron nodules
    clear_scene()
    b = PropBuilder(pal())
    b.sphere("ore_rock", (0, 0, 0.19), 0.22, scale=(1.15, 0.95, 0.88), subdiv=1)
    for px, py, pz in ((0.14, 0.08, 0.26), (-0.12, -0.06, 0.28), (0.02, 0.16, 0.18), (-0.06, 0.08, 0.34)):
        b.sphere("steel", (px, py, pz), 0.065, subdiv=1)
    b.export("iron_ore.glb")

    # 15. iron_ingots.glb — 3 stacked forged steel bars
    clear_scene()
    b = PropBuilder(pal())
    for ix, iz in ((-0.11, 0.07), (0.11, 0.07), (0.0, 0.20)):
        b.box("steel", (ix, 0, iz), (0.18, 0.44, 0.12))
    b.export("iron_ingots.glb")

    # 16. gold.glb — 3 gleaming stacked imperial gold bullion bars
    clear_scene()
    b = PropBuilder(pal())
    for ix, iz in ((-0.11, 0.07), (0.11, 0.07), (0.0, 0.20)):
        b.box("gold", (ix, 0, iz), (0.18, 0.44, 0.12))
    b.export("gold.glb")

    # 17. sulfur.glb — vivid yellow crystalline sulfur cluster
    clear_scene()
    b = PropBuilder(pal())
    b.sphere("ore_rock", (0, 0, 0.10), 0.20, scale=(1.1, 1.0, 0.55), subdiv=1)
    for sx, sy, h, rx, ry in ((0, 0, 0.36, 0, 0), (0.12, 0.06, 0.28, 0.2, 0.3), (-0.11, -0.05, 0.26, -0.25, -0.2)):
        b.cyl("sulfur", (sx, sy, 0.14 + h * 0.4), 0.08, 0.01, h, segs=5, rot=(rx, ry, 0))
    b.export("sulfur.glb")

    # 18. tools.glb — crossed blacksmith hammer & iron axe
    clear_scene()
    b = PropBuilder(pal())
    b.cyl("plank", (0, 0, 0.16), 0.032, 0.032, 0.56, segs=8, rot=(math.pi * 0.5, 0, 0.65))
    b.box("iron", (0.16, 0.18, 0.16), (0.10, 0.22, 0.10), rot=(0, 0, 0.65))
    b.cyl("plank", (0, 0, 0.22), 0.032, 0.032, 0.56, segs=8, rot=(math.pi * 0.5, 0, -0.65))
    b.box("steel", (-0.16, 0.18, 0.22), (0.04, 0.18, 0.16), rot=(0, 0, -0.65))
    b.export("tools.glb")

    # 19. weapons.glb — Roman gladius sword over crimson-and-gold shield
    clear_scene()
    b = PropBuilder(pal())
    b.box("crimson", (0, 0, 0.10), (0.38, 0.50, 0.07))
    b.sphere("gold", (0, 0, 0.15), 0.08)
    b.box("steel", (0, 0.05, 0.22), (0.07, 0.56, 0.03), rot=(0, 0, 0.32))
    b.box("gold", (-0.08, -0.18, 0.22), (0.16, 0.05, 0.05), rot=(0, 0, 0.32))
    b.export("weapons.glb")


if __name__ == "__main__":
    print("=== S4WN Art Pipeline (Milestone 7A): Building All 19 3D Resource Wares ===")
    build_all()
    print("=== All 19 3D Resources Complete ===")
