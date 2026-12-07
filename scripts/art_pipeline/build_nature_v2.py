#!/usr/bin/env python3
"""
S4WN Art Pipeline (Milestone 2) — Botanical Nature .glb Kit (Blender 4.0)

Builds all 11 hero nature models under assets/models/nature/ using:
  - Cycles-baked 3D botanical foliage atlases (scripts/art_pipeline/baked_foliage/)
  - Hemispherical bent canopy normals for volumetric Anno-1800 / Pagonia crown shading
  - Curved 3D foliage cards (never vanish edge-on at RTS camera angles)
  - Root-flared curved bark trunks, layered angular granite crags with moss caps,
    Roman travertine ruins, and arched voussoir stone bridge
  - Post-export gltf-transform WebP optimization (<= 512 KB budget)

Usage:
  blender --background --python scripts/art_pipeline/build_nature_v2.py
"""

import math
import os
import random
import subprocess
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "assets", "models", "nature")
BAKED_FOLIAGE = os.path.join(ROOT, "scripts", "art_pipeline", "baked_foliage")
LEGACY_NATURE_TEX = os.path.join(ROOT, "scripts", "blender", "textures", "nature")
TERRAIN_TEX = os.path.join(ROOT, "assets", "terrain")
OPTIMIZER = os.path.join(ROOT, "scripts", "art_pipeline", "optimize_glb.mjs")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(name: str, albedo_path: str | None = None, normal_path: str | None = None,
                 base_color=(0.4, 0.35, 0.28, 1.0), roughness: float = 0.86, metallic: float = 0.0,
                 normal_strength: float = 0.9, alpha_clip: bool = False):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    if alpha_clip:
        mat.blend_method = "CLIP"
        mat.alpha_threshold = 0.38
        mat.use_backface_culling = False
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if albedo_path and os.path.exists(albedo_path):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(albedo_path, check_existing=True)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha_clip:
            nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])

    if normal_path and os.path.exists(normal_path):
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = bpy.data.images.load(normal_path, check_existing=True)
        ntex.image.colorspace_settings.name = "Non-Color"
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_bark_mat():
    return make_pbr_mat(
        "Nature_Bark",
        albedo_path=os.path.join(LEGACY_NATURE_TEX, "bark_oak.jpg"),
        normal_path=os.path.join(LEGACY_NATURE_TEX, "bark_oak_normal.jpg"),
        base_color=(0.28, 0.19, 0.12, 1.0),
        roughness=0.90,
        normal_strength=1.0,
    )


def make_granite_mat():
    return make_pbr_mat(
        "Nature_Granite",
        albedo_path=os.path.join(TERRAIN_TEX, "terrain_mountain.png"),
        normal_path=os.path.join(TERRAIN_TEX, "terrain_detail_normal.png"),
        base_color=(0.48, 0.47, 0.44, 1.0),
        roughness=0.86,
        normal_strength=1.05,
    )


def make_moss_mat():
    return make_pbr_mat(
        "Nature_Moss",
        albedo_path=os.path.join(TERRAIN_TEX, "terrain_forest.png"),
        base_color=(0.25, 0.42, 0.16, 1.0),
        roughness=0.92,
    )


def make_foliage_mat(name: str, filename: str, roughness: float = 0.72):
    return make_pbr_mat(
        name,
        albedo_path=os.path.join(BAKED_FOLIAGE, filename),
        roughness=roughness,
        alpha_clip=True,
    )


def add_tube(bm, pts, radii, segs=8, uv_scale=1.0):
    uv_layer = bm.loops.layers.uv.verify()
    rings = []
    n = len(pts)
    cum_len = 0.0
    lens = [0.0]
    for i in range(1, n):
        cum_len += (pts[i] - pts[i - 1]).length
        lens.append(cum_len)

    for i, (p, r) in enumerate(zip(pts, radii)):
        tang = (pts[min(n - 1, i + 1)] - pts[max(0, i - 1)]).normalized()
        ref = Vector((1, 0, 0)) if abs(tang.z) > 0.92 else Vector((0, 0, 1))
        side = tang.cross(ref).normalized()
        up2 = side.cross(tang).normalized()
        ring = []
        for s in range(segs):
            a = math.tau * s / segs
            v = bm.verts.new(p + (side * math.cos(a) + up2 * math.sin(a)) * r)
            ring.append(v)
        rings.append(ring)

    for i in range(n - 1):
        v0, v1 = lens[i] * uv_scale, lens[i + 1] * uv_scale
        for s in range(segs):
            s2 = (s + 1) % segs
            f = bm.faces.new((rings[i][s], rings[i][s2], rings[i + 1][s2], rings[i + 1][s]))
            u0, u1 = s / segs, (s + 1) / segs
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u1, v0)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u0, v1)


