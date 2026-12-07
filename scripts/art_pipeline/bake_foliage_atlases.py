#!/usr/bin/env python3
"""
S4WN Art Pipeline (Milestone 2) — Blender 4.0 Cycles 3D-to-Card Botanical Foliage Baker

Models true 3D botanical branches, oak leaves, pine needles, flowering berry sprays,
meadow grass tufts, wildflowers, and woodland ferns in Blender, then renders them
orthographically in Cycles with transparent background to produce crisp, lush,
art-bible-calibrated 512x512 RGBA foliage cards + matching bark/rock textures.

Usage:
  blender --background --python scripts/art_pipeline/bake_foliage_atlases.py
"""

import json
import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BIBLE_PATH = os.path.join(os.path.dirname(__file__), "art_bible.json")
OUT_CARDS = os.path.join(ROOT, "scripts", "art_pipeline", "baked_foliage")
OUT_RUNTIME_FOLIAGE = os.path.join(ROOT, "assets", "textures", "foliage")
os.makedirs(OUT_CARDS, exist_ok=True)
os.makedirs(OUT_RUNTIME_FOLIAGE, exist_ok=True)


def setup_ortho_scene(res: int = 512, ortho_scale: float = 2.2):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 20
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 2
    scene.cycles.transparent_max_bounces = 8
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"

    # Soft sunlit botanical studio world
    world = bpy.data.worlds.new("FoliageWorld")
    scene.world = world
    world.use_nodes = True
    wn = world.node_tree.nodes
    wl = world.node_tree.links
    wn.clear()
    bg = wn.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.72, 0.80, 0.86, 1.0)
    bg.inputs["Strength"].default_value = 0.78
    wout = wn.new("ShaderNodeOutputWorld")
    wl.new(bg.outputs["Background"], wout.inputs["Surface"])

    # Warm overhead sunlight
    sun_d = bpy.data.lights.new("Sun", type="SUN")
    sun_d.energy = 2.8
    sun_d.color = (1.0, 0.96, 0.86)
    sun_d.angle = math.radians(12)
    sun_o = bpy.data.objects.new("Sun", sun_d)
    sun_o.rotation_euler = (math.radians(24), math.radians(-18), math.radians(28))
    scene.collection.objects.link(sun_o)

    # Orthographic top-down camera looking along -Z
    cam_d = bpy.data.cameras.new("OrthoCam")
    cam_d.type = "ORTHO"
    cam_d.ortho_scale = ortho_scale
    cam_o = bpy.data.objects.new("OrthoCam", cam_d)
    cam_o.location = (0.0, 0.0, 4.0)
    cam_o.rotation_euler = (0.0, 0.0, 0.0)
    scene.collection.objects.link(cam_o)
    scene.camera = cam_o
    return scene


def make_mat(name: str, color, roughness: float = 0.68, subsurface: float = 0.15):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        if "Subsurface Weight" in bsdf.inputs:
            bsdf.inputs["Subsurface Weight"].default_value = subsurface
    return mat


def add_tapered_twig(bm, pts, r0, r1, segs=6):
    rings = []
    n = len(pts)
    for i, p in enumerate(pts):
        t = i / max(1, n - 1)
        r = r0 * (1.0 - t) + r1 * t
        tang = (pts[min(n - 1, i + 1)] - pts[max(0, i - 1)]).normalized()
        up = Vector((0, 0, 1)) if abs(tang.z) < 0.9 else Vector((1, 0, 0))
        side = tang.cross(up).normalized()
        up2 = side.cross(tang).normalized()
        ring = []
        for s in range(segs):
            a = math.tau * s / segs
            v = bm.verts.new(p + (side * math.cos(a) + up2 * math.sin(a)) * r)
            ring.append(v)
        rings.append(ring)
    for i in range(len(rings) - 1):
        for s in range(segs):
            s2 = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][s2], rings[i + 1][s2], rings[i + 1][s]))


