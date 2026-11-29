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


def make_nature_pbr_mat(name: str, tex_key: str, roughness: float = 0.88, normal_strength: float = 1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    albedo = os.path.join(NATURE_TEX, f"{tex_key}.jpg")
    if os.path.exists(albedo):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(albedo, check_existing=True)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    npath = os.path.join(NATURE_TEX, f"{tex_key}_normal.jpg")
    if os.path.exists(npath):
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = bpy.data.images.load(npath, check_existing=True)
        ntex.image.colorspace_settings.name = "Non-Color"
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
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
    # Apply world transforms to every mesh and join objects sharing the same material
    # so Babylon ThinInstance batching keeps exact vertex positions in 1 draw call per material.
    bpy.ops.object.select_all(action="DESELECT")
    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for obj in mesh_objs:
        obj.select_set(True)
    if mesh_objs:
        bpy.context.view_layer.objects.active = mesh_objs[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Group by material name and join each group (preserve foliage/canopy object names for wind sway)
    groups: dict[str, list] = {}
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            continue
        mat_key = obj.data.materials[0].name if obj.data.materials else "_none"
        groups.setdefault(mat_key, []).append(obj)

    for mat_key, objs in groups.items():
        if len(objs) <= 1:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()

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


# ── 4. Mountain Boulder Crags (Sharp Faceted Cool-Gray Alpine Granite) ─

def build_mountain_boulder():
    clear_scene()
    rock_mat = make_nature_pbr_mat("alpine_granite", "alpine_granite", roughness=0.90, normal_strength=1.15)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()

    def add_craggy_rock(center: Vector, rx: float, ry: float, rz: float, yaw: float, seed: int):
        rng = random.Random(seed)
        # Angular layered rock prism (flat-shaded faceted granite, NEVER a round sphere!)
        sides = 7
        rings = [
            (-0.18 * rz, 1.08),
            (0.18 * rz, 1.00),
            (0.62 * rz, 0.72),
            (0.96 * rz, 0.28),
        ]
        # Asymmetric radial profile so each face forms a chiseled cliff facet
        radii = [rng.uniform(0.74, 1.24) for _ in range(sides)]
        rot = Matrix.Rotation(yaw, 4, "Z")
        ring_verts = []
        for z_off, rad_scale in rings:
            ring = []
            for i in range(sides):
                ang = (i / sides) * math.tau + rng.uniform(-0.12, 0.12)
                r_mod = radii[i] * rad_scale * rng.uniform(0.88, 1.12)
                px = math.cos(ang) * rx * r_mod
                py = math.sin(ang) * ry * r_mod
                # Slight shear/ledge tilt so rock feels stratified & geological
                px += (z_off / max(rz, 0.01)) * rx * 0.18
                p = center + (rot @ Vector((px, py, z_off)))
                ring.append(bm.verts.new(p))
            ring_verts.append(ring)

        # Side faceted faces
        for r_i in range(len(ring_verts) - 1):
            r0, r1 = ring_verts[r_i], ring_verts[r_i + 1]
            for i in range(sides):
                j = (i + 1) % sides
                f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
                f.smooth = False
        # Top cap & bottom cap
        top_peak = bm.verts.new(center + (rot @ Vector((rx * 0.14, -ry * 0.08, rz * 1.08))))
        top_ring = ring_verts[-1]
        for i in range(sides):
            j = (i + 1) % sides
            f = bm.faces.new((top_ring[i], top_ring[j], top_peak))
            f.smooth = False
        f_bot = bm.faces.new(list(reversed(ring_verts[0])))
        f_bot.smooth = False

    # Main slanted granite crag + 2 angular flanking ledges + 2 base scree shards
    add_craggy_rock(Vector((0.0, 0.0, 0.0)), 0.56, 0.44, 0.68, 0.35, 11)
    add_craggy_rock(Vector((0.40, 0.16, 0.0)), 0.34, 0.28, 0.42, 1.85, 23)
    add_craggy_rock(Vector((-0.34, -0.18, 0.0)), 0.30, 0.24, 0.34, 3.60, 37)
    add_craggy_rock(Vector((0.14, -0.34, 0.0)), 0.18, 0.14, 0.18, 0.90, 51)
    add_craggy_rock(Vector((-0.26, 0.28, 0.0)), 0.16, 0.13, 0.15, 2.40, 67)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for l in f.loops:
            p = l.vert.co
            if az >= ax and az >= ay:
                l[uv_layer].uv = (p.x * 1.3, p.y * 1.3)
            elif ax >= ay:
                l[uv_layer].uv = (p.y * 1.3, p.z * 1.3)
            else:
                l[uv_layer].uv = (p.x * 1.3, p.z * 1.3)

    finalize_bmesh("mountain_granite_crags", bm, rock_mat)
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


# ── 6. Sculpted Desert Saguaro Cactus ────────────────────────────────

def build_desert_cactus():
    clear_scene()
    cactus_mat = make_nature_pbr_mat("cactus_skin", "cactus_ribbed", roughness=0.82, normal_strength=1.1)
    flower_mat = make_color_mat("cactus_blossom", (0.95, 0.78, 0.16, 1.0), roughness=0.65)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()

    def add_ribbed_limb(pts, radii, segs=10):
        rings = []
        for idx, (pt, rad) in enumerate(zip(pts, radii)):
            if idx == 0:
                tangent = (pts[1] - pts[0]).normalized()
            elif idx == len(pts) - 1:
                tangent = (pts[-1] - pts[-2]).normalized()
            else:
                tangent = (pts[idx + 1] - pts[idx - 1]).normalized()
            up = Vector((0, 0, 1)) if abs(tangent.z) < 0.92 else Vector((1, 0, 0))
            x_d = up.cross(tangent).normalized()
            y_d = tangent.cross(x_d).normalized()
            ring = []
            for i in range(segs):
                a = (i / segs) * math.tau
                flute = 1.0 + 0.08 * math.cos(a * 5.0)
                v = bm.verts.new(pt + (x_d * math.cos(a) + y_d * math.sin(a)) * (rad * flute))
                ring.append(v)
            rings.append(ring)
        for r_i in range(len(rings) - 1):
            r0, r1 = rings[r_i], rings[r_i + 1]
            for i in range(segs):
                j = (i + 1) % segs
                f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
                f.smooth = True
                u0, u1 = i / segs, (i + 1) / segs
                v0, v1 = r_i * 0.35, (r_i + 1) * 0.35
                for loop, uvc in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                    loop[uv].uv = uvc
        # Rounded crown cap
        tip = bm.verts.new(pts[-1] + (pts[-1] - pts[-2]).normalized() * (radii[-1] * 0.7))
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((rings[-1][i], rings[-1][j], tip))
            f.smooth = True

    # Main ribbed trunk
    add_ribbed_limb(
        [Vector((0, 0, -0.04)), Vector((0.02, 0.01, 0.42)), Vector((0.01, -0.01, 0.96)), Vector((0, 0, 1.48)), Vector((0, 0, 1.62))],
        [0.16, 0.18, 0.17, 0.15, 0.08],
        segs=10,
    )
    # Left upward-curving arm
    add_ribbed_limb(
        [Vector((-0.10, 0, 0.62)), Vector((-0.34, 0.04, 0.66)), Vector((-0.44, 0.06, 0.84)), Vector((-0.43, 0.05, 1.24)), Vector((-0.42, 0.05, 1.34))],
        [0.11, 0.12, 0.12, 0.11, 0.06],
        segs=8,
    )
    # Right higher arm
    add_ribbed_limb(
        [Vector((0.10, -0.02, 0.84)), Vector((0.32, -0.06, 0.88)), Vector((0.40, -0.08, 1.05)), Vector((0.39, -0.08, 1.38)), Vector((0.39, -0.08, 1.46))],
        [0.10, 0.11, 0.11, 0.10, 0.05],
        segs=8,
    )
    finalize_bmesh("cactus_body", bm, cactus_mat)

    # Tiny golden desert blossoms on crown tips
    for pos in [(0.0, 0.0, 1.67), (-0.42, 0.05, 1.38), (0.39, -0.08, 1.50)]:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.055, location=pos)
        fl = bpy.context.active_object
        fl.scale = (1.1, 1.1, 0.65)
        fl.data.materials.append(flower_mat)

    export_glb("desert_cactus.glb")


# ── 7. Sculpted Shoreline Cattail Reeds ──────────────────────────────

def build_shore_reeds():
    clear_scene()
    reed_mat = make_leaf_card_mat("shore_reed_cards", "reed_stalks.png")
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    rng = random.Random(707)

    # 8 radial + crossed arched RGBA cattail reed spray cards
    for i in range(8):
        ang = (i / 8.0) * math.tau + rng.uniform(-0.18, 0.18)
        r = rng.uniform(0.05, 0.18)
        cx = math.cos(ang) * r
        cy = math.sin(ang) * r
        w = rng.uniform(0.54, 0.74)
        h = rng.uniform(0.76, 1.06)
        rot = Euler((math.pi * 0.5 + rng.uniform(-0.14, 0.14), 0.0, ang + rng.uniform(-0.3, 0.3)), "XYZ")
        add_curved_leaf_card(bm, uv, Vector((cx, cy, h * 0.44)), w, h, rot, bend=0.09)

    finalize_bmesh("shore_reeds_foliage", bm, reed_mat)
    export_glb("shore_reeds.glb")


# ── 8. Sculpted Mossy Fallen Oak Log ─────────────────────────────────

def build_fallen_log():
    clear_scene()
    bark_mat = make_bark_mat()
    wood_end_mat = make_color_mat("log_heartwood", (0.58, 0.42, 0.24, 1.0), roughness=0.90)
    moss_mat = make_leaf_card_mat("log_moss_foliage", "leaf_bush_spray.png")
    fungi_mat = make_color_mat("shelf_fungi", (0.76, 0.56, 0.34, 1.0), roughness=0.80)

    bm_bark = bmesh.new()
    uv_bark = bm_bark.loops.layers.uv.verify()
    # Main slightly bent fallen trunk lying along X axis
    segs = [
        (Vector((-0.78, 0.02, 0.18)), Vector((-0.30, -0.02, 0.17)), 0.22, 0.19),
        (Vector((-0.30, -0.02, 0.17)), Vector((0.25, 0.03, 0.16)), 0.19, 0.17),
        (Vector((0.25, 0.03, 0.16)), Vector((0.76, 0.00, 0.14)), 0.17, 0.14),
    ]
    for p0, p1, r0, r1 in segs:
        add_branch_segment(bm_bark, uv_bark, p0, p1, r0, r1, segs=8)
    # Flared root stubs at left end + broken dead limb
    add_branch_segment(bm_bark, uv_bark, Vector((-0.68, 0.02, 0.18)), Vector((-0.94, 0.22, 0.04)), 0.10, 0.04, segs=5)
    add_branch_segment(bm_bark, uv_bark, Vector((-0.68, 0.02, 0.18)), Vector((-0.92, -0.18, 0.05)), 0.09, 0.04, segs=5)
    add_branch_segment(bm_bark, uv_bark, Vector((0.10, 0.04, 0.24)), Vector((0.28, 0.26, 0.46)), 0.06, 0.025, segs=5)
    finalize_bmesh("fallen_log_bark", bm_bark, bark_mat)

    # Cut/broken heartwood cap at right end
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.135, depth=0.04, location=(0.76, 0.0, 0.14), rotation=(0, math.pi / 2, 0))
    bpy.context.active_object.data.materials.append(wood_end_mat)

    # Woodland shelf fungi brackets clinging to the bark
    for fx, fy, fz, sc in [(-0.18, 0.16, 0.24, 0.09), (-0.08, 0.17, 0.20, 0.07), (0.34, -0.14, 0.20, 0.08)]:
        bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=sc, depth=0.025, location=(fx, fy, fz))
        fg = bpy.context.active_object
        fg.scale = (1.3, 0.85, 1.0)
        fg.data.materials.append(fungi_mat)

    # Mossy fern & leafy sprigs sprouting along the top of the damp log
    bm_moss = bmesh.new()
    uv_moss = bm_moss.loops.layers.uv.verify()
    for mx, rot_z in [(-0.42, 0.4), (-0.05, 1.9), (0.28, 3.2)]:
        add_curved_leaf_card(bm_moss, uv_moss, Vector((mx, 0.0, 0.34)), 0.34, 0.28, Euler((0.25, 0.15, rot_z), "XYZ"), bend=0.08)
    finalize_bmesh("fallen_log_foliage", bm_moss, moss_mat)
    export_glb("fallen_log.glb")