def add_curved_card(bm, center: Vector, rot_mat: Matrix, width: float, length: float, arch: float = 0.14):
    """Curved 2x2 botanical foliage card so crowns never vanish edge-on at RTS angles."""
    uv_layer = bm.loops.layers.uv.verify()
    grid = []
    for iy, v_t in enumerate((0.0, 0.5, 1.0)):
        row = []
        for ix, u_t in enumerate((0.0, 0.5, 1.0)):
            lx = (u_t - 0.5) * width
            ly = v_t * length
            # Gentle downward droop along length + soft cup across width
            lz = -arch * length * (v_t - 0.35) ** 2 - arch * width * 0.35 * ((u_t - 0.5) * 2.0) ** 2
            wp = center + rot_mat @ Vector((lx, ly, lz))
            row.append(bm.verts.new(wp))
        grid.append(row)

    for iy in range(2):
        for ix in range(2):
            f = bm.faces.new((grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]))
            u0, u1 = ix * 0.5, (ix + 1) * 0.5
            v0, v1 = iy * 0.5, (iy + 1) * 0.5
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u1, v0)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u0, v1)


def apply_hemispherical_normals(mesh, center: Vector, up_bias: float = 0.42):
    """Transfer smooth outward hemispherical normals onto foliage cards (Anno 1800 / Pagonia secret)."""
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.use_auto_smooth = True
    normals = []
    for v in mesh.vertices:
        d = (v.co - center)
        d.z += up_bias
        if d.length < 1e-5:
            d = Vector((0, 0, 1))
        else:
            d.normalize()
        normals.append(d)
    mesh.normals_split_custom_set_from_vertices(normals)


def finish_mesh(name: str, bm, mat, hemi_center: Vector | None = None, up_bias: float = 0.42):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if hemi_center is not None:
        apply_hemispherical_normals(mesh, hemi_center, up_bias=up_bias)
    else:
        for p in mesh.polygons:
            p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def export_and_optimize(filename: str, max_tex: int = 512):
    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_yup=True,
    )
    subprocess.run(
        ["node", OPTIMIZER, out_path, out_path, f"--max-tex={max_tex}"],
        check=True,
    )


# ── 1. Pine Tree (Tiered Alpine / Mediterranean Conifer) ──────────────