def add_oak_leaf(bm, origin: Vector, yaw: float, pitch: float, length: float, width: float):
    """Sculpted 3D lobed oak leaf with curved midrib."""
    # Outline profile (u along length 0..1, half-width with oak lobes)
    profile = [
        (0.00, 0.06, 0.00),
        (0.18, 0.34, 0.02),
        (0.30, 0.22, 0.03),
        (0.46, 0.50, 0.04),
        (0.60, 0.32, 0.04),
        (0.76, 0.44, 0.03),
        (0.90, 0.24, 0.01),
        (1.00, 0.02, -0.02),
    ]
    rot = Euler((pitch, 0.0, yaw), "XYZ").to_matrix()
    left_v, mid_v, right_v = [], [], []
    for u, hw, zc in profile:
        y = u * length
        w = hw * width
        pl = origin + rot @ Vector((-w, y, zc * length + 0.04 * w))
        pm = origin + rot @ Vector((0.0, y, zc * length - 0.02 * w))
        pr = origin + rot @ Vector((w, y, zc * length + 0.04 * w))
        left_v.append(bm.verts.new(pl))
        mid_v.append(bm.verts.new(pm))
        right_v.append(bm.verts.new(pr))
    for i in range(len(profile) - 1):
        bm.faces.new((left_v[i], mid_v[i], mid_v[i + 1], left_v[i + 1]))
        bm.faces.new((mid_v[i], right_v[i], right_v[i + 1], mid_v[i + 1]))


def add_needle_blade(bm, origin: Vector, yaw: float, pitch: float, length: float, width: float):
    rot = Euler((pitch, 0.0, yaw), "XYZ").to_matrix()
    v0 = bm.verts.new(origin + rot @ Vector((-width * 0.5, 0.0, 0.0)))
    v1 = bm.verts.new(origin + rot @ Vector((width * 0.5, 0.0, 0.0)))
    v2 = bm.verts.new(origin + rot @ Vector((width * 0.32, length * 0.55, length * 0.06)))
    v3 = bm.verts.new(origin + rot @ Vector((-width * 0.32, length * 0.55, length * 0.06)))
    vt = bm.verts.new(origin + rot @ Vector((0.0, length, length * 0.02)))
    bm.faces.new((v0, v1, v2, v3))
    bm.faces.new((v3, v2, vt))


def build_mesh_obj(name: str, bm, mat):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


# ── 1. Broadleaf Oak Bough Card ───────────────────────────────────────


def bake_oak_bough():
    scene = setup_ortho_scene(512, ortho_scale=2.15)
    rng = random.Random(401)

    m_twig = make_mat("OakTwig", (0.20, 0.13, 0.08), roughness=0.88, subsurface=0.0)
    m_leaf_deep = make_mat("OakLeafDeep", (0.12, 0.27, 0.07), roughness=0.68, subsurface=0.18)
    m_leaf_mid = make_mat("OakLeafMid", (0.20, 0.39, 0.10), roughness=0.64, subsurface=0.22)
    m_leaf_sun = make_mat("OakLeafSun", (0.31, 0.49, 0.13), roughness=0.60, subsurface=0.26)

    bm_t = bmesh.new()
    # Main stem + 4 forked branchlets
    main_pts = [Vector((0.0, -0.92, -0.05)), Vector((0.04, -0.35, -0.02)), Vector((-0.02, 0.25, 0.0)), Vector((0.02, 0.78, 0.02))]
    add_tapered_twig(bm_t, main_pts, 0.042, 0.012)
    branches = [
        [Vector((0.02, -0.45, -0.02)), Vector((-0.42, -0.15, 0.0)), Vector((-0.72, 0.18, 0.02))],
        [Vector((0.03, -0.30, -0.02)), Vector((0.44, -0.02, 0.0)), Vector((0.74, 0.28, 0.02))],
        [Vector((-0.01, 0.12, 0.0)), Vector((-0.38, 0.48, 0.02)), Vector((-0.56, 0.76, 0.03))],
        [Vector((0.0, 0.20, 0.0)), Vector((0.36, 0.54, 0.02)), Vector((0.54, 0.80, 0.03))],
    ]
    for br in branches:
        add_tapered_twig(bm_t, br, 0.025, 0.008)
    build_mesh_obj("OakTwigs", bm_t, m_twig)

    bms = [bmesh.new(), bmesh.new(), bmesh.new()]
    all_chains = [main_pts] + branches
    for chain in all_chains:
        for i in range(len(chain) - 1):
            a, b = chain[i], chain[i + 1]
            for k in range(5):
                t = (k + 0.3) / 5.0
                pos = a.lerp(b, t)
                for side in (-1, 1):
                    ang = math.atan2(b.y - a.y, b.x - a.x) - math.pi * 0.5 + side * rng.uniform(0.55, 1.35)
                    z_off = rng.uniform(-0.04, 0.14)
                    tier = 0 if z_off < 0.02 else (1 if z_off < 0.08 else 2)
                    add_oak_leaf(
                        bms[tier],
                        pos + Vector((rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08), z_off)),
                        ang,
                        rng.uniform(-0.18, 0.18),
                        rng.uniform(0.32, 0.46),
                        rng.uniform(0.24, 0.34),
                    )
    # Extra lush crown clusters at tips
    for _ in range(34):
        r = rng.uniform(0.05, 0.72)
        th = rng.uniform(0, math.tau)
        p = Vector((math.cos(th) * r, math.sin(th) * r * 0.9 + 0.08, rng.uniform(0.02, 0.18)))
        tier = 2 if p.z > 0.11 else (1 if p.z > 0.05 else 0)
        add_oak_leaf(bms[tier], p, rng.uniform(0, math.tau), rng.uniform(-0.2, 0.2), rng.uniform(0.28, 0.42), rng.uniform(0.22, 0.32))

    for bm, mat, nm in zip(bms, [m_leaf_deep, m_leaf_mid, m_leaf_sun], ["OakL0", "OakL1", "OakL2"]):
        build_mesh_obj(nm, bm, mat)

    out = os.path.join(OUT_CARDS, "oak_bough_v2.png")
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print(f"  ✓ Baked {os.path.relpath(out, ROOT)}")