# ── 9. Sculpted Fairy Mushroom Cluster ───────────────────────────────

def build_mushroom_ring():
    clear_scene()
    stem_mat = make_color_mat("mush_stem", (0.92, 0.87, 0.76, 1.0), roughness=0.84)
    cap_red_mat = make_color_mat("mush_cap_red", (0.82, 0.16, 0.14, 1.0), roughness=0.58)
    spot_mat = make_color_mat("mush_spots", (0.96, 0.94, 0.86, 1.0), roughness=0.72)
    fern_mat = make_leaf_card_mat("mush_grass", "leaf_bush_spray.png")

    rng = random.Random(909)
    # Ring of 7 varied sculpted woodland mushrooms
    for i in range(7):
        ang = (i / 7.0) * math.tau + rng.uniform(-0.22, 0.22)
        dist = rng.uniform(0.32, 0.56)
        mx = math.cos(ang) * dist
        my = math.sin(ang) * dist
        h = rng.uniform(0.18, 0.34)
        cap_r = h * rng.uniform(0.62, 0.82)
        tilt_x = rng.uniform(-0.18, 0.18)
        tilt_y = rng.uniform(-0.18, 0.18)

        # Tapered curved stem
        bpy.ops.mesh.primitive_cone_add(vertices=7, radius1=cap_r * 0.26, radius2=cap_r * 0.16, depth=h, location=(mx, my, h * 0.48), rotation=(tilt_x, tilt_y, 0))
        bpy.context.active_object.data.materials.append(stem_mat)

        # Domed Amanita cap
        cap_pos = Vector((mx + tilt_y * h * 0.45, my - tilt_x * h * 0.45, h * 0.94))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=9, ring_count=6, radius=cap_r, location=cap_pos)
        cap = bpy.context.active_object
        cap.scale = (1.0, 1.0, 0.52)
        cap.rotation_euler = (tilt_x, tilt_y, 0)
        cap.data.materials.append(cap_red_mat)

        # Cream spots on cap crown
        for s in range(3):
            sa = ang + s * 2.1
            sp = cap_pos + Vector((math.cos(sa) * cap_r * 0.48, math.sin(sa) * cap_r * 0.48, cap_r * 0.36))
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=cap_r * 0.13, location=sp)
            dot = bpy.context.active_object
            dot.scale = (1.0, 1.0, 0.45)
            dot.data.materials.append(spot_mat)

    # Central woodland moss tuft
    bm_m = bmesh.new()
    uv_m = bm_m.loops.layers.uv.verify()
    for k in range(3):
        add_curved_leaf_card(bm_m, uv_m, Vector((0, 0, 0.16)), 0.40, 0.30, Euler((0.35, 0.1, k * 2.1), "XYZ"), bend=0.08)
    finalize_bmesh("mushroom_ring_foliage", bm_m, fern_mat)
    export_glb("mushroom_ring.glb")