def build_pine_tree():
    clear_scene()
    rng = random.Random(101)
    m_bark = make_bark_mat()
    m_leaf = make_foliage_mat("Pine_Canopy_Mat", "pine_bough_v2.png", roughness=0.74)

    bm_t = bmesh.new()
    # Slightly curved tapered trunk with root flare
    trunk_pts = [
        Vector((0.0, 0.0, -0.08)),
        Vector((0.0, 0.0, 0.12)),
        Vector((0.02, -0.01, 0.85)),
        Vector((0.04, 0.02, 1.75)),
        Vector((0.01, 0.03, 2.65)),
        Vector((0.0, 0.0, 3.30)),
    ]
    trunk_r = [0.22, 0.16, 0.12, 0.085, 0.048, 0.014]
    add_tube(bm_t, trunk_pts, trunk_r, segs=8, uv_scale=1.2)

    # 4 buttress root flares
    for i in range(4):
        a = i * math.tau / 4.0 + rng.uniform(-0.25, 0.25)
        add_tube(
            bm_t,
            [Vector((0, 0, 0.24)), Vector((math.cos(a) * 0.22, math.sin(a) * 0.22, 0.05)), Vector((math.cos(a) * 0.36, math.sin(a) * 0.36, -0.06))],
            [0.09, 0.06, 0.025],
            segs=5,
        )

    # Exposed lower woody stubs + 5 whorls of boughs
    bm_c = bmesh.new()
    tiers = [
        (0.95, 1.05, 8, 0.92, 0.72),
        (1.48, 0.92, 8, 0.84, 0.66),
        (1.98, 0.76, 7, 0.74, 0.58),
        (2.44, 0.56, 6, 0.60, 0.48),
        (2.85, 0.38, 5, 0.46, 0.38),
    ]
    for tz, spread, count, card_len, card_w in tiers:
        for k in range(count):
            az = k * math.tau / count + tz * 1.1 + rng.uniform(-0.18, 0.18)
            base = Vector((0.02, 0.01, tz))
            mid = base + Vector((math.cos(az) * spread * 0.55, math.sin(az) * spread * 0.55, -0.06))
            tip = base + Vector((math.cos(az) * spread * 0.88, math.sin(az) * spread * 0.88, -0.14))
            add_tube(bm_t, [base, mid, tip], [0.036, 0.022, 0.008], segs=4)

            # Outer drooping bough card + angled upper fill card for volumetric depth
            yaw = az - math.pi * 0.5
            rot1 = Euler((rng.uniform(-0.26, -0.12), rng.uniform(-0.14, 0.14), yaw), "XYZ").to_matrix()
            add_curved_card(bm_c, base + Vector((math.cos(az) * 0.14, math.sin(az) * 0.14, 0.02)), rot1, card_w, card_len, arch=0.18)

            rot2 = Euler((rng.uniform(0.08, 0.24), rng.uniform(-0.22, 0.22), yaw + rng.uniform(-0.25, 0.25)), "XYZ").to_matrix()
            add_curved_card(bm_c, mid + Vector((0, 0, 0.10)), rot2, card_w * 0.82, card_len * 0.75, arch=0.14)

    # Crown leader tuft cards
    for k in range(4):
        az = k * math.tau / 4.0 + 0.4
        rot = Euler((0.45, 0.0, az), "XYZ").to_matrix()
        add_curved_card(bm_c, Vector((0, 0, 3.05)), rot, 0.38, 0.52, arch=0.12)

    finish_mesh("Pine_Trunk", bm_t, m_bark)
    finish_mesh("Pine_Canopy", bm_c, m_leaf, hemi_center=Vector((0, 0, 1.85)), up_bias=0.55)
    export_and_optimize("pine_tree.glb")


# ── 2. Gnarled Mediterranean Broadleaf Oak Tree ───────────────────────