# ── 2. Alpine / Mediterranean Pine Needle Bough Card ──────────────────


def bake_pine_bough():
    scene = setup_ortho_scene(512, ortho_scale=2.15)
    rng = random.Random(409)

    m_twig = make_mat("PineTwig", (0.24, 0.14, 0.08), roughness=0.90, subsurface=0.0)
    m_n_deep = make_mat("PineDeep", (0.06, 0.17, 0.08), roughness=0.72, subsurface=0.12)
    m_n_mid = make_mat("PineMid", (0.10, 0.26, 0.11), roughness=0.68, subsurface=0.16)
    m_n_tip = make_mat("PineTip", (0.17, 0.35, 0.14), roughness=0.62, subsurface=0.20)

    bm_t = bmesh.new()
    stem = [Vector((0, -0.92, -0.04)), Vector((0.02, -0.2, -0.01)), Vector((-0.01, 0.45, 0.0)), Vector((0.0, 0.88, 0.02))]
    add_tapered_twig(bm_t, stem, 0.038, 0.010)
    sub_boughs = [
        [Vector((0, -0.58, -0.02)), Vector((-0.44, -0.22, 0.0)), Vector((-0.78, 0.08, 0.02))],
        [Vector((0, -0.52, -0.02)), Vector((0.46, -0.16, 0.0)), Vector((0.80, 0.14, 0.02))],
        [Vector((0, -0.12, -0.01)), Vector((-0.42, 0.24, 0.01)), Vector((-0.68, 0.50, 0.03))],
        [Vector((0, -0.06, -0.01)), Vector((0.42, 0.30, 0.01)), Vector((0.68, 0.56, 0.03))],
        [Vector((0, 0.32, 0.0)), Vector((-0.28, 0.62, 0.02)), Vector((-0.42, 0.82, 0.03))],
        [Vector((0, 0.36, 0.0)), Vector((0.28, 0.66, 0.02)), Vector((0.42, 0.85, 0.03))],
    ]
    for br in sub_boughs:
        add_tapered_twig(bm_t, br, 0.022, 0.007)
    build_mesh_obj("PineTwigs", bm_t, m_twig)

    bms = [bmesh.new(), bmesh.new(), bmesh.new()]
    for chain in [stem] + sub_boughs:
        for i in range(len(chain) - 1):
            a, b = chain[i], chain[i + 1]
            base_yaw = math.atan2(b.y - a.y, b.x - a.x) - math.pi * 0.5
            for k in range(18):
                t = k / 17.0
                pos = a.lerp(b, t)
                for side in (-1, 1):
                    spread = side * rng.uniform(0.32, 1.18)
                    z_off = rng.uniform(-0.02, 0.12)
                    tier = 2 if (t > 0.72 and i == len(chain) - 2) or z_off > 0.08 else (1 if z_off > 0.03 else 0)
                    add_needle_blade(
                        bms[tier],
                        pos + Vector((0, 0, z_off)),
                        base_yaw + spread,
                        rng.uniform(-0.22, 0.24),
                        rng.uniform(0.17, 0.29),
                        rng.uniform(0.024, 0.038),
                    )
    for bm, mat, nm in zip(bms, [m_n_deep, m_n_mid, m_n_tip], ["PineN0", "PineN1", "PineN2"]):
        build_mesh_obj(nm, bm, mat)

    out = os.path.join(OUT_CARDS, "pine_bough_v2.png")
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print(f"  ✓ Baked {os.path.relpath(out, ROOT)}")