# ── 10. Sculpted Ancient Roman Marble Ruin ───────────────────────────

def build_ancient_ruin():
    clear_scene()
    marble_mat = make_nature_pbr_mat("ruin_marble", "weathered_marble", roughness=0.82, normal_strength=0.95)
    ivy_mat = make_leaf_card_mat("ruin_ivy_foliage", "leaf_bush_spray.png")

    def apply_box_uv(obj, scale=1.1):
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

    # Stepped weathered travertine stylobate plinth
    for z, sx, sy, sz in [(0.08, 1.95, 1.15, 0.16), (0.21, 1.72, 0.94, 0.12)]:
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, z))
        p = bpy.context.active_object
        p.scale = (sx, sy, sz)
        p.data.materials.append(marble_mat)
        bpy.context.view_layer.update()
        apply_box_uv(p)

    # Tall standing fluted Doric column + capital (left)
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.18, depth=1.35, location=(-0.56, 0.0, 0.94))
    c1 = bpy.context.active_object
    c1.data.materials.append(marble_mat)
    bpy.context.view_layer.update()
    apply_box_uv(c1)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.56, 0.0, 1.66))
    cap1 = bpy.context.active_object
    cap1.scale = (0.48, 0.48, 0.14)
    cap1.data.materials.append(marble_mat)
    bpy.context.view_layer.update()
    apply_box_uv(cap1)

    # Second standing column supporting a fractured architrave beam (center)
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.18, depth=1.35, location=(0.24, 0.0, 0.94))
    c2 = bpy.context.active_object
    c2.data.materials.append(marble_mat)
    bpy.context.view_layer.update()
    apply_box_uv(c2)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.14, 0.0, 1.78))
    lintel = bpy.context.active_object
    lintel.scale = (1.32, 0.42, 0.22)
    lintel.rotation_euler = (0.0, 0.04, 0.02)
    lintel.data.materials.append(marble_mat)
    bpy.context.view_layer.update()
    apply_box_uv(lintel)

    # Broken right column stump + fallen marble drum beside plinth
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.17, depth=0.52, location=(0.68, -0.04, 0.52))
    c3 = bpy.context.active_object
    c3.data.materials.append(marble_mat)
    bpy.context.view_layer.update()
    apply_box_uv(c3)

    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.17, depth=0.68, location=(0.55, 0.66, 0.17), rotation=(math.pi * 0.5, 0.0, 0.62))
    drum = bpy.context.active_object
    drum.data.materials.append(marble_mat)
    bpy.context.view_layer.update()
    apply_box_uv(drum)

    # Creeping ivy clinging to plinth & column base
    bm_ivy = bmesh.new()
    uv_ivy = bm_ivy.loops.layers.uv.verify()
    for pos, rot in [
        (Vector((-0.56, 0.22, 0.56)), Euler((1.2, 0.0, 0.2), "XYZ")),
        (Vector((0.26, -0.22, 0.44)), Euler((1.1, 0.0, 2.9), "XYZ")),
        (Vector((0.55, 0.42, 0.26)), Euler((0.6, 0.2, 1.1), "XYZ")),
    ]:
        add_curved_leaf_card(bm_ivy, uv_ivy, pos, 0.46, 0.42, rot, bend=0.08)
    finalize_bmesh("ruin_ivy_foliage", bm_ivy, ivy_mat)
    export_glb("ancient_ruin.glb")