def build_oak_tree():
    clear_scene()
    rng = random.Random(107)
    m_bark = make_bark_mat()
    m_leaf = make_foliage_mat("Oak_Canopy_Mat", "oak_bough_v2.png", roughness=0.70)

    bm_t = bmesh.new()
    trunk_pts = [
        Vector((0.0, 0.0, -0.08)),
        Vector((0.0, 0.0, 0.18)),
        Vector((0.05, -0.03, 0.72)),
        Vector((0.02, 0.04, 1.32)),
        Vector((-0.02, 0.02, 1.72)),
    ]
    add_tube(bm_t, trunk_pts, [0.30, 0.21, 0.17, 0.15, 0.11], segs=8, uv_scale=1.1)

    for i in range(5):
        a = i * math.tau / 5.0 + rng.uniform(-0.2, 0.2)
        add_tube(
            bm_t,
            [Vector((0, 0, 0.28)), Vector((math.cos(a) * 0.28, math.sin(a) * 0.28, 0.06)), Vector((math.cos(a) * 0.46, math.sin(a) * 0.46, -0.07))],
            [0.11, 0.07, 0.028],
            segs=5,
        )

    bm_c = bmesh.new()
    # 5 primary gnarled limbs + secondary twigs + volumetric leaf card clusters
    limb_tips = []
    for i in range(5):
        az = i * math.tau / 5.0 + rng.uniform(-0.22, 0.22)
        p0 = Vector((0.0, 0.02, 1.38 + rng.uniform(-0.08, 0.12)))
        p1 = p0 + Vector((math.cos(az) * 0.56, math.sin(az) * 0.56, 0.36 + rng.uniform(-0.05, 0.10)))
        p2 = p1 + Vector((math.cos(az + 0.18) * 0.52, math.sin(az + 0.18) * 0.52, 0.32 + rng.uniform(-0.06, 0.14)))
        add_tube(bm_t, [p0, p1, p2], [0.10, 0.062, 0.025], segs=6)
        limb_tips.append(p1)
        limb_tips.append(p2)
        # Secondary fork
        az2 = az - 0.55
        p3 = p1 + Vector((math.cos(az2) * 0.46, math.sin(az2) * 0.46, 0.38))
        add_tube(bm_t, [p1, p3], [0.052, 0.020], segs=5)
        limb_tips.append(p3)

    # Central crown core
    limb_tips.extend([Vector((0, 0, 2.38)), Vector((0.24, -0.18, 2.52)), Vector((-0.22, 0.22, 2.48))])

    for tip in limb_tips:
        for _ in range(4):
            offset = Vector((rng.uniform(-0.34, 0.34), rng.uniform(-0.34, 0.34), rng.uniform(-0.18, 0.28)))
            pos = tip + offset
            rot = Euler((rng.uniform(-0.42, 0.42), rng.uniform(-0.42, 0.42), rng.uniform(0, math.tau)), "XYZ").to_matrix()
            add_curved_card(bm_c, pos, rot, rng.uniform(0.72, 0.98), rng.uniform(0.76, 1.04), arch=0.20)

    finish_mesh("Oak_Trunk", bm_t, m_bark)
    finish_mesh("Oak_Canopy", bm_c, m_leaf, hemi_center=Vector((0, 0, 1.95)), up_bias=0.50)
    export_and_optimize("oak_tree.glb")


# ── 3. Flowering Hedgerow Meadow Bush ─────────────────────────────────


def build_meadow_bush():
    clear_scene()
    rng = random.Random(113)
    m_bark = make_bark_mat()
    m_leaf = make_foliage_mat("Bush_Foliage_Mat", "bush_spray_v2.png", roughness=0.66)

    bm_t = bmesh.new()
    bm_c = bmesh.new()
    for i in range(6):
        az = i * math.tau / 6.0 + rng.uniform(-0.25, 0.25)
        p0 = Vector((0, 0, -0.02))
        p1 = Vector((math.cos(az) * 0.24, math.sin(az) * 0.24, 0.22))
        p2 = Vector((math.cos(az) * 0.44, math.sin(az) * 0.44, 0.46))
        add_tube(bm_t, [p0, p1, p2], [0.032, 0.020, 0.008], segs=4)
        for k in range(4):
            pos = p1.lerp(p2, k / 3.0) + Vector((rng.uniform(-0.14, 0.14), rng.uniform(-0.14, 0.14), rng.uniform(-0.06, 0.16)))
            rot = Euler((rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), rng.uniform(0, math.tau)), "XYZ").to_matrix()
            add_curved_card(bm_c, pos, rot, rng.uniform(0.42, 0.58), rng.uniform(0.44, 0.60), arch=0.18)

    finish_mesh("Bush_Stems", bm_t, m_bark)
    finish_mesh("Bush_Foliage", bm_c, m_leaf, hemi_center=Vector((0, 0, 0.26)), up_bias=0.45)
    export_and_optimize("meadow_bush.glb")


# ── 4. Layered Angular Alpine Granite Crag Cluster ────────────────────