# ── 3. Flowering Hedgerow Berry Bush Spray Card ───────────────────────


def bake_bush_spray():
    scene = setup_ortho_scene(512, ortho_scale=2.0)
    rng = random.Random(419)

    m_twig = make_mat("BushTwig", (0.22, 0.15, 0.09), roughness=0.88, subsurface=0.0)
    m_leaf0 = make_mat("BushL0", (0.11, 0.28, 0.09), roughness=0.62, subsurface=0.18)
    m_leaf1 = make_mat("BushL1", (0.20, 0.42, 0.13), roughness=0.58, subsurface=0.22)
    m_berry = make_mat("BushBerry", (0.72, 0.10, 0.10), roughness=0.28, subsurface=0.10)
    m_blossom = make_mat("BushBlossom", (0.94, 0.89, 0.72), roughness=0.55, subsurface=0.25)

    bm_t = bmesh.new()
    for ang in (-0.65, -0.22, 0.24, 0.68):
        p0 = Vector((0, -0.82, -0.04))
        p1 = Vector((math.sin(ang) * 0.45, -0.15, 0.0))
        p2 = Vector((math.sin(ang) * 0.75, 0.58, 0.04))
        add_tapered_twig(bm_t, [p0, p1, p2], 0.025, 0.008)
    build_mesh_obj("BushTwigs", bm_t, m_twig)

    bm_l0, bm_l1 = bmesh.new(), bmesh.new()
    for _ in range(95):
        r = rng.uniform(0.05, 0.74)
        th = rng.uniform(0, math.tau)
        p = Vector((math.cos(th) * r, math.sin(th) * r * 0.92, rng.uniform(-0.02, 0.14)))
        bm = bm_l1 if p.z > 0.06 else bm_l0
        add_oak_leaf(bm, p, rng.uniform(0, math.tau), rng.uniform(-0.2, 0.2), rng.uniform(0.20, 0.30), rng.uniform(0.18, 0.26))
    build_mesh_obj("BushL0", bm_l0, m_leaf0)
    build_mesh_obj("BushL1", bm_l1, m_leaf1)

    bm_b, bm_f = bmesh.new(), bmesh.new()
    for _ in range(18):
        r = rng.uniform(0.10, 0.62)
        th = rng.uniform(0, math.tau)
        p = Vector((math.cos(th) * r, math.sin(th) * r, 0.18))
        bmesh.ops.create_icosphere(bm_b, subdivisions=2, radius=rng.uniform(0.036, 0.052), matrix=Matrix.Translation(p))
    for _ in range(10):
        r = rng.uniform(0.12, 0.58)
        th = rng.uniform(0, math.tau)
        p = Vector((math.cos(th) * r, math.sin(th) * r, 0.19))
        bmesh.ops.create_icosphere(bm_f, subdivisions=2, radius=rng.uniform(0.045, 0.062), matrix=Matrix.Translation(p))
    build_mesh_obj("Berries", bm_b, m_berry)
    build_mesh_obj("Blossoms", bm_f, m_blossom)

    out = os.path.join(OUT_CARDS, "bush_spray_v2.png")
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print(f"  ✓ Baked {os.path.relpath(out, ROOT)}")


# ── 4. Runtime Ground-Cover Cards (Grass Tuft, Wildflowers, Fern) ─────


