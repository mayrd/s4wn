#!/usr/bin/env python3
"""
S4WN v2 — Anno 1800 Sculpted Tall Ships & Living City Props (Blender 4.0)

Generates 7 painterly binary glTF (.glb) models:
  assets/models/ships/:
    1. cargo_ship.glb      — Curved oak merchant caravel with stern castle, stowed cargo & billowing sail
    2. warship.glb         — Twin-masted war galleon with gilded bowsprit, bronze cannons & war-striped sails
    3. ferry_ship.glb      — Wide troop-transport barge with bulwarks, rudder & lateen sail
  assets/models/props/:
    4. market_stall.glb    — Striped medieval cloth-awning market booth with wooden counter & wares
    5. barrel_cart.glb     — Spoked-wheel timber handcart loaded with banded oak casks & grain sacks
    6. street_lantern.glb  — Wrought-iron cobblestone lamppost with warm amber lantern housing
    7. timber_fence.glb    — Rustic split-rail wooden fence with stone planter & blooming flowers

All models bake transforms & join by material for 1-draw-call ThinInstance batching (< 200 KB each).
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHIPS_DIR = os.path.join(ROOT, "assets", "models", "ships")
PROPS_DIR = os.path.join(ROOT, "assets", "models", "props")
TEX_DIR = os.path.join(ROOT, "scripts", "blender", "textures")
os.makedirs(SHIPS_DIR, exist_ok=True)
os.makedirs(PROPS_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(name: str, rgba, roughness: float = 0.78, metallic: float = 0.0, tex_key: str | None = None, emission=None):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = 1.6
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if tex_key:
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
            nmap.inputs["Strength"].default_value = 0.75
            nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def apply_box_uv(obj, scale=1.4):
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


def add_box(loc, scale, mat, rot=(0, 0, 0), uv_scale=1.4):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.scale = scale
    obj.data.materials.append(mat)
    bpy.context.view_layer.update()
    apply_box_uv(obj, uv_scale)
    return obj


def add_cyl(loc, radius, depth, mat, verts=10, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.data.materials.append(mat)
    bpy.context.view_layer.update()
    apply_box_uv(obj, 1.4)
    return obj


def build_curved_hull(name: str, length: float, beam: float, depth: float, mat):
    """Sculpt a sleek curved timber ship hull with tapered bow (+Y in Blender -> +Z in glTF) & stern."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    stations = 7
    rings = []
    for i in range(stations):
        t = i / (stations - 1)  # 0 = stern, 1 = bow
        y = (t - 0.5) * length
        # Boat beam curve: fuller amidships, graceful pointed bow, squared stern
        if t > 0.62:
            s = 1.0 - ((t - 0.62) / 0.38) ** 1.65
            half_w = beam * 0.5 * max(0.05, s)
        elif t < 0.22:
            s = 0.68 + 0.32 * (t / 0.22)
            half_w = beam * 0.5 * s
        else:
            half_w = beam * 0.5

        sheer = 0.14 * ((t - 0.45) * 2.0) ** 2
        keel_z = -depth * 0.42 + (0.20 if t > 0.85 else 0.0)
        deck_z = depth * 0.58 + sheer
        bilge_z = -depth * 0.12 + sheer * 0.3

        pts = [
            Vector((0.0, y, keel_z)),
            Vector((half_w * 0.78, y, bilge_z)),
            Vector((half_w, y, deck_z)),
            Vector((half_w * 0.88, y, deck_z + 0.08)),
            Vector((-half_w * 0.88, y, deck_z + 0.08)),
            Vector((-half_w, y, deck_z)),
            Vector((-half_w * 0.78, y, bilge_z)),
        ]
        rings.append([bm.verts.new(p) for p in pts])

    n_pts = len(rings[0])
    for i in range(stations - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(n_pts):
            k2 = (k + 1) % n_pts
            f = bm.faces.new((r0[k], r0[k2], r1[k2], r1[k]))
            f.smooth = True
    # Cap stern & bow
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        for l in f.loops:
            p = l.vert.co
            l[uv].uv = (p.y * 0.85, p.z * 1.1 + p.x * 0.5)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def build_billowing_sail(name: str, center: Vector, width: float, height: float, belly: float, mat):
    """Build a wind-filled curved square canvas sail."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    nx, nz = 6, 5
    grid = []
    for iz in range(nz + 1):
        v = iz / nz
        row = []
        for ix in range(nx + 1):
            u = ix / nx
            x = (u - 0.5) * width * (1.0 - 0.08 * v)
            z = (v - 0.5) * height
            # Parabolic wind belly pushing forward (+Y in Blender)
            y = math.sin(v * math.pi) * (0.65 + 0.35 * math.sin(u * math.pi)) * belly
            row.append((bm.verts.new(center + Vector((x, y, z))), u, v))
        grid.append(row)
    for iz in range(nz):
        for ix in range(nx):
            v00, u00, w00 = grid[iz][ix]
            v10, u10, w10 = grid[iz][ix + 1]
            v11, u11, w11 = grid[iz + 1][ix + 1]
            v01, u01, w01 = grid[iz + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.smooth = True
            for l, uvc in zip(f.loops, [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]):
                l[uv].uv = uvc
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mat.use_backface_culling = False
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def export_glb(out_dir: str, filename: str):
    bpy.ops.object.select_all(action="DESELECT")
    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for obj in mesh_objs:
        obj.select_set(True)
    if mesh_objs:
        bpy.context.view_layer.objects.active = mesh_objs[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    groups: dict[str, list] = {}
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            continue
        key = obj.data.materials[0].name if obj.data.materials else "_none"
        groups.setdefault(key, []).append(obj)

    for objs in groups.values():
        if len(objs) <= 1:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()

    out_path = os.path.join(out_dir, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
        export_apply=True,
    )
    kb = os.path.getsize(out_path) / 1024.0
    print(f"  ✓ {filename:22s} ({kb:5.1f} KB)")


# ── 1. Merchant Cargo Ship (Caravel) ─────────────────────────────────

def build_cargo_ship():
    clear_scene()
    hull_mat = make_pbr_mat("ship_oak_hull", (0.42, 0.25, 0.13, 1.0), roughness=0.84, tex_key="mat_wood_timber")
    trim_mat = make_pbr_mat("ship_dark_trim", (0.24, 0.14, 0.08, 1.0), roughness=0.82)
    sail_mat = make_pbr_mat("ship_canvas_sail", (0.95, 0.91, 0.81, 1.0), roughness=0.88)
    banner_mat = make_pbr_mat("ship_crimson_pennant", (0.76, 0.15, 0.14, 1.0), roughness=0.72)
    crate_mat = make_pbr_mat("ship_cargo_crates", (0.62, 0.44, 0.22, 1.0), roughness=0.86)

    build_curved_hull("cargo_hull", length=2.45, beam=0.96, depth=0.58, mat=hull_mat)
    # Raised stern castle cabin + railings
    add_box((0, -0.74, 0.56), (0.76, 0.72, 0.36), trim_mat)
    add_box((0, -0.74, 0.77), (0.82, 0.78, 0.06), hull_mat)
    # Bowsprit spar
    add_cyl((0, 1.38, 0.54), 0.036, 0.82, trim_mat, verts=7, rot=(-1.12, 0, 0))
    # Main mast, yardarm & crow's nest
    add_cyl((0, 0.08, 1.24), 0.052, 2.05, trim_mat, verts=8)
    add_cyl((0, 0.12, 1.72), 0.032, 1.32, trim_mat, verts=7, rot=(0, math.pi * 0.5, 0))
    add_cyl((0, 0.12, 0.88), 0.028, 1.18, trim_mat, verts=7, rot=(0, math.pi * 0.5, 0))
    add_cyl((0, 0.08, 1.94), 0.15, 0.16, trim_mat, verts=8)
    # Billowing canvas square sail
    build_billowing_sail("cargo_sail", Vector((0, 0.15, 1.30)), width=1.18, height=0.92, belly=0.28, mat=sail_mat)
    # Fluttering crimson masthead pennant
    add_box((0, -0.22, 2.22), (0.04, 0.56, 0.14), banner_mat)
    # Stowed cargo crates & oak barrels on main deck
    add_box((-0.18, 0.42, 0.46), (0.24, 0.24, 0.22), crate_mat)
    add_box((0.18, 0.38, 0.46), (0.22, 0.26, 0.22), crate_mat)
    add_cyl((0.14, -0.18, 0.46), 0.11, 0.24, hull_mat, verts=8)
    add_cyl((-0.16, -0.15, 0.46), 0.11, 0.24, hull_mat, verts=8)

    export_glb(SHIPS_DIR, "cargo_ship.glb")


# ── 2. Twin-Masted War Galleon ───────────────────────────────────────

def build_warship():
    clear_scene()
    hull_mat = make_pbr_mat("warship_hull", (0.28, 0.17, 0.10, 1.0), roughness=0.80, tex_key="mat_wood_timber")
    gold_mat = make_pbr_mat("warship_gold", (0.86, 0.68, 0.22, 1.0), roughness=0.32, metallic=0.82)
    bronze_mat = make_pbr_mat("warship_bronze", (0.28, 0.26, 0.24, 1.0), roughness=0.38, metallic=0.78)
    sail_mat = make_pbr_mat("warship_sail", (0.94, 0.90, 0.82, 1.0), roughness=0.86)
    crimson_mat = make_pbr_mat("warship_crimson", (0.78, 0.12, 0.12, 1.0), roughness=0.68)

    build_curved_hull("warship_hull", length=2.95, beam=1.12, depth=0.66, mat=hull_mat)
    # Stern admiral quarters & gilded trim
    add_box((0, -0.98, 0.66), (0.88, 0.82, 0.44), hull_mat)
    add_box((0, -0.98, 0.90), (0.94, 0.88, 0.08), gold_mat)
    # Forecastle deck & gilded ram bowsprit
    add_box((0, 0.96, 0.56), (0.64, 0.56, 0.24), hull_mat)
    add_cyl((0, 1.68, 0.56), 0.045, 0.98, gold_mat, verts=8, rot=(-1.18, 0, 0))
    # 6 broadside bronze cannons + shields along gunwales
    for sy in (-0.32, 0.12, 0.54):
        for sx in (-0.56, 0.56):
            add_cyl((sx, sy, 0.36), 0.048, 0.28, bronze_mat, verts=7, rot=(0, math.pi * 0.5, 0))
            add_cyl((sx * 0.96, sy + 0.18, 0.54), 0.11, 0.04, crimson_mat, verts=8, rot=(0, math.pi * 0.5, 0))

    # Main mast & foremast + twin billowing sails + red cross bands
    for my, mh, sw, sh, belly in [(0.18, 2.35, 1.38, 1.02, 0.32), (-0.65, 1.92, 1.02, 0.78, 0.24)]:
        add_cyl((0, my, mh * 0.52 + 0.20), 0.055, mh, hull_mat, verts=8)
        add_cyl((0, my + 0.04, mh * 0.78), 0.032, sw * 1.12, hull_mat, verts=7, rot=(0, math.pi * 0.5, 0))
        build_billowing_sail(f"ws_sail_{my}", Vector((0, my + 0.07, mh * 0.58)), sw, sh, belly, sail_mat)
        # War stripe across sail belly
        build_billowing_sail(f"ws_stripe_{my}", Vector((0, my + 0.09, mh * 0.58)), sw * 0.96, sh * 0.22, belly + 0.02, crimson_mat)
        add_box((0, my - 0.24, mh + 0.24), (0.04, 0.54, 0.14), crimson_mat)

    export_glb(SHIPS_DIR, "warship.glb")


# ── 3. Troop Ferry Transport Barge ───────────────────────────────────

def build_ferry_ship():
    clear_scene()
    hull_mat = make_pbr_mat("ferry_hull", (0.48, 0.32, 0.18, 1.0), roughness=0.86, tex_key="mat_wood_timber")
    trim_mat = make_pbr_mat("ferry_trim", (0.30, 0.19, 0.10, 1.0), roughness=0.84)
    sail_mat = make_pbr_mat("ferry_sail", (0.92, 0.86, 0.72, 1.0), roughness=0.88)
    blue_mat = make_pbr_mat("ferry_banner", (0.18, 0.44, 0.76, 1.0), roughness=0.72)

    build_curved_hull("ferry_hull", length=2.25, beam=1.18, depth=0.46, mat=hull_mat)
    # Wide flat troop deck + sturdy side benches & boarding ramp
    add_box((0, 0.0, 0.34), (0.94, 1.56, 0.08), trim_mat)
    for sx in (-0.44, 0.44):
        add_box((sx, 0.0, 0.44), (0.14, 1.32, 0.12), hull_mat)
    # Mast + billowing transport sail
    add_cyl((0, -0.18, 1.08), 0.048, 1.72, trim_mat, verts=8)
    add_cyl((0, -0.14, 1.48), 0.028, 1.24, trim_mat, verts=7, rot=(0, math.pi * 0.5, 0))
    build_billowing_sail("ferry_sail", Vector((0, -0.12, 1.12)), width=1.12, height=0.78, belly=0.22, mat=sail_mat)
    add_box((0, -0.40, 1.92), (0.04, 0.48, 0.14), blue_mat)

    export_glb(SHIPS_DIR, "ferry_ship.glb")


# ── 4. Medieval Market Stall ─────────────────────────────────────────

def build_market_stall():
    clear_scene()
    wood_mat = make_pbr_mat("stall_wood", (0.46, 0.29, 0.15, 1.0), roughness=0.85, tex_key="mat_wood_timber")
    red_mat = make_pbr_mat("stall_awning_red", (0.76, 0.18, 0.16, 1.0), roughness=0.86)
    cream_mat = make_pbr_mat("stall_awning_cream", (0.94, 0.89, 0.76, 1.0), roughness=0.88)
    goods_mat = make_pbr_mat("stall_goods", (0.86, 0.64, 0.22, 1.0), roughness=0.78)

    # 4 corner timber posts + display counter
    for sx in (-0.42, 0.42):
        for sy in (-0.28, 0.28):
            h = 0.88 if sy < 0 else 0.76
            add_box((sx, sy, h * 0.5), (0.06, 0.06, h), wood_mat)
    add_box((0, 0.02, 0.36), (0.92, 0.52, 0.08), wood_mat)
    add_box((0, 0.24, 0.18), (0.88, 0.06, 0.36), wood_mat)

    # Sloped striped cloth awning (5 alternating red/cream stripes)
    for i in range(5):
        x = -0.40 + i * 0.20
        m = red_mat if i % 2 == 0 else cream_mat
        add_box((x, 0.0, 0.84), (0.195, 0.74, 0.04), m, rot=(0.18, 0, 0))
    # Produce / bread baskets on counter
    for gx in (-0.26, 0.0, 0.26):
        add_cyl((gx, 0.04, 0.46), 0.11, 0.12, goods_mat, verts=8)

    export_glb(PROPS_DIR, "market_stall.glb")


# ── 5. Spoked-Wheel Barrel Cart ──────────────────────────────────────

def build_barrel_cart():
    clear_scene()
    wood_mat = make_pbr_mat("cart_wood", (0.44, 0.27, 0.14, 1.0), roughness=0.85, tex_key="mat_wood_timber")
    iron_mat = make_pbr_mat("cart_iron", (0.24, 0.24, 0.26, 1.0), roughness=0.45, metallic=0.72)
    sack_mat = make_pbr_mat("cart_sack", (0.80, 0.72, 0.54, 1.0), roughness=0.92)

    # Cart bed, side rails & pulling handles
    add_box((0, 0, 0.28), (0.58, 0.82, 0.07), wood_mat)
    for sx in (-0.28, 0.28):
        add_box((sx, 0, 0.38), (0.05, 0.80, 0.18), wood_mat)
        add_box((sx * 0.78, 0.62, 0.28), (0.05, 0.48, 0.05), wood_mat)
        # Spoked wheels
        add_cyl((sx * 1.18, -0.04, 0.22), 0.22, 0.05, iron_mat, verts=10, rot=(0, math.pi * 0.5, 0))
        add_cyl((sx * 1.18, -0.04, 0.22), 0.17, 0.06, wood_mat, verts=10, rot=(0, math.pi * 0.5, 0))
    # Banded oak barrel + burlap sack loaded on bed
    add_cyl((0.0, -0.14, 0.48), 0.17, 0.34, wood_mat, verts=9, rot=(0, math.pi * 0.5, 0))
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.16, location=(0.02, 0.20, 0.44))
    sack = bpy.context.active_object
    sack.scale = (1.15, 0.95, 0.85)
    sack.data.materials.append(sack_mat)

    export_glb(PROPS_DIR, "barrel_cart.glb")


# ── 6. Cobblestone Wrought-Iron Street Lantern ───────────────────────

def build_street_lantern():
    clear_scene()
    iron_mat = make_pbr_mat("lantern_iron", (0.18, 0.19, 0.22, 1.0), roughness=0.42, metallic=0.78)
    stone_mat = make_pbr_mat("lantern_plinth", (0.56, 0.54, 0.50, 1.0), roughness=0.88)
    glass_mat = make_pbr_mat(
        "lantern_warm_glass",
        (1.0, 0.86, 0.48, 1.0),
        roughness=0.22,
        emission=(1.0, 0.74, 0.28, 1.0),
    )

    add_cyl((0, 0, 0.10), 0.12, 0.20, stone_mat, verts=6)
    add_cyl((0, 0, 0.68), 0.042, 1.12, iron_mat, verts=7)
    # Curved top bracket & cap
    add_box((0.12, 0, 1.22), (0.28, 0.04, 0.04), iron_mat)
    add_box((0.24, 0, 1.16), (0.16, 0.16, 0.04), iron_mat)
    # Warm glowing lantern glass cube
    add_box((0.24, 0, 1.04), (0.13, 0.13, 0.18), glass_mat)
    add_box((0.24, 0, 0.93), (0.12, 0.12, 0.03), iron_mat)

    export_glb(PROPS_DIR, "street_lantern.glb")


# ── 7. Rustic Timber Fence & Flower Planter ──────────────────────────

def build_timber_fence():
    clear_scene()
    wood_mat = make_pbr_mat("fence_wood", (0.48, 0.31, 0.16, 1.0), roughness=0.88, tex_key="mat_wood_timber")
    bush_mat = make_pbr_mat("fence_foliage", (0.26, 0.56, 0.20, 1.0), roughness=0.84)
    bloom_mat = make_pbr_mat("fence_blooms", (0.94, 0.34, 0.28, 1.0), roughness=0.68)

    for sx in (-0.44, 0.0, 0.44):
        add_box((sx, 0, 0.26), (0.08, 0.08, 0.52), wood_mat)
    add_box((0, 0, 0.18), (0.98, 0.05, 0.07), wood_mat)
    add_box((0, 0, 0.38), (0.98, 0.05, 0.07), wood_mat)

    # Charming rustic wooden flower planter box tucked against the fence
    add_box((0.0, 0.14, 0.10), (0.48, 0.20, 0.18), wood_mat)
    for fx in (-0.14, 0.0, 0.14):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.085, location=(fx, 0.14, 0.22))
        bpy.context.active_object.data.materials.append(bush_mat)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.042, location=(fx, 0.16, 0.28))
        bpy.context.active_object.data.materials.append(bloom_mat)

    export_glb(PROPS_DIR, "timber_fence.glb")


if __name__ == "__main__":
    print("Building 7 Anno 1800 sculpted ships & city clutter .glb assets...")
    build_cargo_ship()
    build_warship()
    build_ferry_ship()
    build_market_stall()
    build_barrel_cart()
    build_street_lantern()
    build_timber_fence()
    print("✅ Done! 3 ships + 4 city props exported.")