def build_mountain_boulder():
    clear_scene()
    rng = random.Random(127)
    m_rock = make_granite_mat()
    m_moss = make_moss_mat()

    def make_crag(bm, center: Vector, scale: Vector, seed_off: float):
        ret = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
        verts = ret["verts"]
        for v in verts:
            p = v.co.copy()
            # Stratified angular rock shearing (faceted alpine granite, zero smooth blobs!)
            n1 = math.sin(p.x * 3.7 + seed_off) * math.cos(p.y * 3.1 - seed_off)
            n2 = math.sin(p.z * 5.4 + p.x * 2.2) * 0.14
            # Flatten bottom slightly and bevel sharp ridges
            p.x = p.x * scale.x * (1.0 + 0.22 * n1 + n2)
            p.y = p.y * scale.y * (1.0 - 0.18 * n1 + n2)
            p.z = p.z * scale.z * (1.0 + 0.16 * abs(n1))
            if p.z < -scale.z * 0.35:
                p.z = -scale.z * 0.35 + (p.z + scale.z * 0.35) * 0.25
            v.co = p + center

    bm = bmesh.new()
    make_crag(bm, Vector((0.0, 0.0, 0.42)), Vector((0.78, 0.64, 0.72)), 1.1)
    make_crag(bm, Vector((0.52, -0.26, 0.24)), Vector((0.46, 0.42, 0.44)), 3.7)
    make_crag(bm, Vector((-0.46, 0.28, 0.20)), Vector((0.42, 0.38, 0.36)), 6.2)

    # Box-project UVs for crisp granite strata
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        for l in f.loops:
            co = l.vert.co
            if abs(n.z) > 0.65:
                l[uv_layer].uv = (co.x * 0.65, co.y * 0.65)
            elif abs(n.x) > abs(n.y):
                l[uv_layer].uv = (co.y * 0.65, co.z * 0.65)
            else:
                l[uv_layer].uv = (co.x * 0.65, co.z * 0.65)

    mesh = bpy.data.meshes.new("Granite_Crag")
    bm.to_mesh(mesh)
    bm.free()
    # Flat-shaded faceted rock ledges with crisp silhouette!
    for p in mesh.polygons:
        p.use_smooth = False
    obj = bpy.data.objects.new("Granite_Crag", mesh)
    obj.data.materials.append(m_rock)
    bpy.context.collection.objects.link(obj)

    # Mossy cap cushion nestled on upper shoulder
    bm_m = bmesh.new()
    ret = bmesh.ops.create_icosphere(bm_m, subdivisions=2, radius=0.34)
    for v in ret["verts"]:
        v.co = Vector((v.co.x * 1.1, v.co.y * 0.9, v.co.z * 0.28)) + Vector((-0.06, 0.05, 0.94))
    finish_mesh("Crag_Moss", bm_m, m_moss)
    export_and_optimize("mountain_boulder.glb")


# ── 5. Moss-Draped Fallen Log with Shelf Fungi ────────────────────────


def build_fallen_log():
    clear_scene()
    m_bark = make_bark_mat()
    m_moss = make_moss_mat()
    m_fungi = make_pbr_mat("Shelf_Fungi", base_color=(0.76, 0.56, 0.32, 1.0), roughness=0.72)

    bm = bmesh.new()
    pts = [Vector((-0.82, -0.05, 0.14)), Vector((-0.25, 0.02, 0.16)), Vector((0.35, -0.02, 0.15)), Vector((0.84, 0.06, 0.13))]
    add_tube(bm, pts, [0.18, 0.17, 0.15, 0.13], segs=9, uv_scale=1.2)
    add_tube(bm, [Vector((0.10, 0.0, 0.18)), Vector((0.28, 0.22, 0.34))], [0.065, 0.025], segs=5)
    finish_mesh("Fallen_Log", bm, m_bark)

    bm_m = bmesh.new()
    for cx in (-0.38, 0.12, 0.48):
        ret = bmesh.ops.create_icosphere(bm_m, subdivisions=2, radius=0.16)
        for v in ret["verts"]:
            v.co = Vector((v.co.x * 1.5, v.co.y * 0.85, v.co.z * 0.35)) + Vector((cx, 0.0, 0.30))
    finish_mesh("Log_Moss", bm_m, m_moss)

    bm_f = bmesh.new()
    for pos in [Vector((-0.18, 0.16, 0.22)), Vector((-0.05, 0.17, 0.19)), Vector((0.32, -0.15, 0.21))]:
        ret = bmesh.ops.create_icosphere(bm_f, subdivisions=1, radius=0.075)
        for v in ret["verts"]:
            v.co = Vector((v.co.x * 1.2, v.co.y * 0.9, v.co.z * 0.25)) + pos
    finish_mesh("Log_Fungi", bm_f, m_fungi)
    export_and_optimize("fallen_log.glb")


