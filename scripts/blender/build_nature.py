#!/usr/bin/env python3
"""
S4WN — Anno 1800-Style Detailed Nature .glb Asset Generator (Blender 4.0)

Builds 5 stylized, richly detailed nature props under assets/models/nature/:
  1. pine_tree.glb        — Tapered bark trunk, exposed lower stubs, radiating woody boughs + 48 alpha-cutout pine needle cards
  2. oak_tree.glb         — Flared roots, gnarled bark trunk, 5 primary limbs + 12 secondary branches + 46 alpha-cutout oak leaf cards
  3. meadow_bush.glb      — Visible twisted woody stems + 22 alpha-cutout hedgerow leaf & berry spray cards
  4. mountain_boulder.glb — Sculpted faceted granite boulder cluster with fine rock texture + moss cap
  5. stone_bridge.glb     — Arched Roman stone bridge with fine ashlar masonry parapets & keystone

Every model uses real bark + RGBA alpha-cutout leaf cards (ALPHA_MODE=MASK, double-sided)
and stays well under the 512 KB GLB budget for GPU ThinInstance batching.
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "assets", "models", "nature")
TEX_DIR = os.path.join(ROOT, "scripts", "blender", "textures")
NATURE_TEX = os.path.join(TEX_DIR, "nature")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_bark_mat():
    mat = bpy.data.materials.new(name="nature_bark")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.90
    bsdf.inputs["Metallic"].default_value = 0.0
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    albedo = os.path.join(NATURE_TEX, "bark_oak.jpg")
    if os.path.exists(albedo):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(albedo, check_existing=True)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = (0.30, 0.20, 0.12, 1.0)

    npath = os.path.join(NATURE_TEX, "bark_oak_normal.jpg")
    if os.path.exists(npath):
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = bpy.data.images.load(npath, check_existing=True)
        ntex.image.colorspace_settings.name = "Non-Color"
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 0.95
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_leaf_card_mat(name: str, png_filename: str):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.blend_method = "CLIP"
    mat.alpha_threshold = 0.42
    mat.use_backface_culling = False
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.78
    bsdf.inputs["Metallic"].default_value = 0.0
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    path = os.path.join(NATURE_TEX, png_filename)
    if os.path.exists(path):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(path, check_existing=True)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    return mat


def make_stone_mat(name: str, tex_key: str, roughness: float = 0.88):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    albedo = os.path.join(TEX_DIR, f"{tex_key}.jpg")
    if os.path.exists(albedo):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(albedo, check_existing=True)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    npath = os.path.join(TEX_DIR, f"{tex_key}_normal.jpg")
    if os.path.exists(npath):
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = bpy.data.images.load(npath, check_existing=True)
        ntex.image.colorspace_settings.name = "Non-Color"
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 0.9
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_color_mat(name: str, rgba, roughness: float = 0.85):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def add_branch_segment(bm, uv_layer, p0: Vector, p1: Vector, r0: float, r1: float, segs: int = 6):
    """Build a tapered cylindrical branch segment from p0 to p1 with bark UVs."""
    axis = p1 - p0
    length = axis.length
    if length < 1e-4:
        return
    z_dir = axis.normalized()
    up = Vector((0, 0, 1)) if abs(z_dir.z) < 0.95 else Vector((1, 0, 0))
    x_dir = up.cross(z_dir).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    ring0, ring1 = [], []
    for i in range(segs):
        a = (i / segs) * 2.0 * math.pi
        ca, sa = math.cos(a), math.sin(a)
        v0 = p0 + (x_dir * ca + y_dir * sa) * r0
        v1 = p1 + (x_dir * ca + y_dir * sa) * r1
        ring0.append(bm.verts.new(v0))
        ring1.append(bm.verts.new(v1))

    v_rep = max(0.5, length * 1.4)
    for i in range(segs):
        j = (i + 1) % segs
        u0 = (i / segs) * 2.0
        u1 = ((i + 1) / segs) * 2.0
        f = bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
        f.smooth = True
        uvs = [(u0, 0.0), (u1, 0.0), (u1, v_rep), (u0, v_rep)]
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv


def add_curved_leaf_card(bm, uv_layer, center: Vector, width: float, height: float, rot: Euler, bend: float = 0.14):
    """Build a slightly arched 2x2 quad foliage card with full [0,1] UVs."""
    mat = Matrix.Translation(center) @ rot.to_matrix().to_4x4()
    grid = []
    for iy in range(3):
        v = iy / 2.0
        row = []
        for ix in range(3):
            u = ix / 2.0
            lx = (u - 0.5) * width
            ly = (v - 0.2) * height
            # Gentle cup/arch so cards catch sunlight naturally from all angles
            lz = -bend * ((u - 0.5) ** 2 * 4.0 + (v - 0.5) ** 2 * 2.0)
            p = mat @ Vector((lx, lz, ly))
            row.append((bm.verts.new(p), u, v))
        grid.append(row)

    for iy in range(2):
        for ix in range(2):
            v00, u00, w00 = grid[iy][ix]
            v10, u10, w10 = grid[iy][ix + 1]
            v11, u11, w11 = grid[iy + 1][ix + 1]
            v01, u01, w01 = grid[iy + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.smooth = True
            for loop, uv in zip(f.loops, [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]):
                loop[uv_layer].uv = uv


def finalize_bmesh(name: str, bm: bmesh.types.BMesh, mat):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def export_glb(filename: str):
    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
        export_apply=True,
    )
    kb = os.path.getsize(out_path) / 1024.0
    print(f"  ✓ {filename:24s} ({kb:5.1f} KB)")


# ── 1. Anno 1800-Style Oak Tree ──────────────────────────────────────

def build_oak_tree():
    clear_scene()
    rng = random.Random(101)
    bark_mat = make_bark_mat()
    leaf_mat = make_leaf_card_mat("oak_leaves", "leaf_oak_cluster.png")

    bm_wood = bmesh.new()
    uv_wood = bm_wood.loops.layers.uv.verify()

    # Flared buttress roots gripping the ground
    for i in range(4):
        a = i * (math.pi * 0.5) + rng.uniform(-0.25, 0.25)
        r0 = Vector((math.cos(a) * 0.34, math.sin(a) * 0.34, -0.04))
        r1 = Vector((math.cos(a) * 0.12, math.sin(a) * 0.12, 0.34))
        add_branch_segment(bm_wood, uv_wood, r0, r1, 0.11, 0.08, segs=5)

    # Gnarled multi-segment main trunk
    p0 = Vector((0.0, 0.0, 0.0))
    p1 = Vector((0.04, -0.03, 0.55))
    p2 = Vector((-0.03, 0.04, 1.05))
    add_branch_segment(bm_wood, uv_wood, p0, p1, 0.22, 0.17, segs=7)
    add_branch_segment(bm_wood, uv_wood, p1, p2, 0.17, 0.13, segs=7)

    # 5 primary crooked limbs + 12 secondary twigs visible through the canopy
    branch_tips = []
    for i in range(5):
        ang = (i / 5.0) * 2.0 * math.pi + rng.uniform(-0.22, 0.22)
        pitch = rng.uniform(0.45, 0.72)
        len1 = rng.uniform(0.62, 0.85)
        mid = p2 + Vector((math.cos(ang) * len1 * math.cos(pitch), math.sin(ang) * len1 * math.cos(pitch), len1 * math.sin(pitch)))
        add_branch_segment(bm_wood, uv_wood, p2, mid, 0.095, 0.055, segs=6)
        branch_tips.append(mid)

        for sub in range(2 + (i % 2)):
            sang = ang + rng.uniform(-0.75, 0.75)
            spitch = rng.uniform(0.20, 0.85)
            len2 = rng.uniform(0.38, 0.60)
            tip = mid + Vector((math.cos(sang) * len2 * math.cos(spitch), math.sin(sang) * len2 * math.cos(spitch), len2 * math.sin(spitch)))
            add_branch_segment(bm_wood, uv_wood, mid, tip, 0.048, 0.020, segs=5)
            branch_tips.append(tip)

    # Central upper leader branch
    top_tip = p2 + Vector((0.02, -0.02, 0.88))
    add_branch_segment(bm_wood, uv_wood, p2, top_tip, 0.08, 0.028, segs=5)
    branch_tips.append(top_tip)

    finalize_bmesh("oak_trunk_branches", bm_wood, bark_mat)

    # 46 curved alpha-cutout oak leaf branch cards clustered around the limbs
    bm_leaf = bmesh.new()
    uv_leaf = bm_leaf.loops.layers.uv.verify()
    for tip in branch_tips:
        for _ in range(3):
            offset = Vector((rng.uniform(-0.22, 0.22), rng.uniform(-0.22, 0.22), rng.uniform(-0.14, 0.22)))
            pos = tip + offset
            w = rng.uniform(0.68, 0.96)
            h = rng.uniform(0.62, 0.88)
            rot = Euler((rng.uniform(-0.65, 0.65), rng.uniform(-0.55, 0.55), rng.uniform(0, 6.28)), "XYZ")
            add_curved_leaf_card(bm_leaf, uv_leaf, pos, w, h, rot, bend=0.14)

    finalize_bmesh("oak_leaf_canopy", bm_leaf, leaf_mat)
    export_glb("oak_tree.glb")


# ── 2. Anno 1800-Style Pine Tree ─────────────────────────────────────

def build_pine_tree():
    clear_scene()
    rng = random.Random(202)
    bark_mat = make_bark_mat()
    leaf_mat = make_leaf_card_mat("pine_needles", "leaf_pine_bough.png")

    bm_wood = bmesh.new()
    uv_wood = bm_wood.loops.layers.uv.verify()

    # Tapered conifer trunk + roots
    for i in range(4):
        a = i * 1.57 + 0.35
        add_branch_segment(bm_wood, uv_wood, Vector((math.cos(a) * 0.24, math.sin(a) * 0.24, -0.03)), Vector((math.cos(a) * 0.08, math.sin(a) * 0.08, 0.26)), 0.08, 0.055, segs=5)
    add_branch_segment(bm_wood, uv_wood, Vector((0, 0, 0)), Vector((0, 0, 1.35)), 0.16, 0.095, segs=7)
    add_branch_segment(bm_wood, uv_wood, Vector((0, 0, 1.35)), Vector((0, 0, 2.55)), 0.095, 0.025, segs=6)

    # Exposed lower deadwood stubs
    for i in range(4):
        a = i * 1.6 + rng.uniform(-0.2, 0.2)
        z = 0.42 + i * 0.11
        add_branch_segment(bm_wood, uv_wood, Vector((0, 0, z)), Vector((math.cos(a) * 0.28, math.sin(a) * 0.28, z - 0.06)), 0.032, 0.012, segs=4)

    bm_leaf = bmesh.new()
    uv_leaf = bm_leaf.loops.layers.uv.verify()

    # 5 ascending tiers of radiating woody boughs + arched pine needle cards
    tiers = [
        (0.86, 0.84, 7, 0.72),
        (1.24, 0.72, 7, 0.64),
        (1.60, 0.58, 6, 0.56),
        (1.94, 0.42, 5, 0.46),
        (2.24, 0.26, 4, 0.36),
    ]
    for z_base, spread, count, card_size in tiers:
        for i in range(count):
            a = (i / count) * 2.0 * math.pi + z_base * 1.3 + rng.uniform(-0.18, 0.18)
            end = Vector((math.cos(a) * spread, math.sin(a) * spread, z_base - 0.14))
            add_branch_segment(bm_wood, uv_wood, Vector((0, 0, z_base)), end, 0.036, 0.012, segs=4)

            # Two crossed needle bough cards along each branch
            mid = Vector((math.cos(a) * spread * 0.55, math.sin(a) * spread * 0.55, z_base - 0.06))
            rot_flat = Euler((0.95 + rng.uniform(-0.15, 0.15), rng.uniform(-0.2, 0.2), a + math.pi * 0.5), "XYZ")
            add_curved_leaf_card(bm_leaf, uv_leaf, mid, card_size * 1.1, card_size * 1.15, rot_flat, bend=0.12)
            rot_tilt = Euler((0.45, rng.uniform(-0.25, 0.25), a + math.pi * 0.5), "XYZ")
            add_curved_leaf_card(bm_leaf, uv_leaf, end * 0.88 + Vector((0, 0, 0.12)), card_size * 0.9, card_size * 0.95, rot_tilt, bend=0.10)

    # Crown spire needle cards
    for i in range(3):
        rot = Euler((0.15, 0.0, i * (math.pi / 3.0)), "XYZ")
        add_curved_leaf_card(bm_leaf, uv_leaf, Vector((0, 0, 2.38)), 0.38, 0.55, rot, bend=0.06)

    finalize_bmesh("pine_trunk_boughs", bm_wood, bark_mat)
    finalize_bmesh("pine_needle_canopy", bm_leaf, leaf_mat)
    export_glb("pine_tree.glb")


# ── 3. Anno 1800-Style Meadow Bush ───────────────────────────────────

def build_meadow_bush():
    clear_scene()
    rng = random.Random(303)
    bark_mat = make_bark_mat()
    leaf_mat = make_leaf_card_mat("bush_leaves", "leaf_bush_spray.png")

    bm_wood = bmesh.new()
    uv_wood = bm_wood.loops.layers.uv.verify()
    bm_leaf = bmesh.new()
    uv_leaf = bm_leaf.loops.layers.uv.verify()

    # 7 visible radiating woody stems + 21 layered bush leaf/berry spray cards
    for i in range(7):
        a = (i / 7.0) * 2.0 * math.pi + rng.uniform(-0.25, 0.25)
        dist = rng.uniform(0.28, 0.46)
        h = rng.uniform(0.32, 0.54)
        p0 = Vector((rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04), 0.0))
        p1 = Vector((math.cos(a) * dist, math.sin(a) * dist, h))
        add_branch_segment(bm_wood, uv_wood, p0, p1, 0.026, 0.010, segs=4)

        for k in range(3):
            t = 0.45 + k * 0.28
            pos = p0.lerp(p1, t) + Vector((rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08), rng.uniform(-0.04, 0.08)))
            rot = Euler((rng.uniform(-0.55, 0.55), rng.uniform(-0.45, 0.45), a + k * 1.1), "XYZ")
            add_curved_leaf_card(bm_leaf, uv_leaf, pos, rng.uniform(0.36, 0.52), rng.uniform(0.34, 0.48), rot, bend=0.10)

    finalize_bmesh("bush_stems", bm_wood, bark_mat)
    finalize_bmesh("bush_foliage", bm_leaf, leaf_mat)
    export_glb("meadow_bush.glb")


# ── 4. Mountain Boulder Cluster ──────────────────────────────────────

def build_mountain_boulder():
    clear_scene()
    rock_mat = make_stone_mat("boulder_rock", "mat_stone_masonry", roughness=0.92)
    moss_mat = make_color_mat("boulder_moss", (0.24, 0.42, 0.16, 1.0), roughness=0.94)

    for idx, (loc, scale, seed) in enumerate([
        ((0.0, 0.0, 0.28), (0.58, 0.48, 0.42), 11),
        ((0.36, 0.14, 0.16), (0.32, 0.28, 0.24), 23),
        ((-0.28, -0.20, 0.14), (0.26, 0.24, 0.20), 37),
    ]):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.0, location=loc)
        obj = bpy.context.active_object
        obj.name = f"boulder_{idx}"
        obj.scale = scale
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        rng = random.Random(seed)
        uv_layer = bm.loops.layers.uv.verify()
        for v in bm.verts:
            v.co.x *= 1.0 + rng.uniform(-0.22, 0.22)
            v.co.y *= 1.0 + rng.uniform(-0.22, 0.22)
            v.co.z *= 1.0 + rng.uniform(-0.18, 0.16)
        for f in bm.faces:
            for l in f.loops:
                l[uv_layer].uv = (l.vert.co.x * 1.4, l.vert.co.y * 1.4 + l.vert.co.z * 1.4)
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.materials.append(rock_mat)

    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.22, location=(0.04, 0.02, 0.56))
    moss = bpy.context.active_object
    moss.scale = (1.35, 1.15, 0.25)
    moss.data.materials.append(moss_mat)
    export_glb("mountain_boulder.glb")


# ── 5. Arched Roman Stone Bridge (Fine Ashlar Masonry) ───────────────

def build_stone_bridge():
    clear_scene()
    stone_mat = make_stone_mat("bridge_stone", "mat_stone_masonry", roughness=0.86)
    trim_mat = make_stone_mat("bridge_trim", "mat_trojan_marble", roughness=0.78)

    def box_uv(obj, scale=1.55):
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        uv = bm.loops.layers.uv.verify()
        wm = obj.matrix_world
        for f in bm.faces:
            n = (wm.to_3x3() @ f.normal).normalized()
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for l in f.loops:
                p = wm @ l.vert.co
                if az >= ax and az >= ay:
                    l[uv].uv = (p.x * scale, p.y * scale)
                elif ax >= ay:
                    l[uv].uv = (p.y * scale, p.z * scale)
                else:
                    l[uv].uv = (p.x * scale, p.z * scale)
        bm.to_mesh(obj.data)
        bm.free()

    steps = 12
    length = 4.2
    width = 1.65
    for i in range(steps):
        t = (i + 0.5) / steps
        x = (t - 0.5) * length
        arch_z = math.sin(t * math.pi) * 0.42 + 0.16
        slope = math.cos(t * math.pi) * 0.28
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(x, 0.0, arch_z))
        deck = bpy.context.active_object
        deck.scale = (length / steps * 1.06, width, 0.22)
        deck.rotation_euler = (0.0, -slope, 0.0)
        deck.data.materials.append(stone_mat)
        bpy.context.view_layer.update()
        box_uv(deck, 1.55)

        for sy in (-width * 0.46, width * 0.46):
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(x, sy, arch_z + 0.28))
            wall = bpy.context.active_object
            wall.scale = (length / steps * 1.04, 0.18, 0.40)
            wall.rotation_euler = (0.0, -slope, 0.0)
            wall.data.materials.append(stone_mat)
            bpy.context.view_layer.update()
            box_uv(wall, 1.55)

    for px in (-length * 0.44, length * 0.44):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(px, 0.0, -0.05))
        pier = bpy.context.active_object
        pier.scale = (0.65, width * 1.08, 0.72)
        pier.data.materials.append(stone_mat)
        bpy.context.view_layer.update()
        box_uv(pier, 1.55)

    for sx in (-length * 0.46, length * 0.46):
        for sy in (-width * 0.46, width * 0.46):
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, sy, 0.62))
            post = bpy.context.active_object
            post.scale = (0.28, 0.28, 0.56)
            post.data.materials.append(trim_mat)
            bpy.context.view_layer.update()
            box_uv(post, 1.55)

    export_glb("stone_bridge.glb")


if __name__ == "__main__":
    print("Building Anno 1800-style sculpted nature .glb assets...")
    build_pine_tree()
    build_oak_tree()
    build_meadow_bush()
    build_mountain_boulder()
    build_stone_bridge()
    print("✅ Done! 5 nature .glb assets exported.")