def bake_ground_cover_cards():
    # A. Meadow Grass Tuft (front-facing upright clump -> camera along -Y)
    for kind, filename in [
        ("grass", "grass_tuft.png"),
        ("wildflower", "wildflower_clump.png"),
        ("fern", "fern_frond.png"),
    ]:
        scene = setup_ortho_scene(512, ortho_scale=1.95)
        # Side-elevation camera so ground-cover cards stand upright from Y=0 bottom!
        cam = scene.camera
        cam.location = (0.0, -4.0, 0.85)
        cam.rotation_euler = (math.radians(90), 0.0, 0.0)
        rng = random.Random(500 + hash(kind) % 997)

        m_g0 = make_mat("G0", (0.14, 0.30, 0.08), roughness=0.72, subsurface=0.18)
        m_g1 = make_mat("G1", (0.28, 0.49, 0.13), roughness=0.66, subsurface=0.24)
        bm0, bm1 = bmesh.new(), bmesh.new()

        if kind in ("grass", "wildflower"):
            blade_count = 54 if kind == "grass" else 42
            for i in range(blade_count):
                x0 = rng.uniform(-0.55, 0.55)
                lean = x0 * 0.72 + rng.uniform(-0.28, 0.28)
                h = rng.uniform(0.65, 1.45 if kind == "grass" else 1.25)
                w = rng.uniform(0.036, 0.062)
                bm = bm1 if i % 2 == 0 else bm0
                # Curved 3-segment blade standing in XZ plane
                y_d = rng.uniform(-0.18, 0.18)
                pts = [
                    Vector((x0, y_d, 0.0)),
                    Vector((x0 + lean * 0.32, y_d, h * 0.42)),
                    Vector((x0 + lean * 0.74, y_d, h * 0.78)),
                    Vector((x0 + lean, y_d, h)),
                ]
                ws = [w, w * 0.78, w * 0.44, 0.005]
                for s in range(3):
                    pA, pB = pts[s], pts[s + 1]
                    wA, wB = ws[s], ws[s + 1]
                    v0 = bm.verts.new(pA + Vector((-wA, 0, 0)))
                    v1 = bm.verts.new(pA + Vector((wA, 0, 0)))
                    v2 = bm.verts.new(pB + Vector((wB, 0, 0)))
                    v3 = bm.verts.new(pB + Vector((-wB, 0, 0)))
                    bm.faces.new((v0, v1, v2, v3))
            build_mesh_obj("Blades0", bm0, m_g0)
            build_mesh_obj("Blades1", bm1, m_g1)

            if kind == "wildflower":
                m_petal = make_mat("Petal", (0.96, 0.94, 0.86), roughness=0.50, subsurface=0.25)
                m_core = make_mat("Core", (0.92, 0.68, 0.10), roughness=0.48, subsurface=0.15)
                bm_p, bm_c = bmesh.new(), bmesh.new()
                for _ in range(11):
                    fx = rng.uniform(-0.62, 0.62)
                    fz = rng.uniform(0.85, 1.48)
                    fy = rng.uniform(-0.22, -0.05)
                    center = Vector((fx, fy, fz))
                    bmesh.ops.create_icosphere(bm_c, subdivisions=2, radius=0.055, matrix=Matrix.Translation(center))
                    for p_i in range(7):
                        pa = p_i * math.tau / 7.0
                        po = center + Vector((math.cos(pa) * 0.095, 0.02, math.sin(pa) * 0.095))
                        bmesh.ops.create_icosphere(bm_p, subdivisions=1, radius=0.048, matrix=Matrix.Translation(po))
                build_mesh_obj("Petals", bm_p, m_petal)
                build_mesh_obj("Cores", bm_c, m_core)
        else:
            # Woodland Fern Fronds arching gracefully from central crown
            for f_i in range(7):
                arch = (f_i - 3) * 0.24
                h = rng.uniform(1.05, 1.42)
                bm = bm1 if f_i % 2 == 0 else bm0
                for k in range(16):
                    t = (k + 1) / 17.0
                    cx = arch * (t ** 1.3) * 1.15
                    cz = math.sin(t * math.pi * 0.62) * h
                    cy = rng.uniform(-0.12, 0.12)
                    pin_len = (1.0 - abs(t - 0.42) * 1.35) * 0.26
                    if pin_len < 0.04:
                        continue
                    for side in (-1, 1):
                        v0 = bm.verts.new(Vector((cx, cy, cz - 0.024)))
                        v1 = bm.verts.new(Vector((cx, cy, cz + 0.024)))
                        v2 = bm.verts.new(Vector((cx + side * pin_len, cy, cz + 0.045)))
                        bm.faces.new((v0, v1, v2))
            build_mesh_obj("Fern0", bm0, m_g0)
            build_mesh_obj("Fern1", bm1, m_g1)

        out = os.path.join(OUT_RUNTIME_FOLIAGE, filename)
        scene.render.filepath = out
        bpy.ops.render.render(write_still=True)
        print(f"  ✓ Baked {os.path.relpath(out, ROOT)}")


def main():
    print("=== S4WN Art Pipeline (Milestone 2): Baking 3D Botanical Foliage Atlases ===")
    bake_oak_bough()
    bake_pine_bough()
    bake_bush_spray()
    bake_ground_cover_cards()
    print("=== Botanical Atlases Complete ===")


if __name__ == "__main__":
    main()