# ── 6. Woodland Mushroom Ring ─────────────────────────────────────────


def build_mushroom_ring():
    clear_scene()
    rng = random.Random(139)
    m_stem = make_pbr_mat("Mush_Stem", base_color=(0.84, 0.78, 0.66, 1.0), roughness=0.78)
    m_cap = make_pbr_mat("Mush_Cap", base_color=(0.68, 0.16, 0.12, 1.0), roughness=0.52)
    m_moss = make_moss_mat()

    bm_s, bm_c, bm_m = bmesh.new(), bmesh.new(), bmesh.new()
    for i in range(8):
        a = i * math.tau / 8.0 + rng.uniform(-0.2, 0.2)
        r = rng.uniform(0.24, 0.42)
        h = rng.uniform(0.11, 0.22)
        cr = rng.uniform(0.065, 0.11)
        px, py = math.cos(a) * r, math.sin(a) * r
        add_tube(bm_s, [Vector((px, py, 0.0)), Vector((px, py, h))], [cr * 0.32, cr * 0.22], segs=6)
        ret = bmesh.ops.create_icosphere(bm_c, subdivisions=2, radius=cr)
        for v in ret["verts"]:
            z = v.co.z * (0.55 if v.co.z > 0 else 0.18)
            v.co = Vector((v.co.x, v.co.y, z)) + Vector((px, py, h))
    ret = bmesh.ops.create_icosphere(bm_m, subdivisions=2, radius=0.45)
    for v in ret["verts"]:
        v.co = Vector((v.co.x, v.co.y, max(-0.02, v.co.z * 0.08)))
    finish_mesh("Mushroom_Stems", bm_s, m_stem)
    finish_mesh("Mushroom_Caps", bm_c, m_cap)
    finish_mesh("Mushroom_Moss", bm_m, m_moss)
    export_and_optimize("mushroom_ring.glb")


# ── 7. Shoreline Cattail Reeds ────────────────────────────────────────


def build_shore_reeds():
    clear_scene()
    rng = random.Random(149)
    m_stalk = make_pbr_mat("Reed_Stalk", base_color=(0.24, 0.42, 0.16, 1.0), roughness=0.72)
    m_head = make_pbr_mat("Cattail_Head", base_color=(0.28, 0.15, 0.08, 1.0), roughness=0.90)

    bm_s, bm_h = bmesh.new(), bmesh.new()
    for i in range(14):
        a = rng.uniform(0, math.tau)
        r = rng.uniform(0.02, 0.24)
        h = rng.uniform(0.65, 1.18)
        lean = rng.uniform(0.08, 0.26)
        p0 = Vector((math.cos(a) * r, math.sin(a) * r, -0.04))
        p1 = p0 + Vector((math.cos(a) * lean * 0.4, math.sin(a) * lean * 0.4, h * 0.55))
        p2 = p0 + Vector((math.cos(a) * lean, math.sin(a) * lean, h))
        add_tube(bm_s, [p0, p1, p2], [0.018, 0.014, 0.006], segs=4)
        if i < 6:
            c0 = p1.lerp(p2, 0.45)
            c1 = p1.lerp(p2, 0.85)
            add_tube(bm_h, [c0, c1], [0.026, 0.024], segs=6)

    finish_mesh("Reed_Foliage", bm_s, m_stalk)
    finish_mesh("Reed_Heads", bm_h, m_head)
    export_and_optimize("shore_reeds.glb")


# ── 8. Desert Saguaro Cactus ──────────────────────────────────────────


