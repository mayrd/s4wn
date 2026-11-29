"""
S4WN — Blender 4.0 Stylized Painterly Medieval 3D Asset Generator

Generates all 91 UV-mapped, PBR-textured (.glb) buildings and units across
all 5 factions (Romans, Vikings, Mayans, Trojans, Dark Tribe) using Blender's
bmesh geometry, bevels, pitched gabled/hipped roofs, arched doorways, glowing
mullioned windows, and hand-painted albedo + Sobel normal maps.

Usage:
  blender --background --python scripts/blender/build_blender_assets.py
  blender --background --python scripts/blender/build_blender_assets.py -- --preview
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TEX_DIR = os.path.join(ROOT, "scripts", "blender", "textures")
MODELS_DIR = os.path.join(ROOT, "assets", "models")

# ── Nation Visual Palettes ───────────────────────────────────────────

NATION_THEMES = {
    "romans": {
        "stone": "mat_stone_masonry",
        "wall": "mat_half_timber",
        "roof": "mat_terracotta_roof",
        "farm_roof": "mat_thatch_roof",
        "wood": "mat_wood_planks",
        "banner": (0.46, 0.025, 0.025, 1.0),
        "accent": (0.72, 0.46, 0.06, 1.0),
        "tunic": (0.42, 0.03, 0.03, 1.0),
        "metal": (0.68, 0.70, 0.75, 1.0),
    },
    "vikings": {
        "stone": "mat_stone_masonry",
        "wall": "mat_wood_planks",
        "roof": "mat_dark_slate_roof",
        "farm_roof": "mat_thatch_roof",
        "wood": "mat_wood_planks",
        "banner": (0.03, 0.12, 0.54, 1.0),
        "accent": (0.64, 0.44, 0.12, 1.0),
        "tunic": (0.04, 0.14, 0.48, 1.0),
        "metal": (0.58, 0.62, 0.68, 1.0),
    },
    "mayans": {
        "stone": "mat_mayan_stone",
        "wall": "mat_mayan_stone",
        "roof": "mat_thatch_roof",
        "farm_roof": "mat_thatch_roof",
        "wood": "mat_wood_planks",
        "banner": (0.02, 0.36, 0.18, 1.0),
        "accent": (0.78, 0.52, 0.05, 1.0),
        "tunic": (0.03, 0.34, 0.16, 1.0),
        "metal": (0.76, 0.50, 0.06, 1.0),
    },
    "trojans": {
        "stone": "mat_trojan_marble",
        "wall": "mat_trojan_marble",
        "roof": "mat_terracotta_roof",
        "farm_roof": "mat_thatch_roof",
        "wood": "mat_wood_planks",
        "banner": (0.68, 0.38, 0.04, 1.0),
        "accent": (0.04, 0.16, 0.52, 1.0),
        "tunic": (0.64, 0.36, 0.04, 1.0),
        "metal": (0.68, 0.44, 0.14, 1.0),
    },
    "dark": {
        "stone": "mat_dark_basalt",
        "wall": "mat_dark_basalt",
        "roof": "mat_dark_slate_roof",
        "farm_roof": "mat_dark_slate_roof",
        "wood": "mat_dark_slate_roof",
        "banner": (0.28, 0.04, 0.56, 1.0),
        "accent": (0.48, 0.10, 0.85, 1.0),
        "tunic": (0.12, 0.04, 0.22, 1.0),
        "metal": (0.22, 0.18, 0.30, 1.0),
    },
}

# ── Scene & Material Helpers ─────────────────────────────────────────

_IMAGE_CACHE = {}
_SOCKET_COUNTS = {}


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _IMAGE_CACHE.clear()
    _SOCKET_COUNTS.clear()


def add_socket(name, loc, rot=(0, 0, 0)):
    """Create a lightweight named Empty socket node preserved by glTF 2.0 export."""
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = "PLAIN_AXES"
    empty.empty_display_size = 0.2
    empty.location = Vector(loc)
    empty.rotation_euler = Euler(rot, "XYZ")
    bpy.context.collection.objects.link(empty)
    return empty


def add_indexed_socket(prefix, loc, rot=(0, 0, 0)):
    idx = _SOCKET_COUNTS.get(prefix, 0)
    _SOCKET_COUNTS[prefix] = idx + 1
    return add_socket(f"{prefix}_{idx}", loc, rot)


def get_gltf_material_output_group():
    """Return or create the standard Blender glTF 2.0 'glTF Material Output' group for Occlusion."""
    name = "glTF Material Output"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]
    group = bpy.data.node_groups.new(name=name, type="ShaderNodeTree")
    group.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return group


def load_image(path, colorspace="sRGB"):
    key = (path, colorspace)
    if key in _IMAGE_CACHE:
        try:
            _ = _IMAGE_CACHE[key].name
            return _IMAGE_CACHE[key]
        except ReferenceError:
            pass
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    _IMAGE_CACHE[key] = img
    return img


def get_pbr_tex_mat(name, tex_key, roughness=0.82, metallic=0.0, normal_strength=0.9):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    albedo_path = os.path.join(TEX_DIR, f"{tex_key}.jpg")
    if os.path.exists(albedo_path):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = load_image(albedo_path, "sRGB")
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    normal_path = os.path.join(TEX_DIR, f"{tex_key}_normal.jpg")
    if os.path.exists(normal_path):
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = load_image(normal_path, "Non-Color")
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    # Packed glTF 2.0 ORM texture (R=Occlusion, G=Roughness, B=Metallic)
    orm_path = os.path.join(TEX_DIR, f"{tex_key}_orm.jpg")
    if os.path.exists(orm_path):
        otex = nt.nodes.new("ShaderNodeTexImage")
        otex.image = load_image(orm_path, "Non-Color")
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        sep.mode = "RGB"
        nt.links.new(otex.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

        gltf_out = nt.nodes.new("ShaderNodeGroup")
        gltf_out.node_tree = get_gltf_material_output_group()
        nt.links.new(sep.outputs["Red"], gltf_out.inputs["Occlusion"])

    return mat


def get_color_mat(name, rgba, roughness=0.65, metallic=0.0, emission=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def make_nation_mats(nation):
    t = NATION_THEMES[nation]
    return {
        "stone": get_pbr_tex_mat(f"{nation}_stone", t["stone"], roughness=0.88, normal_strength=1.0),
        "wall": get_pbr_tex_mat(f"{nation}_wall", t["wall"], roughness=0.84, normal_strength=0.85),
        "roof": get_pbr_tex_mat(f"{nation}_roof", t["roof"], roughness=0.76, normal_strength=1.05),
        "farm_roof": get_pbr_tex_mat(f"{nation}_farm_roof", t["farm_roof"], roughness=0.92, normal_strength=1.1),
        "wood": get_pbr_tex_mat(f"{nation}_wood", t["wood"], roughness=0.82, normal_strength=0.9),
        "dark_wood": get_color_mat("dark_oak", (0.12, 0.065, 0.032, 1.0), roughness=0.85),
        "door": get_pbr_tex_mat(f"{nation}_door", t["wood"], roughness=0.82, normal_strength=1.0),
        "window": get_color_mat(
            "warm_window",
            (0.95, 0.72, 0.28, 1.0),
            roughness=0.25,
            emission=(1.0, 0.68, 0.22, 1.0),
            emission_strength=1.4,
        ),
        "glow_forge": get_color_mat(
            "forge_glow",
            (1.0, 0.38, 0.08, 1.0),
            roughness=0.3,
            emission=(1.0, 0.35, 0.05, 1.0),
            emission_strength=2.5,
        ),
        "iron": get_color_mat("forged_iron", (0.20, 0.21, 0.24, 1.0), roughness=0.42, metallic=0.85),
        "metal": get_color_mat(f"{nation}_metal", t["metal"], roughness=0.32, metallic=0.82),
        "banner": get_color_mat(f"{nation}_banner", t["banner"], roughness=0.78),
        "accent": get_color_mat(f"{nation}_accent", t["accent"], roughness=0.38, metallic=0.45),
        "tunic": get_color_mat(f"{nation}_tunic", t["tunic"], roughness=0.78),
        "skin": get_color_mat("skin", (0.86, 0.68, 0.54, 1.0), roughness=0.72),
        "leather": get_color_mat("leather", (0.32, 0.20, 0.11, 1.0), roughness=0.78),
        "foliage": get_color_mat("foliage_green", (0.24, 0.48, 0.18, 1.0), roughness=0.85),
        "hay": get_color_mat("golden_hay", (0.82, 0.68, 0.28, 1.0), roughness=0.92),
        "cave": get_color_mat("dark_cave", (0.04, 0.04, 0.05, 1.0), roughness=0.95),
        "cloth": get_color_mat("sail_cloth", (0.90, 0.86, 0.76, 1.0), roughness=0.85),
        "crystal": get_color_mat(
            "arcane_crystal",
            (0.65, 0.20, 0.98, 1.0),
            roughness=0.18,
            emission=(0.68, 0.22, 1.0, 1.0),
            emission_strength=2.4,
        ),
    }


# ── Geometry Primitives (with World-Scale Box UV Projection) ─────────

def apply_box_uv(obj, uv_scale=0.55):
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    world_mat = obj.matrix_world

    for face in bm.faces:
        n = (world_mat.to_3x3() @ face.normal).normalized()
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            p = world_mat @ loop.vert.co
            if az >= ax and az >= ay:
                u, v = p.x * uv_scale, p.y * uv_scale
            elif ax >= ay and ax >= az:
                u, v = p.y * uv_scale, p.z * uv_scale
            else:
                u, v = p.x * uv_scale, p.z * uv_scale
            loop[uv_layer].uv = (u, v)

    bm.to_mesh(mesh)
    bm.free()


def material_uv_multiplier(mat):
    if mat is None:
        return 1.0
    n = mat.name.lower()
    if n.endswith("_wood") or n.endswith("_door"):
        return 2.75
    if n.endswith("_stone"):
        return 2.65
    if n.endswith("_roof") or n.endswith("_farm_roof"):
        return 2.35
    if n.endswith("_wall"):
        return 1.85
    return 1.0


def finish_mesh(mesh, name, mat, loc=(0, 0, 0), rot=(0, 0, 0), uv_scale=0.55, smooth=False):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot, "XYZ")
    if mat is not None:
        obj.data.materials.append(mat)
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    bpy.context.view_layer.update()
    apply_box_uv(obj, uv_scale=uv_scale * material_uv_multiplier(mat))
    return obj


def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.03, uv_scale=0.55):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=min(bevel, min(size) * 0.22),
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return finish_mesh(mesh, name, mat, loc=loc, rot=rot, uv_scale=uv_scale)


def add_foundation_skirt(w, d, mat, loc_xy=(0, 0), depth=0.46, uv_scale=0.55):
    """
    Extend a slightly flared retaining-wall stone foundation below Z=0 (Anno-style slope grounding)
    so rigid level buildings never reveal floating corners on hillsides.
    """
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        # Flare slightly wider at the buried base (1.05x) for grounded masonry silhouette
        s = 1.00 if v.co.z > 0 else 1.05
        v.co.x *= w * s
        v.co.y *= d * s
        v.co.z = 0.02 if v.co.z > 0 else -depth
    mesh = bpy.data.meshes.new("foundation_skirt")
    bm.to_mesh(mesh)
    bm.free()
    return finish_mesh(mesh, "foundation_skirt", mat, loc=(loc_xy[0], loc_xy[1], 0.0), uv_scale=uv_scale)


def add_tapered_box(name, w, d, h, top_scale, loc, mat, bevel=0.03, uv_scale=0.55):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        s = top_scale if v.co.z > 0 else 1.0
        v.co.x *= w * s
        v.co.y *= d * s
        v.co.z = (v.co.z + 0.5) * h
    if bevel > 0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=min(bevel, min(w, d, h) * 0.15),
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = finish_mesh(mesh, name, mat, loc=loc, uv_scale=uv_scale)
    # Automatically attach underground foundation skirt to ground-level building bases
    if abs(loc[2]) < 1e-4 and name in ("plinth", "pyr_0", "rock_mound"):
        add_foundation_skirt(w, d, mat, loc_xy=(loc[0], loc[1]), depth=0.46, uv_scale=uv_scale)
    return obj


def add_cylinder(name, r1, r2, h, loc, mat, segs=12, rot=(0, 0, 0), uv_scale=0.55, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=h,
    )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return finish_mesh(mesh, name, mat, loc=loc, rot=rot, uv_scale=uv_scale, smooth=smooth)


def add_sphere(name, r, loc, mat, segs=12, rings=8, scale=(1, 1, 1), uv_scale=0.6):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    if scale != (1, 1, 1):
        bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return finish_mesh(mesh, name, mat, loc=loc, uv_scale=uv_scale, smooth=True)


def add_gable_roof(name, w, d, roof_h, base_z, mat, trim_mat, loc_xy=(0, 0), overhang=0.22, rot_z=0.0):
    """Build a true pitched medieval gabled roof with overhanging eaves, gable walls, and ridge beam."""
    cx, cy = loc_xy
    hw = w * 0.5 + overhang
    hd = d * 0.5 + overhang
    thick = 0.09

    # Two pitched roof slopes (left and right along X, ridge along Y)
    slope_len = math.hypot(hw, roof_h)
    angle = math.atan2(roof_h, hw)

    # Rotate helper around Z
    cos_r, sin_r = math.cos(rot_z), math.sin(rot_z)

    def offset_rot(ox, oy, oz):
        return (cx + ox * cos_r - oy * sin_r, cy + ox * sin_r + oy * cos_r, oz)

    # Left & right roof slabs
    add_box(
        f"{name}_slopeL",
        (slope_len + 0.08, d + overhang * 2.0, thick),
        offset_rot(-hw * 0.5, 0, base_z + roof_h * 0.5),
        mat,
        rot=(0, -angle, rot_z),
        bevel=0.02,
        uv_scale=0.65,
    )
    add_box(
        f"{name}_slopeR",
        (slope_len + 0.08, d + overhang * 2.0, thick),
        offset_rot(hw * 0.5, 0, base_z + roof_h * 0.5),
        mat,
        rot=(0, angle, rot_z),
        bevel=0.02,
        uv_scale=0.65,
    )
    # Sculpted ridge cap tiles along the crest
    add_box(
        f"{name}_ridge",
        (0.16, d + overhang * 2.30, 0.14),
        offset_rot(0, 0, base_z + roof_h + 0.03),
        trim_mat,
        rot=(0, 0, rot_z),
        bevel=0.025,
    )
    ridge_count = max(3, int((d + overhang * 2.0) / 0.36))
    for ri in range(ridge_count):
        ry = -(d * 0.5 + overhang * 0.85) + (ri / max(1, ridge_count - 1)) * (d + overhang * 1.7)
        add_cylinder(
            f"{name}_rtile_{ri}",
            0.09,
            0.085,
            0.28,
            offset_rot(0, ry, base_z + roof_h + 0.08),
            mat,
            segs=8,
            rot=(math.pi * 0.5, 0, rot_z),
        )

    # Angled timber knee-braces supporting the overhanging roof eaves
    for sy in (-d * 0.5 + 0.08, d * 0.5 - 0.08):
        for sx, sgn in ((-w * 0.5 - 0.06, -1), (w * 0.5 + 0.06, 1)):
            add_box(
                f"{name}_brace_{sx:.1f}_{sy:.1f}",
                (0.08, 0.08, 0.34),
                offset_rot(sx, sy, base_z - 0.12),
                trim_mat,
                rot=(0, sgn * 0.65, rot_z),
                bevel=0.01,
            )

    # Front and back triangular gable infill panels
    bm = bmesh.new()
    gw = w * 0.5
    gd = d * 0.5
    v_fl = bm.verts.new((-gw, -gd, 0))
    v_fr = bm.verts.new((gw, -gd, 0))
    v_ft = bm.verts.new((0, -gd, roof_h - 0.04))
    v_bl = bm.verts.new((-gw, gd, 0))
    v_br = bm.verts.new((gw, gd, 0))
    v_bt = bm.verts.new((0, gd, roof_h - 0.04))
    bm.faces.new((v_fl, v_fr, v_ft))
    bm.faces.new((v_br, v_bl, v_bt))
    bm.faces.new((v_fl, v_ft, v_bt, v_bl))
    bm.faces.new((v_fr, v_br, v_bt, v_ft))
    bm.faces.new((v_fl, v_bl, v_br, v_fr))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{name}_gable")
    bm.to_mesh(mesh)
    bm.free()
    gable_mat = bpy.data.materials.get(next((m.name for m in bpy.data.materials if m.name.endswith("_wall")), ""), trim_mat)
    finish_mesh(mesh, f"{name}_gable", gable_mat, loc=(cx, cy, base_z), rot=(0, 0, rot_z), uv_scale=0.55)


def add_windows_and_door(prefix, w, d, base_z, wall_h, mats, loc_xy=(0, 0), include_door=True):
    """Add recessed oak doorway with stone lintel, iron hinges, doorstep + shuttered mullioned windows with flower boxes."""
    cx, cy = loc_xy
    flower_red = get_color_mat("flower_red", (0.72, 0.08, 0.10, 1.0), roughness=0.75)
    flower_yel = get_color_mat("flower_yel", (0.85, 0.62, 0.05, 1.0), roughness=0.75)
    shutter_mat = mats["banner"]

    dy = cy - d * 0.5
    if include_door:
        # Front framed oak doorway (-Y face) + stone lintel + iron hinges + cobble doorstep
        door_h = min(wall_h * 0.68, 0.95)
        door_w = min(w * 0.28, 0.54)
        add_box(f"{prefix}_door_frame", (door_w + 0.14, 0.12, door_h + 0.08), (cx, dy - 0.02, base_z + door_h * 0.5), mats["dark_wood"], bevel=0.015)
        add_box(f"{prefix}_door_lintel", (door_w + 0.26, 0.16, 0.12), (cx, dy - 0.03, base_z + door_h + 0.08), mats["stone"], bevel=0.02)
        add_box(f"{prefix}_door", (door_w, 0.08, door_h), (cx, dy - 0.04, base_z + door_h * 0.5), mats["door"], bevel=0.01)
        # Forged iron strap hinges + brass ring handle
        for hz in (base_z + door_h * 0.25, base_z + door_h * 0.72):
            add_box(f"{prefix}_hinge_{hz:.2f}", (door_w * 0.45, 0.03, 0.04), (cx - door_w * 0.22, dy - 0.09, hz), mats["iron"])
        add_sphere(f"{prefix}_knob", 0.035, (cx + door_w * 0.30, dy - 0.10, base_z + door_h * 0.46), mats["accent"], segs=8, rings=6)
        # Cobble doorstep flagstone
        add_box(f"{prefix}_step", (door_w + 0.32, 0.36, 0.09), (cx, dy - 0.18, max(0.05, base_z - 0.04)), mats["stone"], bevel=0.02)
        if base_z < 0.85 and "socket_door" not in bpy.data.objects:
            add_socket("socket_door", (cx, dy - 0.08, base_z + door_h * 0.5))

    def build_window(tag, wx, wy, wz, along_y, facing):
        if along_y:
            add_box(f"{tag}_fr", (0.10, 0.46, 0.48), (wx, wy, wz), mats["dark_wood"], bevel=0)
            add_box(f"{tag}_gl", (0.12, 0.34, 0.36), (wx, wy, wz), mats["window"], bevel=0)
            add_box(f"{tag}_mv", (0.13, 0.035, 0.38), (wx, wy, wz), mats["dark_wood"], bevel=0)
            add_box(f"{tag}_mh", (0.13, 0.36, 0.035), (wx, wy, wz), mats["dark_wood"], bevel=0)
            add_box(f"{tag}_sill", (0.16, 0.54, 0.07), (wx, wy, wz - 0.25), mats["stone"], bevel=0)
            add_box(f"{tag}_fbox", (0.15, 0.42, 0.11), (wx + (0.04 if wx > cx else -0.04), wy, wz - 0.30), mats["dark_wood"], bevel=0)
            add_sphere(f"{tag}_leaf", 0.11, (wx + (0.06 if wx > cx else -0.06), wy, wz - 0.22), mats["foliage"], segs=6, rings=4, scale=(0.65, 1.7, 0.65))
            add_sphere(f"{tag}_bl1", 0.05, (wx + (0.09 if wx > cx else -0.09), wy - 0.10, wz - 0.19), flower_red, segs=5, rings=4)
            add_sphere(f"{tag}_bl2", 0.048, (wx + (0.09 if wx > cx else -0.09), wy + 0.10, wz - 0.19), flower_yel, segs=5, rings=4)
            for sgn in (-1, 1):
                add_box(f"{tag}_sh_{sgn}", (0.04, 0.17, 0.42), (wx + (0.05 if wx > cx else -0.05), wy + sgn * 0.31, wz), shutter_mat, bevel=0)
            add_indexed_socket(f"socket_window_{facing}", (wx + (0.08 if facing == "right" else -0.08), wy, wz))
        else:
            add_box(f"{tag}_fr", (0.42, 0.10, 0.44), (wx, wy, wz), mats["dark_wood"], bevel=0)
            add_box(f"{tag}_gl", (0.30, 0.12, 0.32), (wx, wy, wz), mats["window"], bevel=0)
            add_box(f"{tag}_mv", (0.035, 0.13, 0.34), (wx, wy, wz), mats["dark_wood"], bevel=0)
            add_box(f"{tag}_mh", (0.32, 0.13, 0.035), (wx, wy, wz), mats["dark_wood"], bevel=0)
            add_box(f"{tag}_sill", (0.50, 0.16, 0.07), (wx, wy - 0.02, wz - 0.23), mats["stone"], bevel=0)
            add_box(f"{tag}_fbox", (0.38, 0.15, 0.11), (wx, wy - 0.06, wz - 0.28), mats["dark_wood"], bevel=0)
            add_sphere(f"{tag}_leaf", 0.10, (wx, wy - 0.07, wz - 0.20), mats["foliage"], segs=6, rings=4, scale=(1.6, 0.65, 0.65))
            add_sphere(f"{tag}_bl1", 0.048, (wx - 0.09, wy - 0.10, wz - 0.17), flower_red, segs=5, rings=4)
            add_sphere(f"{tag}_bl2", 0.045, (wx + 0.09, wy - 0.10, wz - 0.17), flower_yel, segs=5, rings=4)
            for sgn in (-1, 1):
                add_box(f"{tag}_sh_{sgn}", (0.15, 0.04, 0.40), (wx + sgn * 0.28, wy - 0.05, wz), shutter_mat, bevel=0)
            add_indexed_socket(f"socket_window_{facing}", (wx, wy - 0.08, wz))

    win_z = base_z + wall_h * 0.56
    build_window(f"{prefix}_winL", cx - w * 0.5 - 0.02, cy, win_z, True, "left")
    build_window(f"{prefix}_winR", cx + w * 0.5 + 0.02, cy, win_z, True, "right")
    if w >= 2.0:
        build_window(f"{prefix}_winFL", cx - w * 0.28, dy - 0.02, win_z, False, "front")
        build_window(f"{prefix}_winFR", cx + w * 0.28, dy - 0.02, win_z, False, "front")
    elif not include_door:
        build_window(f"{prefix}_winFC", cx, dy - 0.02, win_z, False, "front")


def add_corner_posts(prefix, w, d, base_z, wall_h, mat, loc_xy=(0, 0)):
    cx, cy = loc_xy
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(
                f"{prefix}_post_{sx}_{sy}",
                (0.14, 0.14, wall_h + 0.04),
                (cx + sx * (w * 0.5 - 0.03), cy + sy * (d * 0.5 - 0.03), base_z + wall_h * 0.5),
                mat,
                bevel=0.015,
            )


def add_banner(prefix, x, y, base_z, mats, height=1.35):
    add_cylinder(f"{prefix}_pole", 0.03, 0.025, height, (x, y, base_z + height * 0.5), mats["dark_wood"], segs=6)
    add_box(f"{prefix}_flag", (0.42, 0.04, 0.55), (x + 0.21, y, base_z + height - 0.32), mats["banner"], bevel=0.008)
    add_sphere(f"{prefix}_finial", 0.06, (x, y, base_z + height + 0.04), mats["accent"], segs=8, rings=6)
    if "socket_banner" not in bpy.data.objects:
        add_socket("socket_banner", (x, y, base_z + height - 0.20))


def add_chimney(prefix, x, y, base_z, height, mats):
    add_box(f"{prefix}_chim", (0.36, 0.36, height), (x, y, base_z + height * 0.5), mats["stone"], bevel=0.02, uv_scale=0.8)
    add_box(f"{prefix}_chim_cap", (0.46, 0.46, 0.10), (x, y, base_z + height + 0.05), mats["stone"], bevel=0.02, uv_scale=0.8)
    if "socket_chimney" not in bpy.data.objects:
        add_socket("socket_chimney", (x, y, base_z + height + 0.14))


def add_barrel(prefix, x, y, z, mats):
    add_cylinder(f"{prefix}_bar", 0.18, 0.17, 0.44, (x, y, z + 0.22), mats["wood"], segs=10)
    add_cylinder(f"{prefix}_ring1", 0.19, 0.19, 0.04, (x, y, z + 0.12), mats["iron"], segs=10)
    add_cylinder(f"{prefix}_ring2", 0.19, 0.19, 0.04, (x, y, z + 0.34), mats["iron"], segs=10)


def add_log_pile(prefix, x, y, z, mats):
    for row, count in ((0, 3), (1, 2)):
        for i in range(count):
            lx = x + (i - (count - 1) * 0.5) * 0.21
            lz = z + 0.10 + row * 0.17
            add_cylinder(f"{prefix}_log_{row}_{i}", 0.095, 0.095, 0.95, (lx, y, lz), mats["wood"], segs=8, rot=(math.pi * 0.5, 0, 0))


def add_crenellations(prefix, cx, cy, z, r, count, mat):
    for i in range(count):
        ang = (i / count) * math.pi * 2
        mx = cx + math.cos(ang) * r
        my = cy + math.sin(ang) * r
        add_box(f"{prefix}_merl_{i}", (0.24, 0.18, 0.28), (mx, my, z + 0.14), mat, rot=(0, 0, ang), bevel=0)


# ── Building Archetype Builders ──────────────────────────────────────

def build_castle(nation, mats):
    if nation == "mayans":
        # Grand 4-tier stepped Mayan sandstone pyramid with summit sanctuary
        for tier, (size, h, z) in enumerate([(4.6, 0.65, 0.0), (3.7, 0.65, 0.65), (2.8, 0.65, 1.30), (2.0, 0.55, 1.95)]):
            add_tapered_box(f"pyr_{tier}", size, size, h, 0.92, (0, 0, z), mats["stone"], bevel=0.04, uv_scale=0.45)
        # Central grand staircase (-Y face)
        for s in range(9):
            add_box(f"step_{s}", (1.15, 0.32, 0.28), (0, -2.35 + s * 0.19, 0.14 + s * 0.26), mats["stone"], bevel=0.015)
        # Summit sanctuary temple
        add_box("sanctuary", (1.45, 1.30, 1.15), (0, 0, 2.50 + 0.575), mats["stone"], bevel=0.03)
        add_box("sanctuary_door", (0.55, 0.12, 0.72), (0, -0.66, 2.50 + 0.36), mats["cave"])
        add_socket("socket_door", (0, -0.74, 2.86))
        add_box("crest_base", (1.65, 1.48, 0.24), (0, 0, 3.72), mats["accent"], bevel=0.02)
        add_box("crest_top", (1.15, 0.22, 0.72), (0, 0.15, 4.18), mats["stone"], bevel=0.02)
        add_sphere("sun_disc", 0.30, (0, -0.02, 4.35), mats["accent"], scale=(1, 0.35, 1))
        add_banner("bL", -1.9, -1.9, 0.65, mats, height=1.5)
        add_banner("bR", 1.9, -1.9, 0.65, mats, height=1.5)
        return

    if nation == "vikings":
        # Sweeping Nordic Great Hall + twin timber palisade watchtowers
        add_tapered_box("plinth", 4.5, 3.6, 0.42, 0.95, (0, 0, 0), mats["stone"], bevel=0.04)
        add_box("hall", (3.6, 2.6, 1.55), (0, 0.1, 0.42 + 0.775), mats["wall"], bevel=0.03)
        add_corner_posts("hall", 3.6, 2.6, 0.42, 1.55, mats["dark_wood"], loc_xy=(0, 0.1))
        add_gable_roof("hall_roof", 3.6, 2.6, 1.65, 1.97, mats["roof"], mats["dark_wood"], loc_xy=(0, 0.1), overhang=0.32)
        # Second elevated stave tier
        add_box("upper", (2.1, 1.5, 0.85), (0, 0.1, 2.95), mats["wall"], bevel=0.03)
        add_gable_roof("upper_roof", 2.1, 1.5, 1.05, 3.35, mats["roof"], mats["dark_wood"], loc_xy=(0, 0.1), overhang=0.22)
        # Crossed dragon gable horns
        for sy in (-1.52, 1.72):
            add_box(f"hornL_{sy}", (0.12, 0.12, 0.75), (-0.18, sy, 3.72), mats["accent"], rot=(0, 0.55, 0))
            add_box(f"hornR_{sy}", (0.12, 0.12, 0.75), (0.18, sy, 3.72), mats["accent"], rot=(0, -0.55, 0))
        add_windows_and_door("hall", 3.6, 2.6, 0.42, 1.55, mats, loc_xy=(0, 0.1))
        # Twin flanking palisade towers
        for side, sx in (("L", -2.1), ("R", 2.1)):
            add_cylinder(f"tw_{side}", 0.58, 0.52, 2.4, (sx, -1.25, 1.2), mats["wood"], segs=10)
            add_cylinder(f"tw_rf_{side}", 0.74, 0.05, 1.05, (sx, -1.25, 2.92), mats["roof"], segs=10)
            add_cylinder(f"shield_{side}", 0.28, 0.28, 0.06, (sx, -1.78, 1.6), mats["banner"], segs=12, rot=(math.pi * 0.5, 0, 0))
        add_banner("bL", -1.1, -1.6, 0.42, mats, height=1.7)
        add_banner("bR", 1.1, -1.6, 0.42, mats, height=1.7)
        return

    if nation == "dark":
        # Obsidian fortress with jagged basalt spires & glowing violet arcane core
        add_tapered_box("plinth", 4.6, 4.4, 0.55, 0.90, (0, 0, 0), mats["stone"], bevel=0.04)
        add_tapered_box("keep", 2.6, 2.4, 2.45, 0.76, (0, 0.1, 0.55), mats["stone"], bevel=0.04)
        # Central arcane spire + floating crystal
        add_cylinder("spire", 0.75, 0.12, 2.1, (0, 0.1, 3.95), mats["roof"], segs=6)
        add_sphere("core_crystal", 0.38, (0, 0.1, 5.15), mats["crystal"], segs=6, rings=4, scale=(0.8, 0.8, 1.7))
        for i, (sx, sy) in enumerate([(-1.9, -1.7), (1.9, -1.7), (-1.9, 1.8), (1.9, 1.8)]):
            add_cylinder(f"tw_{i}", 0.55, 0.34, 2.6, (sx, sy, 1.3), mats["stone"], segs=6)
            add_cylinder(f"sp_{i}", 0.48, 0.04, 1.5, (sx, sy, 3.35), mats["roof"], segs=6)
        add_box("gate", (0.95, 0.22, 1.25), (0, -1.25, 1.18), mats["cave"])
        add_socket("socket_door", (0, -1.36, 1.18))
        add_box("gate_glow", (0.32, 0.10, 0.65), (0, -1.32, 2.25), mats["crystal"])
        add_banner("bL", -1.0, -1.9, 0.55, mats, height=1.6)
        add_banner("bR", 1.0, -1.9, 0.55, mats, height=1.6)
        return

    # Romans & Trojans: Monumental courtyard fortress with 4 corner watchtowers & central keep
    add_tapered_box("plinth", 4.8, 4.4, 0.45, 0.96, (0, 0, 0), mats["stone"], bevel=0.04)
    # Curtain walls
    add_box("wall_N", (3.6, 0.42, 1.55), (0, 1.75, 1.22), mats["stone"], bevel=0.02)
    add_box("wall_W", (0.42, 3.2, 1.55), (-1.95, 0, 1.22), mats["stone"], bevel=0.02)
    add_box("wall_E", (0.42, 3.2, 1.55), (1.95, 0, 1.22), mats["stone"], bevel=0.02)
    # Gatehouse (-Y)
    add_box("gate_L", (1.35, 0.55, 1.75), (-1.25, -1.75, 1.32), mats["stone"], bevel=0.02)
    add_box("gate_R", (1.35, 0.55, 1.75), (1.25, -1.75, 1.32), mats["stone"], bevel=0.02)
    add_box("gate_top", (1.45, 0.62, 0.65), (0, -1.75, 2.02), mats["stone"], bevel=0.02)
    add_box("gate_arch_bg", (1.05, 0.26, 1.25), (0, -1.68, 1.07), mats["cave"])
    add_socket("socket_door", (0, -1.88, 1.07))
    for gx in (-0.36, -0.18, 0.0, 0.18, 0.36):
        add_cylinder(f"port_v_{gx}", 0.03, 0.03, 1.22, (gx, -1.82, 1.07), mats["iron"], segs=6)
    for gz in (0.72, 1.05, 1.38):
        add_box(f"port_h_{gz}", (1.02, 0.05, 0.05), (0, -1.82, gz), mats["iron"])

    # Central Keep
    add_box("keep", (2.3, 2.0, 2.35), (0, 0.25, 0.45 + 1.175), mats["stone"], bevel=0.03)
    add_windows_and_door("keep", 2.3, 2.0, 0.45, 2.35, mats, loc_xy=(0, 0.25))
    if nation == "trojans":
        # Aegean sapphire ribbed dome + fluted marble columns
        add_sphere("dome", 1.05, (0, 0.25, 2.95), mats["accent"], segs=16, rings=10, scale=(1, 1, 0.82))
        add_cylinder("dome_fin", 0.08, 0.02, 0.55, (0, 0.25, 3.95), mats["metal"], segs=8)
        for ox in (-0.85, -0.30, 0.30, 0.85):
            add_cylinder(f"col_{ox}", 0.11, 0.10, 1.55, (ox, -0.88, 1.22), mats["stone"], segs=10)
    else:
        add_gable_roof("keep_roof", 2.35, 2.05, 1.15, 2.80, mats["roof"], mats["dark_wood"], loc_xy=(0, 0.25), overhang=0.25)

    # 4 Corner Watchtowers with crenellations & tiled pyramidal roofs
    for i, (tx, ty) in enumerate([(-2.05, -1.80), (2.05, -1.80), (-2.05, 1.80), (2.05, 1.80)]):
        add_cylinder(f"tw_{i}", 0.62, 0.56, 2.75, (tx, ty, 0.45 + 1.375), mats["stone"], segs=10)
        add_cylinder(f"tw_ring_{i}", 0.68, 0.66, 0.20, (tx, ty, 3.18), mats["stone"], segs=10)
        add_crenellations(f"tw_cr_{i}", tx, ty, 3.25, 0.58, 6, mats["stone"])
        add_cylinder(f"tw_rf_{i}", 0.78, 0.04, 1.05, (tx, ty, 3.85), mats["roof"], segs=8)
        add_sphere(f"tw_fin_{i}", 0.08, (tx, ty, 4.40), mats["accent"], segs=8, rings=6)

    add_banner("bL", -0.82, -1.85, 2.35, mats, height=1.25)
    add_banner("bR", 0.82, -1.85, 2.35, mats, height=1.25)


def build_guard_tower(nation, mats):
    add_tapered_box("plinth", 2.2, 2.2, 0.40, 0.92, (0, 0, 0), mats["stone"], bevel=0.04)
    if nation == "mayans":
        add_tapered_box("shaft", 1.65, 1.65, 2.55, 0.80, (0, 0, 0.40), mats["stone"], bevel=0.03)
        add_box("cap", (1.65, 1.65, 0.30), (0, 0, 3.05), mats["accent"], bevel=0.02)
        add_box("watch", (1.25, 1.25, 0.75), (0, 0, 3.55), mats["stone"], bevel=0.02)
        add_gable_roof("rf", 1.35, 1.35, 0.65, 3.92, mats["roof"], mats["dark_wood"], overhang=0.22)
    else:
        add_cylinder("shaft", 0.82, 0.72, 2.75, (0, 0, 0.40 + 1.375), mats["stone"], segs=12)
        add_cylinder("corbel", 0.92, 0.88, 0.25, (0, 0, 3.15), mats["stone"], segs=12)
        add_crenellations("cr", 0, 0, 3.28, 0.82, 8, mats["stone"])
        add_cylinder("roof", 1.04, 0.05, 1.25, (0, 0, 3.95), mats["roof"], segs=10)
        add_sphere("finial", 0.10, (0, 0, 4.62), mats["accent"], segs=8, rings=6)
    add_box("door", (0.48, 0.12, 0.85), (0, -0.82, 0.82), mats["door"], bevel=0.01)
    add_socket("socket_door", (0, -0.88, 0.82))
    add_box("slit", (0.14, 0.14, 0.45), (0, -0.78, 2.15), mats["window"])
    add_indexed_socket("socket_window_front", (0, -0.86, 2.15))
    add_banner("b1", 0.88, -0.65, 0.40, mats, height=1.6)


def build_barracks(nation, mats):
    add_tapered_box("plinth", 3.6, 3.0, 0.35, 0.95, (0, 0, 0), mats["stone"], bevel=0.04)
    add_box("main", (2.7, 1.85, 1.45), (0, 0.35, 0.35 + 0.725), mats["stone"], bevel=0.03)
    add_gable_roof("main_rf", 2.7, 1.85, 1.15, 1.80, mats["roof"], mats["dark_wood"], loc_xy=(0, 0.35), overhang=0.26)
    add_windows_and_door("bar", 2.7, 1.85, 0.35, 1.45, mats, loc_xy=(0, 0.35))
    # Flanking tower wing
    add_cylinder("wing_tw", 0.56, 0.50, 2.3, (-1.45, -0.65, 0.35 + 1.15), mats["stone"], segs=10)
    add_cylinder("wing_rf", 0.70, 0.04, 0.95, (-1.45, -0.65, 3.10), mats["roof"], segs=10)
    # Courtyard training dummy & weapon rack
    add_cylinder("dummy_p", 0.05, 0.05, 0.95, (1.05, -0.95, 0.35 + 0.475), mats["dark_wood"], segs=6)
    add_box("dummy_a", (0.65, 0.09, 0.09), (1.05, -0.95, 1.05), mats["dark_wood"])
    add_cylinder("shield_disp", 0.26, 0.26, 0.06, (0.45, -0.60, 1.15), mats["banner"], segs=12, rot=(math.pi * 0.5, 0, 0))
    add_banner("b1", -0.80, -0.95, 0.35, mats, height=1.65)
    add_banner("b2", 1.45, -0.95, 0.35, mats, height=1.65)


def build_woodcutter(nation, mats):
    add_tapered_box("plinth", 2.6, 2.3, 0.24, 0.96, (0, 0, 0), mats["stone"], bevel=0.03)
    add_box("cabin", (1.75, 1.55, 1.15), (-0.25, 0.15, 0.24 + 0.575), mats["wood"], bevel=0.025)
    add_corner_posts("cab", 1.75, 1.55, 0.24, 1.15, mats["dark_wood"], loc_xy=(-0.25, 0.15))
    add_gable_roof("rf", 1.75, 1.55, 0.92, 1.39, mats["roof"], mats["dark_wood"], loc_xy=(-0.25, 0.15), overhang=0.26)
    add_windows_and_door("cab", 1.75, 1.55, 0.24, 1.15, mats, loc_xy=(-0.25, 0.15))
    add_chimney("ch", -0.78, 0.55, 1.45, 0.95, mats)
    # Stacked felled logs + chopping stump
    add_log_pile("logs", 0.95, 0.15, 0.24, mats)
    add_cylinder("stump", 0.20, 0.18, 0.38, (0.85, -0.68, 0.24 + 0.19), mats["wood"], segs=9)
    add_box("axe_handle", (0.04, 0.04, 0.42), (0.88, -0.68, 0.78), mats["dark_wood"], rot=(0.35, 0.2, 0))
    add_box("axe_blade", (0.04, 0.16, 0.12), (0.85, -0.62, 0.65), mats["metal"], rot=(0.35, 0.2, 0))


def build_woodcutter_v2(nation, mats):
    """Variation 2: Mirrored timber cabin with open side log-drying lean-to & twin chopping stumps."""
    add_tapered_box("plinth", 2.75, 2.35, 0.24, 0.96, (0, 0, 0), mats["stone"], bevel=0.03)
    add_box("cabin", (1.68, 1.60, 1.12), (0.32, 0.18, 0.24 + 0.56), mats["wood"], bevel=0.025)
    add_corner_posts("cab2", 1.68, 1.60, 0.24, 1.12, mats["dark_wood"], loc_xy=(0.32, 0.18))
    add_gable_roof("rf2", 1.68, 1.60, 0.96, 1.36, mats["roof"], mats["dark_wood"], loc_xy=(0.32, 0.18), overhang=0.25)
    add_windows_and_door("cab2", 1.68, 1.60, 0.24, 1.12, mats, loc_xy=(0.32, 0.18))
    add_chimney("ch2", 0.82, 0.58, 1.42, 0.92, mats)
    # Timber lean-to shed on -X shielding freshly cut timber
    for sy in (-0.42, 0.72):
        add_box(f"leanto_p_{sy}", (0.11, 0.11, 0.95), (-1.12, sy, 0.24 + 0.475), mats["dark_wood"])
    add_box("leanto_rf", (0.90, 1.34, 0.08), (-0.82, 0.15, 1.24), mats["roof"], rot=(0, -0.26, 0), bevel=0.015)
    add_log_pile("logs_a", -0.82, 0.25, 0.24, mats)
    add_barrel("wc_bar", -0.95, -0.78, 0.24, mats)
    add_cylinder("stump_a", 0.22, 0.19, 0.40, (-0.38, -0.85, 0.24 + 0.20), mats["wood"], segs=9)
    add_box("axe_h2", (0.04, 0.04, 0.42), (-0.35, -0.85, 0.80), mats["dark_wood"], rot=(0.32, -0.22, 0))
    add_box("axe_b2", (0.04, 0.16, 0.12), (-0.38, -0.79, 0.67), mats["metal"], rot=(0.32, -0.22, 0))


def build_forester(nation, mats):
    add_tapered_box("plinth", 2.5, 2.3, 0.22, 0.96, (0, 0, 0), mats["stone"], bevel=0.03)
    add_box("lodge", (1.65, 1.45, 1.10), (-0.25, 0.20, 0.22 + 0.55), mats["wall"], bevel=0.025)
    add_corner_posts("ldg", 1.65, 1.45, 0.22, 1.10, mats["dark_wood"], loc_xy=(-0.25, 0.20))
    add_gable_roof("rf", 1.65, 1.45, 0.88, 1.32, mats["farm_roof"], mats["dark_wood"], loc_xy=(-0.25, 0.20), overhang=0.24)
    add_windows_and_door("ldg", 1.65, 1.45, 0.22, 1.10, mats, loc_xy=(-0.25, 0.20))
    # Sapling nursery bed with 3 young evergreens
    add_box("bed", (0.82, 1.15, 0.16), (0.88, 0.10, 0.30), mats["dark_wood"], bevel=0.015)
    for i, sy in enumerate((-0.28, 0.10, 0.48)):
        add_cylinder(f"sap_t_{i}", 0.04, 0.03, 0.28, (0.88, sy, 0.50), mats["dark_wood"], segs=6)
        add_cylinder(f"sap_c_{i}", 0.24, 0.03, 0.55, (0.88, sy, 0.82), mats["foliage"], segs=8)


def build_sawmill(nation, mats):
    add_tapered_box("plinth", 3.1, 2.5, 0.26, 0.96, (0, 0, 0), mats["stone"], bevel=0.03)
    add_box("mill_house", (1.7, 1.75, 1.25), (-0.55, 0.10, 0.26 + 0.625), mats["wall"], bevel=0.025)
    add_corner_posts("mh", 1.7, 1.75, 0.26, 1.25, mats["dark_wood"], loc_xy=(-0.55, 0.10))
    add_gable_roof("rf", 2.8, 1.85, 1.02, 1.51, mats["roof"], mats["dark_wood"], loc_xy=(0.0, 0.10), overhang=0.26)
    add_windows_and_door("mh", 1.7, 1.75, 0.26, 1.25, mats, loc_xy=(-0.55, 0.10))
    # Open sawing shed posts & saw blade + stacked plank piles
    for sy in (-0.75, 0.95):
        add_box(f"shed_p_{sy}", (0.14, 0.14, 1.25), (1.28, sy, 0.26 + 0.625), mats["dark_wood"])
    add_cylinder("saw_wheel", 0.46, 0.46, 0.08, (0.78, 0.10, 0.85), mats["metal"], segs=16, rot=(0, math.pi * 0.5, 0))
    add_socket("socket_saw", (0.96, 0.10, 0.72))
    add_log_pile("planks", 0.85, -0.78, 0.26, mats)


def build_farm(nation, mats):
    add_tapered_box("plinth", 3.4, 2.8, 0.24, 0.96, (0, 0, 0), mats["stone"], bevel=0.03)
    add_box("barn", (2.2, 1.8, 1.30), (-0.35, 0.15, 0.24 + 0.65), mats["wall"], bevel=0.03)
    add_corner_posts("bn", 2.2, 1.8, 0.24, 1.30, mats["dark_wood"], loc_xy=(-0.35, 0.15))
    add_gable_roof("rf", 2.2, 1.8, 1.22, 1.54, mats["farm_roof"], mats["dark_wood"], loc_xy=(-0.35, 0.15), overhang=0.28)
    add_windows_and_door("bn", 2.2, 1.8, 0.24, 1.30, mats, loc_xy=(-0.35, 0.15))
    # Cylindrical stone grain silo + hay bales
    add_cylinder("silo", 0.56, 0.52, 1.95, (1.15, 0.35, 0.24 + 0.975), mats["stone"], segs=12)
    add_cylinder("silo_rf", 0.66, 0.04, 0.72, (1.15, 0.35, 2.55), mats["roof"], segs=12)
    add_cylinder("hay1", 0.28, 0.28, 0.48, (1.05, -0.75, 0.48), mats["hay"], segs=10, rot=(0, math.pi * 0.5, 0.2))
    add_cylinder("hay2", 0.25, 0.25, 0.45, (1.28, -0.52, 0.45), mats["hay"], segs=10, rot=(0, math.pi * 0.5, -0.3))


def build_farm_v2(nation, mats):
    """Variation 2: Mirrored farmhouse with stone silo on -X, timber hay wagon & stone trough."""
    add_tapered_box("plinth", 3.5, 2.8, 0.24, 0.96, (0, 0, 0), mats["stone"], bevel=0.03)
    add_box("barn2", (2.15, 1.85, 1.28), (0.40, 0.18, 0.24 + 0.64), mats["wall"], bevel=0.03)
    add_corner_posts("bn2", 2.15, 1.85, 0.24, 1.28, mats["dark_wood"], loc_xy=(0.40, 0.18))
    add_gable_roof("rf2", 2.15, 1.85, 1.18, 1.52, mats["farm_roof"], mats["dark_wood"], loc_xy=(0.40, 0.18), overhang=0.28)
    add_windows_and_door("bn2", 2.15, 1.85, 0.24, 1.28, mats, loc_xy=(0.40, 0.18))
    add_chimney("fch2", 1.15, 0.55, 1.52, 0.95, mats)
    # Stone grain silo on -X
    add_cylinder("silo2", 0.54, 0.50, 2.05, (-1.12, 0.38, 0.24 + 1.025), mats["stone"], segs=12)
    add_cylinder("silo2_rf", 0.65, 0.04, 0.74, (-1.12, 0.38, 2.66), mats["farm_roof"], segs=12)
    # Timber hay cart with wheels in the front yard
    add_box("cart_bed", (0.78, 0.48, 0.24), (-0.88, -0.82, 0.54), mats["dark_wood"], bevel=0.02)
    add_box("cart_hay", (0.66, 0.40, 0.24), (-0.88, -0.82, 0.74), mats["hay"], bevel=0.04)
    for wx in (-1.14, -0.62):
        for wy in (-1.08, -0.56):
            add_cylinder(f"wh_{wx:.1f}_{wy:.1f}", 0.16, 0.16, 0.05, (wx, wy, 0.40), mats["dark_wood"], segs=8, rot=(math.pi * 0.5, 0, 0))
    add_cylinder("hay3", 0.26, 0.26, 0.46, (1.22, -0.92, 0.46), mats["hay"], segs=8, rot=(0, math.pi * 0.5, 0.4))


def build_mill(nation, mats):
    add_tapered_box("plinth", 2.6, 2.6, 0.32, 0.94, (0, 0, 0), mats["stone"], bevel=0.03)
    add_cylinder("tower", 0.96, 0.68, 2.45, (0, 0, 0.32 + 1.225), mats["stone"], segs=12)
    add_cylinder("cap", 0.80, 0.06, 0.92, (0, 0, 3.22), mats["roof"], segs=12)
    add_box("door", (0.48, 0.12, 0.85), (0, -0.92, 0.75), mats["door"], bevel=0.01)
    add_socket("socket_door", (0, -0.98, 0.75))
    # Windmill hub + 4 wooden lattice sails on -Y face
    add_cylinder("hub", 0.14, 0.14, 0.45, (0, -0.82, 2.48), mats["dark_wood"], segs=8, rot=(math.pi * 0.5, 0, 0))
    add_socket("socket_rotor", (0, -1.06, 2.48))
    for i in range(4):
        ang = i * (math.pi * 0.5) + 0.42
        sx = math.cos(ang) * 0.92
        sz = math.sin(ang) * 0.92
        add_box(f"arm_{i}", (1.75, 0.08, 0.08), (sx * 0.5, -1.04, 2.48 + sz * 0.5), mats["dark_wood"], rot=(0, -ang, 0))
        add_box(f"sail_{i}", (1.30, 0.04, 0.38), (sx * 0.68, -1.06, 2.48 + sz * 0.68), mats["cloth"], rot=(0, -ang, 0))


def build_bakery(nation, mats):
    add_tapered_box("plinth", 2.8, 2.4, 0.26, 0.96, (0, 0, 0), mats["stone"], bevel=0.03)
    add_box("house", (1.85, 1.65, 1.22), (-0.30, 0.10, 0.26 + 0.61), mats["wall"], bevel=0.025)
    add_corner_posts("bk", 1.85, 1.65, 0.26, 1.22, mats["dark_wood"], loc_xy=(-0.30, 0.10))
    add_gable_roof("rf", 1.85, 1.65, 0.98, 1.48, mats["roof"], mats["dark_wood"], loc_xy=(-0.30, 0.10), overhang=0.24)
    add_windows_and_door("bk", 1.85, 1.65, 0.26, 1.22, mats, loc_xy=(-0.30, 0.10))
    # Brick bread-oven dome + tall chimney + firewood
    add_sphere("oven", 0.62, (0.95, 0.15, 0.68), mats["stone"], segs=12, rings=8, scale=(1, 1, 0.85))
    add_box("oven_glow", (0.28, 0.16, 0.24), (0.95, -0.42, 0.58), mats["glow_forge"])
    add_socket("socket_hearth", (0.95, -0.50, 0.58))
    add_chimney("ch", 0.95, 0.30, 1.05, 1.45, mats)
    add_log_pile("fw", -0.30, -0.95, 0.26, mats)


def build_mine(nation, mats):
    add_tapered_box("rock_mound", 3.1, 2.6, 1.65, 0.52, (0, 0.25, 0), mats["stone"], bevel=0.14, uv_scale=0.45)
    # Timber A-frame shaft entrance (-Y)
    add_box("beam_L", (0.18, 0.20, 1.25), (-0.58, -0.95, 0.62), mats["dark_wood"])
    add_box("beam_R", (0.18, 0.20, 1.25), (0.58, -0.95, 0.62), mats["dark_wood"])
    add_box("beam_T", (1.42, 0.24, 0.20), (0, -0.95, 1.26), mats["dark_wood"])
    add_box("mouth", (0.98, 0.35, 1.08), (0, -0.82, 0.54), mats["cave"])
    add_socket("socket_door", (0, -1.04, 0.54))
    # Wooden ore cart & iron rails
    for ox in (-0.28, 0.28):
        add_box(f"rail_{ox}", (0.06, 1.25, 0.04), (ox, -1.35, 0.04), mats["iron"])
    add_tapered_box("cart", 0.55, 0.68, 0.38, 1.18, (0, -1.48, 0.14), mats["wood"], bevel=0.02)
    add_box("ore_pile", (0.42, 0.48, 0.18), (0, -1.48, 0.54), mats["accent"], bevel=0.04)


def build_smelter(nation, mats):
    add_tapered_box("plinth", 3.0, 2.5, 0.28, 0.95, (0, 0, 0), mats["stone"], bevel=0.03)
    add_box("workshop", (1.75, 1.65, 1.20), (-0.48, 0.10, 0.28 + 0.60), mats["stone"], bevel=0.03)
    add_gable_roof("rf", 1.75, 1.65, 0.90, 1.48, mats["roof"], mats["dark_wood"], loc_xy=(-0.48, 0.10), overhang=0.22)
    add_windows_and_door("sm", 1.75, 1.65, 0.28, 1.20, mats, loc_xy=(-0.48, 0.10))
    # Tall blast furnace stack + glowing molten mouth
    add_cylinder("furnace", 0.62, 0.38, 2.55, (0.88, 0.15, 0.28 + 1.275), mats["stone"], segs=10)
    add_cylinder("furnace_rim", 0.46, 0.44, 0.16, (0.88, 0.15, 2.86), mats["iron"], segs=10)
    add_socket("socket_chimney", (0.88, 0.15, 2.98))
    add_box("hearth", (0.42, 0.20, 0.38), (0.88, -0.45, 0.62), mats["glow_forge"])
    add_socket("socket_hearth", (0.88, -0.54, 0.62))


def build_weaponsmith(nation, mats):
    add_tapered_box("plinth", 3.1, 2.5, 0.26, 0.95, (0, 0, 0), mats["stone"], bevel=0.03)
    add_box("smithy", (1.85, 1.65, 1.25), (-0.45, 0.15, 0.26 + 0.625), mats["wall"], bevel=0.03)
    add_gable_roof("rf", 2.75, 1.75, 1.02, 1.51, mats["roof"], mats["dark_wood"], loc_xy=(0.0, 0.15), overhang=0.24)
    add_windows_and_door("ws", 1.85, 1.65, 0.26, 1.25, mats, loc_xy=(-0.45, 0.15))
    add_chimney("ch", -0.95, 0.55, 1.55, 1.25, mats)
    # Forge hearth + iron anvil under awning
    add_box("forge_b", (0.68, 0.65, 0.65), (0.88, 0.35, 0.26 + 0.325), mats["stone"], bevel=0.02)
    add_box("forge_f", (0.44, 0.44, 0.14), (0.88, 0.35, 0.94), mats["glow_forge"])
    add_socket("socket_hearth", (0.88, 0.18, 0.98))
    add_box("anvil_b", (0.28, 0.24, 0.32), (0.95, -0.45, 0.42), mats["dark_wood"])
    add_box("anvil_t", (0.42, 0.18, 0.16), (0.95, -0.45, 0.64), mats["iron"], bevel=0.02)


def build_storage_yard(nation, mats):
    add_tapered_box("plinth", 3.4, 3.0, 0.20, 0.98, (0, 0, 0), mats["stone"], bevel=0.03, uv_scale=0.5)
    # Timber canopy shelter on back half
    for sx in (-1.35, 0.0, 1.35):
        for sy in (-0.25, 1.15):
            add_box(f"p_{sx}_{sy}", (0.14, 0.14, 1.35), (sx, sy, 0.20 + 0.675), mats["dark_wood"])
    add_gable_roof("canopy", 2.85, 1.55, 0.80, 1.55, mats["roof"], mats["dark_wood"], loc_xy=(0, 0.45), overhang=0.22)
    # Stacked crates & oak barrels
    add_box("crate1", (0.58, 0.58, 0.52), (-0.75, 0.35, 0.46), mats["wood"], bevel=0.02)
    add_box("crate2", (0.52, 0.52, 0.48), (-0.15, 0.45, 0.44), mats["wood"], bevel=0.02)
    add_box("crate3", (0.46, 0.46, 0.42), (-0.45, 0.40, 0.92), mats["wood"], bevel=0.02)
    add_barrel("b1", 0.68, 0.35, 0.20, mats)
    add_barrel("b2", 1.05, 0.15, 0.20, mats)
    add_barrel("b3", 0.82, -0.65, 0.20, mats)
    add_log_pile("st_logs", -0.78, -0.82, 0.20, mats)


def build_residence(nation, mats):
    # 2-story medieval half-timbered overhanging jetty house
    add_tapered_box("plinth", 2.7, 2.5, 0.28, 0.96, (0, 0, 0), mats["stone"], bevel=0.03)
    add_box("ground", (2.05, 1.85, 1.05), (0, 0, 0.28 + 0.525), mats["stone"], bevel=0.025)
    add_box("upper", (2.32, 2.08, 1.05), (0, 0, 1.33 + 0.525), mats["wall"], bevel=0.025)
    add_corner_posts("up", 2.32, 2.08, 1.33, 1.05, mats["dark_wood"])
    add_gable_roof("rf", 2.32, 2.08, 1.15, 2.38, mats["roof"], mats["dark_wood"], overhang=0.28)
    add_windows_and_door("g", 2.05, 1.85, 0.28, 1.05, mats, include_door=True)
    add_windows_and_door("u", 2.32, 2.08, 1.33, 1.05, mats, include_door=False)
    add_chimney("ch", 0.68, 0.48, 2.35, 1.15, mats)


def build_residence_v2(nation, mats):
    """Variation 2: Side-winged courtyard cottage with timber porch annex & front yard barrels."""
    add_tapered_box("plinth", 2.95, 2.45, 0.26, 0.96, (0, 0, 0), mats["stone"], bevel=0.03)
    add_box("main_g", (1.95, 1.80, 1.12), (-0.30, 0.08, 0.26 + 0.56), mats["wall"], bevel=0.025)
    add_corner_posts("m2g", 1.95, 1.80, 0.26, 1.12, mats["dark_wood"], loc_xy=(-0.30, 0.08))
    add_box("main_u", (2.05, 1.90, 0.85), (-0.30, 0.08, 1.38 + 0.425), mats["wall"], bevel=0.025)
    add_gable_roof("rf2", 2.08, 1.92, 1.10, 2.23, mats["roof"], mats["dark_wood"], loc_xy=(-0.30, 0.08), overhang=0.26, rot_z=math.pi * 0.5)
    add_windows_and_door("g2", 1.95, 1.80, 0.26, 1.12, mats, loc_xy=(-0.30, 0.08), include_door=True)
    add_windows_and_door("u2", 2.05, 1.90, 1.38, 0.85, mats, loc_xy=(-0.30, 0.08), include_door=False)
    # Cozy single-story stone & timber side annex on +X
    add_box("annex", (0.95, 1.35, 0.98), (1.02, 0.22, 0.26 + 0.49), mats["stone"], bevel=0.025)
    add_gable_roof("annex_rf", 0.98, 1.38, 0.62, 1.24, mats["roof"], mats["dark_wood"], loc_xy=(1.02, 0.22), overhang=0.18)
    add_chimney("ch2", -0.88, 0.52, 2.22, 1.12, mats)
    add_barrel("res_b1", 0.92, -0.78, 0.26, mats)
    add_log_pile("res_fw", 0.92, -0.98, 0.26, mats)


def build_special(nation, kind, mats):
    if kind in ("dark_temple",):
        add_tapered_box("plinth", 3.4, 3.4, 0.45, 0.90, (0, 0, 0), mats["stone"], bevel=0.04)
        add_cylinder("altar", 1.15, 0.85, 1.25, (0, 0, 1.08), mats["stone"], segs=6)
        add_sphere("orb", 0.48, (0, 0, 2.45), mats["crystal"], segs=10, rings=8)
        for i in range(6):
            ang = i * (math.pi / 3)
            add_cylinder(f"ob_{i}", 0.22, 0.05, 2.25, (math.cos(ang) * 1.35, math.sin(ang) * 1.35, 1.55), mats["roof"], segs=5)
        return
    if kind in ("mushroom_farm", "dark_garden"):
        add_tapered_box("plinth", 3.0, 2.6, 0.24, 0.96, (0, 0, 0), mats["stone"], bevel=0.03)
        add_box("hut", (1.5, 1.4, 1.05), (-0.55, 0.2, 0.76), mats["wall"], bevel=0.025)
        add_gable_roof("rf", 1.5, 1.4, 0.85, 1.29, mats["roof"], mats["dark_wood"], loc_xy=(-0.55, 0.2), overhang=0.22)
        for i, (mx, my, sc) in enumerate([(0.65, 0.45, 0.48), (1.05, -0.25, 0.36), (0.55, -0.58, 0.30)]):
            add_cylinder(f"stem_{i}", sc * 0.28, sc * 0.22, sc * 1.1, (mx, my, 0.24 + sc * 0.55), mats["cloth"], segs=8)
            add_sphere(f"cap_{i}", sc, (mx, my, 0.24 + sc * 1.15), mats["crystal"], segs=10, rings=6, scale=(1, 1, 0.55))
        return
    if kind in ("apiary", "agave_farm"):
        build_farm(nation, mats)
        for i, ox in enumerate((-0.45, 0.0, 0.45)):
            add_cylinder(f"hive_{i}", 0.22, 0.14, 0.42, (ox, -1.05, 0.45), mats["hay"], segs=10)
        return
    # mead_maker, distillery, oil_press, powder_mill
    build_bakery(nation, mats)
    add_barrel("sp_b1", -1.05, -0.78, 0.26, mats)
    add_barrel("sp_b2", -0.62, -0.88, 0.26, mats)


# ── Stylized Sculpted Medieval Unit Builder ──────────────────────────

def build_unit(nation, kind, mats):
    """Build a clean, articulated stylized medieval settler / soldier with helmet, cape, and gear."""
    # Boots & legs
    for side, sx in (("L", -0.11), ("R", 0.11)):
        add_cylinder(f"leg_{side}", 0.075, 0.068, 0.38, (sx, 0, 0.19), mats["leather"], segs=8)
    # Tapered tunic torso
    add_cylinder("torso", 0.20, 0.17, 0.48, (0, 0, 0.60), mats["tunic"], segs=10)
    add_cylinder("belt", 0.195, 0.195, 0.07, (0, 0, 0.46), mats["leather"], segs=10)
    # Shoulders & arms
    for side, sx in (("L", -0.23), ("R", 0.23)):
        add_sphere(f"sh_{side}", 0.085, (sx, 0, 0.78), mats["tunic"], segs=8, rings=6)
        add_cylinder(f"arm_{side}", 0.06, 0.052, 0.32, (sx, -0.04, 0.62), mats["tunic"], segs=8, rot=(0.28, 0, 0))
    # Head
    add_sphere("head", 0.155, (0, 0, 0.99), mats["skin"], segs=12, rings=8)

    if kind == "swordsman":
        # Helmet + crest plume + shield + steel sword
        add_sphere("helm", 0.17, (0, 0, 1.03), mats["metal"], segs=12, rings=8, scale=(1, 1, 0.85))
        add_box("plume", (0.06, 0.28, 0.14), (0, 0.02, 1.18), mats["banner"], bevel=0.02)
        add_cylinder("shield", 0.24, 0.24, 0.05, (-0.30, -0.14, 0.62), mats["banner"], segs=12, rot=(math.pi * 0.5, 0, 0.35))
        add_sphere("shield_boss", 0.07, (-0.31, -0.18, 0.62), mats["metal"], segs=8, rings=6)
        add_box("sword_hilt", (0.14, 0.04, 0.04), (0.28, -0.16, 0.56), mats["accent"])
        add_box("sword_blade", (0.045, 0.02, 0.54), (0.28, -0.24, 0.80), mats["metal"], rot=(-0.35, 0, 0))
        add_box("cape", (0.34, 0.04, 0.50), (0, 0.18, 0.56), mats["banner"], rot=(0.14, 0, 0), bevel=0.01)
    elif kind == "bowman":
        # Hooded cap + recurve bow + arrow quiver
        add_cylinder("hood", 0.17, 0.11, 0.18, (0, 0.02, 1.09), mats["tunic"], segs=10)
        add_cylinder("quiver", 0.07, 0.06, 0.36, (0.08, 0.19, 0.66), mats["leather"], segs=8, rot=(0.15, -0.25, 0))
        add_cylinder("bow_u", 0.025, 0.02, 0.36, (-0.28, -0.16, 0.80), mats["dark_wood"], segs=6, rot=(0.35, 0, 0))
        add_cylinder("bow_l", 0.025, 0.02, 0.36, (-0.28, -0.16, 0.52), mats["dark_wood"], segs=6, rot=(-0.35, 0, 0))
    elif kind == "pioneer":
        # Wide brim hat + backpack + boundary spade
        add_cylinder("hat_brim", 0.24, 0.24, 0.03, (0, 0, 1.09), mats["leather"], segs=12)
        add_cylinder("hat_top", 0.14, 0.11, 0.14, (0, 0, 1.16), mats["leather"], segs=10)
        add_box("pack", (0.26, 0.16, 0.32), (0, 0.18, 0.64), mats["leather"], bevel=0.03)
        add_cylinder("spade_h", 0.025, 0.025, 0.72, (0.28, -0.10, 0.68), mats["dark_wood"], segs=6, rot=(0.18, 0, 0))
        add_box("spade_b", (0.14, 0.03, 0.16), (0.28, -0.16, 1.02), mats["metal"], bevel=0.01)
    else:
        # Settler / worker: cloth cap + shoulder satchel
        add_sphere("cap", 0.165, (0, 0.02, 1.04), mats["cloth"], segs=10, rings=6, scale=(1, 1.05, 0.68))
        add_box("satchel", (0.20, 0.12, 0.22), (0, 0.16, 0.56), mats["leather"], bevel=0.025)


# ── Export & Asset Manifest ──────────────────────────────────────────

BUILDING_BUILDERS = {
    "castle": build_castle,
    "guard_tower": build_guard_tower,
    "barracks": build_barracks,
    "woodcutter": build_woodcutter,
    "woodcutter_v2": build_woodcutter_v2,
    "forester": build_forester,
    "sawmill": build_sawmill,
    "farm": build_farm,
    "farm_v2": build_farm_v2,
    "mill": build_mill,
    "bakery": build_bakery,
    "mine": build_mine,
    "smelter": build_smelter,
    "weaponsmith": build_weaponsmith,
    "storage_yard": build_storage_yard,
    "residence": build_residence,
    "residence_v2": build_residence_v2,
}

VARIATION_BUILDINGS = ["residence_v2", "farm_v2", "woodcutter_v2"]

NATION_BUILDINGS = {
    "romans": ["castle", "guard_tower", "barracks", "woodcutter", "forester", "sawmill", "farm", "mill", "bakery", "mine", "smelter", "weaponsmith", "storage_yard", "residence"],
    "vikings": ["castle", "guard_tower", "barracks", "woodcutter", "forester", "sawmill", "farm", "apiary", "mead_maker", "mine", "smelter", "weaponsmith", "storage_yard", "residence"],
    "mayans": ["castle", "guard_tower", "barracks", "woodcutter", "forester", "sawmill", "farm", "agave_farm", "distillery", "mine", "smelter", "weaponsmith", "storage_yard", "residence"],
    "trojans": ["castle", "guard_tower", "barracks", "woodcutter", "forester", "sawmill", "farm", "oil_press", "powder_mill", "mine", "smelter", "weaponsmith", "storage_yard", "residence"],
    "dark": ["castle", "guard_tower", "barracks", "woodcutter", "forester", "sawmill", "farm", "mushroom_farm", "dark_garden", "dark_temple", "mine", "smelter", "weaponsmith", "storage_yard", "residence"],
}

UNITS = ["swordsman", "bowman", "settler", "pioneer"]


def apply_vertex_grounding():
    """Bake per-vertex ground-contact moss, buried-skirt subsoil shading & vertical AO into COLOR_0."""
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        if len(mesh.vertices) == 0:
            continue
        col_attr = mesh.color_attributes.get("Col")
        if col_attr is None:
            col_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
        world_mat = obj.matrix_world
        for poly in mesh.polygons:
            wn = (world_mat.to_3x3() @ poly.normal).normalized()
            for li in poly.loop_indices:
                v = mesh.vertices[mesh.loops[li].vertex_index]
                wp = world_mat @ v.co
                # Ground-contact earthy moss & dark damp retaining subsoil below Z=0
                g_t = max(0.0, min(1.0, (wp.z + 0.18) / 0.73))
                ground_shade = 0.56 + 0.44 * g_t
                # Downward-facing underside (under roof eaves/overhangs) crevice darkening
                under_shade = 0.62 if wn.z < -0.25 else (1.03 if wn.z > 0.75 else 0.96)
                r = min(1.0, ground_shade * under_shade * (0.94 + 0.06 * g_t))
                g = min(1.0, ground_shade * under_shade * (1.02 - 0.02 * g_t))
                b = min(1.0, ground_shade * under_shade * (0.88 + 0.12 * g_t))
                col_attr.data[li].color = (r, g, b, 1.0)


def join_static_building():
    """Merge static building sub-meshes into 1 multi-material mesh (preserves EMPTY sockets & J_* unit rigs)."""
    has_joints = any(o.name.startswith("J_") for o in bpy.context.scene.objects)
    if has_joints:
        return
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if len(meshes) <= 1:
        return
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    bpy.context.view_layer.objects.active.name = "BuildingMesh"


def export_glb(out_path):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    join_static_building()
    apply_vertex_grounding()
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_colors=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=65,
        export_yup=True,
    )


def render_preview(out_path):
    """Render a quick isometric showcase preview of Roman Castle + Woodcutter + Mill + Swordsman."""
    reset_scene()
    mats = make_nation_mats("romans")

    # Ground plane with painterly grass
    grass_mat = get_pbr_tex_mat("preview_grass", "mat_stone_masonry", roughness=0.9)
    grass_path = os.path.join(ROOT, "assets", "terrain", "terrain_grass.png")
    if os.path.exists(grass_path):
        for n in grass_mat.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image.colorspace_settings.name == "sRGB":
                n.image = load_image(grass_path, "sRGB")
    add_box("ground", (24, 24, 0.1), (0, 0, -0.05), grass_mat, bevel=0, uv_scale=0.18)

    # Build showcase diorama
    build_castle("romans", mats)

    # Shift Woodcutter to (+5, -1)
    before = set(bpy.data.objects)
    build_woodcutter("romans", mats)
    for o in set(bpy.data.objects) - before:
        o.location.x += 4.6
        o.location.y -= 1.2

    # Shift Mill to (-4.4, -0.8)
    before = set(bpy.data.objects)
    build_mill("romans", mats)
    for o in set(bpy.data.objects) - before:
        o.location.x -= 4.4
        o.location.y -= 0.8

    # Shift Swordsman to (0.6, -3.5)
    before = set(bpy.data.objects)
    build_unit("romans", "swordsman", mats)
    for o in set(bpy.data.objects) - before:
        o.location.x += 0.6
        o.location.y -= 3.4

    # Warm sun light + sky world
    sun_data = bpy.data.lights.new("Sun", type="SUN")
    sun_data.energy = 3.2
    sun_data.color = (1.0, 0.94, 0.82)
    sun = bpy.data.objects.new("Sun", sun_data)
    bpy.context.collection.objects.link(sun)
    sun.rotation_euler = Euler((0.72, 0.25, -0.65), "XYZ")

    world = bpy.data.worlds.new("Sky")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.48, 0.66, 0.88, 1.0)
        bg.inputs["Strength"].default_value = 0.7

    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 42
    cam = bpy.data.objects.new("Cam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = Vector((7.5, -11.5, 7.2))
    direction = Vector((0.0, -0.5, 1.2)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = False
    scene.cycles.samples = 24
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    do_preview = "--preview" in argv
    buildings_only = "--buildings-only" in argv

    total = 0
    max_kb = 0.0
    for nation, b_list in NATION_BUILDINGS.items():
        full_list = list(b_list) + VARIATION_BUILDINGS
        for kind in full_list:
            reset_scene()
            mats = make_nation_mats(nation)
            if kind in BUILDING_BUILDERS:
                BUILDING_BUILDERS[kind](nation, mats)
            else:
                build_special(nation, kind, mats)
            out = os.path.join(MODELS_DIR, nation, "buildings", f"{kind}.glb")
            export_glb(out)
            kb = os.path.getsize(out) / 1024.0
            max_kb = max(max_kb, kb)
            total += 1
        if buildings_only:
            print(f"[Blender] Generated {nation}: {len(full_list)} buildings incl. variations (max so far: {max_kb:.1f} KB)")
            continue
        for uk in UNITS:
            reset_scene()
            mats = make_nation_mats(nation)
            build_unit(nation, uk, mats)
            out = os.path.join(MODELS_DIR, nation, "units", f"{uk}.glb")
            export_glb(out)
            kb = os.path.getsize(out) / 1024.0
            max_kb = max(max_kb, kb)
            total += 1
        print(f"[Blender] Generated {nation}: {len(full_list)} buildings + {len(UNITS)} units (max so far: {max_kb:.1f} KB)")

    print(f"\n✅ Blender generated {total} PBR-textured .glb models (max size: {max_kb:.1f} KB)")

    if do_preview:
        prev_path = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/cbc38d3e-23dc-4e16-9ed4-357c6535e26e/blender_medieval_preview.png"
        render_preview(prev_path)
        print(f"Rendered preview to {prev_path}")


if __name__ == "__main__":
    main()