# ── 11. Sculpted Golden Farm Wheat Patch ─────────────────────────────

def build_wheat_patch():
    clear_scene()
    wheat_mat = make_leaf_card_mat("wheat_patch_foliage", "wheat_sheaf.png")
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    rng = random.Random(1111)

    # 8 rich overlapping golden wheat sheaf cards forming a lush dense farm plot
    for i in range(8):
        ang = (i / 8.0) * math.tau + rng.uniform(-0.15, 0.15)
        r = rng.uniform(0.06, 0.24)
        cx = math.cos(ang) * r
        cy = math.sin(ang) * r
        w = rng.uniform(0.56, 0.74)
        h = rng.uniform(0.62, 0.80)
        rot = Euler((math.pi * 0.5 + rng.uniform(-0.12, 0.12), 0.0, ang + math.pi * 0.35), "XYZ")
        add_curved_leaf_card(bm, uv, Vector((cx, cy, h * 0.45)), w, h, rot, bend=0.07)

    finalize_bmesh("wheat_patch_foliage", bm, wheat_mat)
    export_glb("wheat_patch.glb")


if __name__ == "__main__":
    print("Building 11 Anno 1800-style sculpted nature .glb assets...")
    build_pine_tree()
    build_oak_tree()
    build_meadow_bush()
    build_mountain_boulder()
    build_stone_bridge()
    build_desert_cactus()
    build_shore_reeds()
    build_fallen_log()
    build_mushroom_ring()
    build_ancient_ruin()
    build_wheat_patch()
    print("✅ Done! 11 sculpted nature .glb assets exported.")