def build_desert_cactus():
    clear_scene()
    m_cac = make_pbr_mat("Cactus_Skin", base_color=(0.24, 0.44, 0.20, 1.0), roughness=0.76)
    m_flw = make_pbr_mat("Cactus_Blossom", base_color=(0.90, 0.72, 0.18, 1.0), roughness=0.55)

    bm = bmesh.new()
    add_tube(bm, [Vector((0, 0, -0.05)), Vector((0, 0, 0.8)), Vector((0, 0, 1.68))], [0.16, 0.15, 0.13], segs=10)
    add_tube(bm, [Vector((0.12, 0, 0.68)), Vector((0.36, 0, 0.72)), Vector((0.38, 0, 1.24))], [0.10, 0.095, 0.085], segs=8)
    add_tube(bm, [Vector((-0.12, 0.04, 0.92)), Vector((-0.34, 0.06, 0.96)), Vector((-0.36, 0.06, 1.38))], [0.09, 0.085, 0.075], segs=8)
    finish_mesh("Cactus_Body", bm, m_cac)

    bm_f = bmesh.new()
    for pos in [Vector((0, 0, 1.72)), Vector((0.38, 0, 1.28)), Vector((-0.36, 0.06, 1.42))]:
        bmesh.ops.create_icosphere(bm_f, subdivisions=1, radius=0.065, matrix=Matrix.Translation(pos))
    finish_mesh("Cactus_Flowers", bm_f, m_flw)
    export_and_optimize("desert_cactus.glb")


# ── 9. Golden Ripened Wheat Patch ─────────────────────────────────────


def build_wheat_patch():
    clear_scene()
    rng = random.Random(163)
    m_stalk = make_pbr_mat("Wheat_Stalk", base_color=(0.74, 0.60, 0.24, 1.0), roughness=0.78)
    m_ear = make_pbr_mat("Wheat_Ear", base_color=(0.86, 0.68, 0.22, 1.0), roughness=0.70)

    bm_s, bm_e = bmesh.new(), bmesh.new()
    for _ in range(28):
        x = rng.uniform(-0.38, 0.38)
        y = rng.uniform(-0.38, 0.38)
        h = rng.uniform(0.55, 0.82)
        dx = rng.uniform(-0.12, 0.12)
        dy = rng.uniform(-0.12, 0.12)
        p0 = Vector((x, y, 0.0))
        p1 = Vector((x + dx * 0.5, y + dy * 0.5, h * 0.65))
        p2 = Vector((x + dx, y + dy, h))
        add_tube(bm_s, [p0, p1, p2], [0.012, 0.010, 0.006], segs=4)
        p3 = p2 + Vector((dx * 0.45, dy * 0.45, -0.06))
        add_tube(bm_e, [p2, p3], [0.022, 0.010], segs=5)
    finish_mesh("Wheat_Foliage", bm_s, m_stalk)
    finish_mesh("Wheat_Ears", bm_e, m_ear)
    export_and_optimize("wheat_patch.glb")


# ── 10. Weathered Roman Travertine Ancient Ruin ───────────────────────


def apply_box_uv(bm, scale: float = 0.65):
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        for l in f.loops:
            co = l.vert.co
            if abs(n.z) > 0.65:
                l[uv_layer].uv = (co.x * scale, co.y * scale)
            elif abs(n.x) > abs(n.y):
                l[uv_layer].uv = (co.y * scale, co.z * scale)
            else:
                l[uv_layer].uv = (co.x * scale, co.z * scale)


def build_ancient_ruin():
    clear_scene()
    m_trav = make_pbr_mat(
        "Roman_Travertine",
        albedo_path=os.path.join(TERRAIN_TEX, "terrain_mountain.png"),
        base_color=(0.76, 0.71, 0.61, 1.0),
        roughness=0.84,
    )
    m_moss = make_moss_mat()

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, 0, 0.10)) @ Matrix.Diagonal((1.4, 1.1, 0.20, 1.0)))
    add_tube(bm, [Vector((-0.32, 0.0, 0.20)), Vector((-0.32, 0.0, 1.52))], [0.19, 0.16], segs=12)
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((-0.32, 0.0, 0.26)) @ Matrix.Diagonal((0.46, 0.46, 0.12, 1.0)))
    add_tube(bm, [Vector((0.38, -0.10, 0.20)), Vector((0.38, -0.10, 0.88))], [0.18, 0.17], segs=12)
    add_tube(bm, [Vector((0.08, 0.34, 0.18)), Vector((0.68, 0.42, 0.18))], [0.16, 0.16], segs=10)
    apply_box_uv(bm, 0.75)
    mesh = bpy.data.meshes.new("Roman_Ruin_Stone")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = False
    obj = bpy.data.objects.new("Roman_Ruin_Stone", mesh)
    obj.data.materials.append(m_trav)
    bpy.context.collection.objects.link(obj)

    bm_m = bmesh.new()
    for pos in [Vector((-0.32, 0.0, 1.54)), Vector((0.38, -0.10, 0.90)), Vector((0.38, 0.38, 0.34))]:
        ret = bmesh.ops.create_icosphere(bm_m, subdivisions=2, radius=0.16)
        for v in ret["verts"]:
            v.co = Vector((v.co.x * 1.1, v.co.y * 1.1, v.co.z * 0.32)) + pos
    finish_mesh("Ruin_Moss", bm_m, m_moss)
    export_and_optimize("ancient_ruin.glb")


# ── 11. Arched Roman Pons Stone Bridge ────────────────────────────────


def build_stone_bridge():
    clear_scene()
    m_stone = make_pbr_mat(
        "Bridge_Stone",
        albedo_path=os.path.join(TERRAIN_TEX, "terrain_mountain.png"),
        base_color=(0.72, 0.68, 0.60, 1.0),
        roughness=0.84,
    )
    m_deck = make_pbr_mat(
        "Bridge_Cobble",
        albedo_path=os.path.join(ROOT, "assets", "textures", "road_cobble.png"),
        base_color=(0.60, 0.57, 0.50, 1.0),
        roughness=0.86,
    )

    bm = bmesh.new()
    # Twin abutments + recessed Roman arch ring + crisp parapet coping walls
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((-1.35, 0, 0.25)) @ Matrix.Diagonal((0.90, 1.55, 0.95, 1.0)))
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((1.35, 0, 0.25)) @ Matrix.Diagonal((0.90, 1.55, 0.95, 1.0)))
    for i in range(9):
        t = (i + 0.5) / 9.0
        ang = math.pi * (1.0 - t)
        ax = math.cos(ang) * 0.95
        az = 0.14 + math.sin(ang) * 0.48
        rot = Matrix.Rotation(-(ang - math.pi * 0.5), 4, "Y")
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((ax, 0, az)) @ rot @ Matrix.Diagonal((0.26, 1.48, 0.20, 1.0)))
    for sy in (-0.68, 0.68):
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, sy, 0.96)) @ Matrix.Diagonal((3.4, 0.16, 0.36, 1.0)))
        for px in (-1.55, 0.0, 1.55):
            bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((px, sy, 1.18)) @ Matrix.Diagonal((0.28, 0.24, 0.12, 1.0)))
    apply_box_uv(bm, 0.60)
    mesh = bpy.data.meshes.new("Bridge_Masonry")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = False
    obj = bpy.data.objects.new("Bridge_Masonry", mesh)
    obj.data.materials.append(m_stone)
    bpy.context.collection.objects.link(obj)

    bm_d = bmesh.new()
    bmesh.ops.create_cube(bm_d, size=1.0, matrix=Matrix.Translation((0, 0, 0.78)) @ Matrix.Diagonal((3.5, 1.24, 0.14, 1.0)))
    apply_box_uv(bm_d, 0.70)
    mesh_d = bpy.data.meshes.new("Bridge_Deck")
    bm_d.to_mesh(mesh_d)
    bm_d.free()
    for p in mesh_d.polygons:
        p.use_smooth = False
    obj_d = bpy.data.objects.new("Bridge_Deck", mesh_d)
    obj_d.data.materials.append(m_deck)
    bpy.context.collection.objects.link(obj_d)
    export_and_optimize("stone_bridge.glb")


def main():
    print("=== S4WN Art Pipeline (Milestone 2): Building Botanical Nature .glb Kit ===")
    build_pine_tree()
    build_oak_tree()
    build_meadow_bush()
    build_mountain_boulder()
    build_fallen_log()
    build_mushroom_ring()
    build_shore_reeds()
    build_desert_cactus()
    build_wheat_patch()
    build_ancient_ruin()
    build_stone_bridge()
    print("=== Botanical Nature .glb Kit Complete ===")


if __name__ == "__main__":
    main()
