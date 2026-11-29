"""
S4WN — Blender 4.0 Settlers-IV Style 3D Resource Models & Painterly PBR Textures

Generates all 19 recognizable 3D resource .glb models under assets/models/resources/
with custom synthesized painterly PBR albedo + normal textures and baked vertex AO:
  wood, iron_ore, coal, gold, stone, sulfur, fish, grain, meat, water,
  honey, planks, tools, weapons, bread, flour, iron_ingots, mead, wine

Usage:
  blender --background --python scripts/blender/build_resources.py
"""

import math
import os
import sys
import numpy as np
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import build_blender_assets as gen

RES_MODELS_DIR = os.path.join(gen.MODELS_DIR, "resources")
RES_TEX_DIR = os.path.join(SCRIPT_DIR, "textures", "resources")
os.makedirs(RES_MODELS_DIR, exist_ok=True)
os.makedirs(RES_TEX_DIR, exist_ok=True)


# ── Painterly Procedural Texture Generator (256x256 Albedo + Sobel Normal) ──
def _fbm(w, h, seed, freq_x=6.0, freq_y=6.0, octaves=4):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h
    acc = np.zeros((h, w), dtype=np.float32)
    amp = 0.5
    fx, fy = freq_x, freq_y
    for _ in range(octaves):
        px = rng.uniform(0, 2 * math.pi)
        py = rng.uniform(0, 2 * math.pi)
        acc += amp * (
            np.sin(2 * math.pi * (u * fx) + px) * np.cos(2 * math.pi * (v * fy) + py)
            + 0.5 * np.sin(2 * math.pi * (u * fx * 1.3 + v * fy * 0.7) + px)
        )
        fx *= 2.0
        fy *= 2.0
        amp *= 0.5
    acc = (acc - acc.min()) / (acc.max() - acc.min() + 1e-6)
    return acc


def _save_image_rgb(path, rgb_u8):
    h, w, _ = rgb_u8.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = rgb_u8.astype(np.float32) / 255.0
    img = bpy.data.images.new(os.path.basename(path), width=w, height=h, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path
    img.file_format = "JPEG"
    img.save()
    bpy.data.images.remove(img)


def _save_normal_from_height(path, height_f32, strength=2.6):
    gx = (np.roll(height_f32, -1, axis=1) - np.roll(height_f32, 1, axis=1)) * strength
    gy = (np.roll(height_f32, -1, axis=0) - np.roll(height_f32, 1, axis=0)) * strength
    nz = np.ones_like(gx)
    norm = np.sqrt(gx * gx + gy * gy + nz * nz) + 1e-6
    nx = (-gx / norm) * 0.5 + 0.5
    ny = (-gy / norm) * 0.5 + 0.5
    nz = (nz / norm) * 0.5 + 0.5
    rgb = np.stack([nx, ny, nz], axis=-1)
    _save_image_rgb(path, np.clip(rgb * 255.0, 0, 255).astype(np.uint8))


def _mix_color(c0, c1, t):
    t3 = t[:, :, None]
    return np.clip((c0 * (1.0 - t3) + c1 * t3) * 255.0, 0, 255).astype(np.uint8)


def ensure_resource_textures():
    """Generate painterly 256x256 albedo + normal pairs for all resource materials."""
    sz = 256
    yy, xx = np.mgrid[0:sz, 0:sz].astype(np.float32)
    u = xx / sz
    v = yy / sz

    specs = {}

    # 1. Oak bark (vertical furrowed ridges)
    bark_h = 0.65 * _fbm(sz, sz, 11, 18.0, 3.0) + 0.35 * _fbm(sz, sz, 12, 36.0, 8.0)
    specs["bark"] = (_mix_color(np.array([0.20, 0.12, 0.06]), np.array([0.46, 0.30, 0.16]), bark_h), bark_h, 3.2)

    # 2. Cut wood end-grain rings
    r = np.sqrt((u - 0.5) ** 2 + (v - 0.5) ** 2) * 2.0
    rings = 0.5 + 0.5 * np.sin(r * 28.0 + _fbm(sz, sz, 13, 5.0, 5.0) * 3.0)
    specs["log_end"] = (_mix_color(np.array([0.62, 0.44, 0.24]), np.array([0.86, 0.72, 0.48]), rings), rings, 1.4)

    # 3. Sawn wood planks (horizontal grain + board seams)
    grain = _fbm(sz, sz, 14, 3.0, 22.0)
    seams = (np.abs(np.sin(v * math.pi * 4.0)) > 0.06).astype(np.float32)
    plank_h = grain * 0.75 + seams * 0.25
    specs["planks"] = (_mix_color(np.array([0.48, 0.31, 0.16]), np.array([0.82, 0.63, 0.36]), plank_h), plank_h, 2.2)

    # 4. Cut limestone / stone blocks
    stone_n = _fbm(sz, sz, 15, 7.0, 7.0)
    speck = _fbm(sz, sz, 16, 28.0, 28.0)
    stone_h = 0.7 * stone_n + 0.3 * speck
    specs["stone"] = (_mix_color(np.array([0.46, 0.45, 0.42]), np.array([0.74, 0.72, 0.67]), stone_h), stone_h, 2.8)

    # 5. Coal anthracite (dark jagged facets)
    coal_h = _fbm(sz, sz, 17, 12.0, 12.0)
    specs["coal"] = (_mix_color(np.array([0.05, 0.05, 0.07]), np.array([0.20, 0.22, 0.26]), coal_h), coal_h, 3.6)

    # 6. Iron ore (slate rock + rusty hematite veins)
    ore_h = _fbm(sz, sz, 18, 9.0, 9.0)
    vein = np.clip((_fbm(sz, sz, 19, 14.0, 14.0) - 0.55) * 3.2, 0.0, 1.0)
    base_ore = np.array([0.26, 0.25, 0.27]) * (1.0 - ore_h[:, :, None]) + np.array([0.45, 0.43, 0.46]) * ore_h[:, :, None]
    rust = np.array([0.64, 0.28, 0.14])
    ore_rgb = np.clip((base_ore * (1.0 - vein[:, :, None]) + rust * vein[:, :, None]) * 255.0, 0, 255).astype(np.uint8)
    specs["iron_ore"] = (ore_rgb, ore_h * 0.7 + vein * 0.3, 3.4)

    # 7. Forged iron ingots (brushed hammer-scale steel)
    iron_h = 0.6 * _fbm(sz, sz, 20, 16.0, 6.0) + 0.4 * _fbm(sz, sz, 21, 30.0, 30.0)
    specs["iron_metal"] = (_mix_color(np.array([0.34, 0.37, 0.42]), np.array([0.66, 0.70, 0.76]), iron_h), iron_h, 2.0)

    # 8. Gold bullion (brushed warm metallic gold)
    gold_h = _fbm(sz, sz, 22, 14.0, 4.0)
    specs["gold_metal"] = (_mix_color(np.array([0.80, 0.58, 0.10]), np.array([1.00, 0.85, 0.28]), gold_h), gold_h, 1.2)

    # 9. Sulfur crystal (bright lemon-yellow crystalline facets)
    sulf_h = _fbm(sz, sz, 23, 10.0, 10.0)
    specs["sulfur"] = (_mix_color(np.array([0.74, 0.68, 0.08]), np.array([0.99, 0.96, 0.24]), sulf_h), sulf_h, 2.6)

    # 10. Woven wicker basket
    weave = 0.5 + 0.5 * np.sin(u * math.pi * 24.0) * np.sin(v * math.pi * 16.0)
    wicker_h = 0.7 * weave + 0.3 * _fbm(sz, sz, 24, 12.0, 12.0)
    specs["wicker"] = (_mix_color(np.array([0.46, 0.30, 0.14]), np.array([0.78, 0.58, 0.30]), wicker_h), wicker_h, 2.8)

    # 11. Silver trout fish scales
    scales = 0.5 + 0.5 * np.sin(u * math.pi * 32.0) * np.cos(v * math.pi * 22.0)
    fish_h = 0.6 * scales + 0.4 * _fbm(sz, sz, 25, 6.0, 12.0)
    specs["fish"] = (_mix_color(np.array([0.32, 0.52, 0.68]), np.array([0.78, 0.88, 0.94]), fish_h), fish_h, 1.8)

    # 12. Golden wheat stalks
    wheat_h = 0.7 * _fbm(sz, sz, 26, 26.0, 4.0) + 0.3 * (0.5 + 0.5 * np.sin(u * math.pi * 40.0))
    specs["wheat"] = (_mix_color(np.array([0.64, 0.48, 0.12]), np.array([0.96, 0.82, 0.30]), wheat_h), wheat_h, 2.5)

    # 13. Glazed roast ham / meat
    meat_h = _fbm(sz, sz, 27, 8.0, 8.0)
    specs["meat"] = (_mix_color(np.array([0.52, 0.14, 0.10]), np.array([0.84, 0.34, 0.22]), meat_h), meat_h, 1.8)

    # 14. Crusty golden sourdough bread with flour dust
    bread_h = _fbm(sz, sz, 28, 10.0, 10.0)
    dust = np.clip((_fbm(sz, sz, 29, 6.0, 6.0) - 0.62) * 3.0, 0.0, 0.7)
    base_bread = np.array([0.58, 0.32, 0.11]) * (1.0 - bread_h[:, :, None]) + np.array([0.88, 0.62, 0.26]) * bread_h[:, :, None]
    bread_rgb = np.clip((base_bread * (1.0 - dust[:, :, None]) + np.array([0.96, 0.93, 0.86]) * dust[:, :, None]) * 255.0, 0, 255).astype(np.uint8)
    specs["bread"] = (bread_rgb, bread_h, 2.2)

    # 15. Burlap flour sack
    burlap = 0.5 + 0.25 * np.sin(u * math.pi * 48.0) + 0.25 * np.sin(v * math.pi * 48.0)
    sack_h = 0.55 * burlap + 0.45 * _fbm(sz, sz, 30, 8.0, 8.0)
    specs["burlap"] = (_mix_color(np.array([0.74, 0.68, 0.56]), np.array([0.94, 0.90, 0.82]), sack_h), sack_h, 2.0)

    # 16. Terracotta amphora clay
    clay_h = 0.65 * _fbm(sz, sz, 31, 6.0, 14.0) + 0.35 * (0.5 + 0.5 * np.sin(v * math.pi * 24.0))
    specs["terracotta"] = (_mix_color(np.array([0.60, 0.27, 0.16]), np.array([0.82, 0.44, 0.28]), clay_h), clay_h, 1.6)

    # 17. Oak barrel staves
    stave = (np.abs(np.sin(u * math.pi * 8.0)) > 0.08).astype(np.float32)
    barrel_h = 0.65 * _fbm(sz, sz, 32, 20.0, 4.0) + 0.35 * stave
    specs["barrel"] = (_mix_color(np.array([0.34, 0.20, 0.09]), np.array([0.66, 0.44, 0.22]), barrel_h), barrel_h, 2.6)

    # 18. Glazed honey crock & golden honey
    honey_h = _fbm(sz, sz, 33, 6.0, 6.0)
    specs["honey"] = (_mix_color(np.array([0.82, 0.50, 0.06]), np.array([0.99, 0.78, 0.16]), honey_h), honey_h, 1.0)

    paths = {}
    for key, (rgb_u8, h_f32, strength) in specs.items():
        alb_p = os.path.join(RES_TEX_DIR, f"{key}_albedo.jpg")
        nrm_p = os.path.join(RES_TEX_DIR, f"{key}_normal.jpg")
        if not os.path.exists(alb_p):
            _save_image_rgb(alb_p, rgb_u8)
        if not os.path.exists(nrm_p):
            _save_normal_from_height(nrm_p, h_f32, strength)
        paths[key] = (alb_p, nrm_p)
    return paths


def make_res_mat(name, tex_paths, key, roughness=0.72, metallic=0.0, tint=None, normal_strength=0.8):
    alb_p, nrm_p = tex_paths[key]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    img_alb = nt.nodes.new("ShaderNodeTexImage")
    img_alb.image = bpy.data.images.load(alb_p, check_existing=True)
    nt.links.new(tex_coord.outputs["UV"], img_alb.inputs["Vector"])

    if tint is not None:
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["B"].default_value = tint
        nt.links.new(img_alb.outputs["Color"], mix.inputs["A"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    else:
        nt.links.new(img_alb.outputs["Color"], bsdf.inputs["Base Color"])

    img_nrm = nt.nodes.new("ShaderNodeTexImage")
    img_nrm.image = bpy.data.images.load(nrm_p, check_existing=True)
    img_nrm.image.colorspace_settings.name = "Non-Color"
    nt.links.new(tex_coord.outputs["UV"], img_nrm.inputs["Vector"])

    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = normal_strength
    nt.links.new(img_nrm.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_simple_mat(name, rgba, roughness=0.65, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def finalize_and_export(name, out_path):
    """Join all mesh objects, ensure UVs + vertex AO, ground on Z=0, and export GLB."""
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No meshes generated for {name}")

    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = f"res_{name}"

    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Smart UV projection so painterly textures wrap cleanly
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.cube_project(cube_size=0.8)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Ground cleanly on Z = 0 and center X/Y
    mesh = obj.data
    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    zs = [v.co.z for v in mesh.vertices]
    cx = 0.5 * (min(xs) + max(xs))
    cy = 0.5 * (min(ys) + max(ys))
    min_z = min(zs)
    max_z = max(zs)
    height = max(0.05, max_z - min_z)
    for v in mesh.vertices:
        v.co.x -= cx
        v.co.y -= cy
        v.co.z -= min_z

    # Subtle bottom-to-top painterly vertex AO (COLOR_0)
    vcol = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index]
            t = max(0.0, min(1.0, v.co.z / height))
            ao = 0.72 + 0.28 * t
            vcol.data[li].color = (ao, ao, ao, 1.0)
    mesh.update()

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=False,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=85,
        export_yup=True,
    )
    kb = os.path.getsize(out_path) / 1024.0
    print(f"  [OK] {name:12s} -> {out_path} ({kb:.1f} KB, {len(mesh.vertices)} verts)")


# ── 19 Settlers-IV Style Resource Builders ────────────────────────────

def build_wood(tex):
    bark = make_res_mat("wood_bark", tex, "bark", roughness=0.88)
    end_g = make_res_mat("wood_end", tex, "log_end", roughness=0.76)
    rope = make_simple_mat("hemp_rope", (0.72, 0.58, 0.34, 1.0), roughness=0.9)
    # 3 stacked logs (2 bottom, 1 top)
    for (x, z) in ((-0.17, 0.16), (0.17, 0.16), (0.0, 0.43)):
        gen.add_cylinder("log", 0.155, 0.15, 0.86, (x, 0, z), bark, rot=(math.pi / 2, 0, 0), segs=12)
        for ey in (-0.435, 0.435):
            gen.add_cylinder("log_cap", 0.145, 0.145, 0.015, (x, ey, z), end_g, rot=(math.pi / 2, 0, 0), segs=12)
    # Rope bands tying the bundle
    for ry in (-0.22, 0.22):
        gen.add_box("rope_band", (0.66, 0.055, 0.055), (0, ry, 0.27), rope, bevel=0.015)


def build_planks(tex):
    plank_m = make_res_mat("sawn_planks", tex, "planks", roughness=0.72)
    strap = make_simple_mat("iron_strap", (0.22, 0.22, 0.24, 1.0), roughness=0.5, metallic=0.7)
    # 3 layers of neatly stacked sawn boards
    for layer in range(3):
        z = 0.06 + layer * 0.115
        for ox in (-0.17, 0.17):
            gen.add_box(f"plank_{layer}_{ox}", (0.30, 0.90, 0.095), (ox, 0, z), plank_m, bevel=0.012)
    for sy in (-0.26, 0.26):
        gen.add_box("strap", (0.68, 0.05, 0.38), (0, sy, 0.19), strap, bevel=0.008)


def build_stone(tex):
    stone_m = make_res_mat("cut_stone", tex, "stone", roughness=0.86)
    dark_st = make_res_mat("cut_stone_b", tex, "stone", roughness=0.90, tint=(0.86, 0.85, 0.82, 1.0))
    # 2 dressed ashlar limestone blocks + smaller capstone
    gen.add_box("block_1", (0.42, 0.62, 0.28), (-0.18, 0.0, 0.14), stone_m, bevel=0.03)
    gen.add_box("block_2", (0.38, 0.56, 0.26), (0.21, 0.04, 0.13), dark_st, rot=(0, 0, 0.14), bevel=0.03)
    gen.add_box("block_3", (0.44, 0.42, 0.24), (0.0, -0.02, 0.39), stone_m, rot=(0, 0, -0.18), bevel=0.03)


def build_coal(tex):
    coal_m = make_res_mat("coal_lump", tex, "coal", roughness=0.38, metallic=0.15)
    # Faceted mound of glossy anthracite lumps
    lumps = [
        (0.0, 0.0, 0.16, 0.28, (1.15, 1.05, 0.82)),
        (-0.22, -0.14, 0.12, 0.20, (1.0, 0.9, 0.78)),
        (0.22, -0.10, 0.13, 0.21, (0.95, 1.1, 0.80)),
        (-0.14, 0.22, 0.12, 0.19, (1.1, 0.85, 0.85)),
        (0.18, 0.20, 0.11, 0.18, (0.9, 1.0, 0.8)),
        (0.02, 0.04, 0.36, 0.22, (1.0, 0.92, 0.88)),
    ]
    for i, (x, y, z, rad, sc) in enumerate(lumps):
        gen.add_sphere(f"coal_{i}", rad, (x, y, z), coal_m, segs=6, rings=4, scale=sc)


def build_iron_ore(tex):
    ore_m = make_res_mat("iron_ore_rock", tex, "iron_ore", roughness=0.68, metallic=0.25)
    nugget = make_res_mat("iron_nugget", tex, "iron_metal", roughness=0.35, metallic=0.85)
    gen.add_sphere("ore_main", 0.34, (0, 0, 0.24), ore_m, segs=7, rings=5, scale=(1.15, 0.95, 0.85))
    gen.add_sphere("ore_side", 0.23, (0.24, 0.16, 0.16), ore_m, segs=6, rings=4, scale=(1.0, 1.1, 0.8))
    gen.add_sphere("ore_top", 0.20, (-0.16, -0.14, 0.30), ore_m, segs=6, rings=4, scale=(0.95, 0.9, 0.95))
    # Metallic iron veins/nuggets poking out
    for (x, y, z) in ((0.18, -0.22, 0.28), (-0.22, 0.12, 0.24), (0.05, 0.10, 0.48)):
        gen.add_box("iron_vein", (0.14, 0.12, 0.12), (x, y, z), nugget, rot=(0.4, 0.5, 0.3), bevel=0.02)


def _add_ingot(name, loc, mat, rot_z=0.0):
    # Classic trapezoidal bullion ingot (wider base, narrower top)
    obj = gen.add_cylinder(name, 0.24, 0.16, 0.16, loc, mat, rot=(0, 0, math.pi / 4 + rot_z), segs=4)
    obj.scale = Vector((1.75, 0.78, 1.0))
    return obj


def build_gold(tex):
    gold_m = make_res_mat("gold_bullion", tex, "gold_metal", roughness=0.20, metallic=0.95, normal_strength=0.35)
    # 3 stacked gleaming gold bars in a pyramid
    _add_ingot("gold_1", (0.0, -0.16, 0.08), gold_m)
    _add_ingot("gold_2", (0.0, 0.16, 0.08), gold_m)
    _add_ingot("gold_3", (0.0, 0.0, 0.24), gold_m, rot_z=0.06)


def build_iron_ingots(tex):
    iron_m = make_res_mat("forged_iron", tex, "iron_metal", roughness=0.34, metallic=0.88, normal_strength=0.6)
    _add_ingot("iron_1", (0.0, -0.16, 0.08), iron_m)
    _add_ingot("iron_2", (0.0, 0.16, 0.08), iron_m)
    _add_ingot("iron_3", (0.0, 0.0, 0.24), iron_m, rot_z=-0.05)


def build_sulfur(tex):
    sulf_m = make_res_mat("sulfur_crys", tex, "sulfur", roughness=0.28, metallic=0.08)
    base_m = make_res_mat("brimstone", tex, "coal", roughness=0.85)
    gen.add_sphere("brimstone_base", 0.34, (0, 0, 0.12), base_m, segs=7, rings=4, scale=(1.1, 1.0, 0.45))
    # Bright lemon-yellow crystal prisms sprouting upward
    crystals = [
        (0.0, 0.0, 0.34, 0.14, 0.56, (0.05, -0.05, 0.2)),
        (-0.18, 0.10, 0.28, 0.11, 0.42, (0.28, -0.22, 0.6)),
        (0.19, -0.08, 0.27, 0.12, 0.40, (-0.25, 0.26, 1.1)),
        (0.06, 0.20, 0.24, 0.10, 0.36, (0.30, 0.18, 0.4)),
        (-0.14, -0.18, 0.24, 0.10, 0.34, (-0.22, -0.25, 0.9)),
    ]
    for i, (x, y, z, r, h, rot) in enumerate(crystals):
        gen.add_cylinder(f"sulf_{i}", r, 0.02, h, (x, y, z), sulf_m, rot=rot, segs=5)


def build_fish(tex):
    wicker = make_res_mat("fish_wicker", tex, "wicker", roughness=0.85)
    fish_m = make_res_mat("trout_scales", tex, "fish", roughness=0.28, metallic=0.25)
    eye_m = make_simple_mat("fish_eye", (0.04, 0.04, 0.05, 1.0), roughness=0.15)
    # Round woven wicker basket
    gen.add_cylinder("basket_body", 0.28, 0.35, 0.32, (0, 0, 0.16), wicker, segs=14)
    gen.add_cylinder("basket_rim", 0.37, 0.37, 0.06, (0, 0, 0.32), wicker, segs=14)
    # 2 sculpted fish poking out of the basket
    for idx, (ox, oy, oz, yaw, tilt) in enumerate(((-0.08, -0.04, 0.40, 0.35, 0.45), (0.10, 0.06, 0.38, -0.55, 0.35))):
        gen.add_sphere(f"fish_body_{idx}", 0.16, (ox, oy, oz), fish_m, segs=10, rings=6, scale=(0.65, 1.75, 0.82))
        gen.add_cylinder(f"fish_tail_{idx}", 0.12, 0.02, 0.16, (ox, oy + 0.28, oz + 0.08), fish_m, rot=(math.pi / 2 - tilt, 0, yaw), segs=4)
        gen.add_sphere(f"fish_eye_{idx}", 0.024, (ox - 0.07, oy - 0.18, oz + 0.04), eye_m, segs=6, rings=4)


def build_grain(tex):
    wheat = make_res_mat("wheat_sheaf", tex, "wheat", roughness=0.82)
    twine = make_simple_mat("wheat_twine", (0.58, 0.18, 0.12, 1.0), roughness=0.85)
    # Hourglass golden wheat sheaf (flared bottom + cinched waist + golden heads top)
    gen.add_cylinder("sheaf_bot", 0.32, 0.16, 0.34, (0, 0, 0.17), wheat, segs=12)
    gen.add_cylinder("sheaf_top", 0.16, 0.36, 0.42, (0, 0, 0.53), wheat, segs=12)
    gen.add_sphere("sheaf_crown", 0.34, (0, 0, 0.72), wheat, segs=12, rings=6, scale=(1.0, 1.0, 0.45))
    gen.add_cylinder("sheaf_tie", 0.185, 0.185, 0.07, (0, 0, 0.34), twine, segs=12)


def build_meat(tex):
    meat_m = make_res_mat("roast_ham", tex, "meat", roughness=0.40)
    board = make_res_mat("meat_board", tex, "planks", roughness=0.80)
    bone = make_simple_mat("ham_bone", (0.94, 0.91, 0.84, 1.0), roughness=0.65)
    # Wooden butcher's board
    gen.add_cylinder("platter", 0.40, 0.38, 0.06, (0, 0, 0.03), board, segs=12)
    # Plump glazed medieval ham haunch
    gen.add_sphere("ham_body", 0.28, (-0.04, 0, 0.24), meat_m, segs=12, rings=8, scale=(1.32, 0.92, 0.82))
    # Protruding white bone + knuckle
    gen.add_cylinder("bone_shaft", 0.055, 0.048, 0.32, (0.32, 0, 0.24), bone, rot=(0, math.pi / 2, 0), segs=8)
    gen.add_sphere("bone_knuckle1", 0.068, (0.48, 0.04, 0.25), bone, segs=8, rings=6)
    gen.add_sphere("bone_knuckle2", 0.068, (0.48, -0.04, 0.23), bone, segs=8, rings=6)


def build_water(tex):
    stave = make_res_mat("bucket_wood", tex, "barrel", roughness=0.78)
    hoop = make_res_mat("bucket_iron", tex, "iron_metal", roughness=0.40, metallic=0.85)
    water = make_simple_mat("bucket_water", (0.18, 0.56, 0.92, 1.0), roughness=0.08, metallic=0.1)
    # Oak stave bucket
    gen.add_cylinder("bucket_body", 0.25, 0.33, 0.52, (0, 0, 0.26), stave, segs=14)
    gen.add_cylinder("hoop_bot", 0.275, 0.285, 0.055, (0, 0, 0.12), hoop, segs=14)
    gen.add_cylinder("hoop_top", 0.325, 0.335, 0.055, (0, 0, 0.42), hoop, segs=14)
    # Shimmering water surface
    gen.add_cylinder("water_top", 0.295, 0.295, 0.04, (0, 0, 0.50), water, segs=14)
    # Arched iron handle
    for side in (-1, 1):
        gen.add_cylinder(f"handle_s_{side}", 0.022, 0.022, 0.26, (side * 0.32, 0, 0.62), hoop, rot=(0, side * 0.25, 0), segs=6)
    gen.add_cylinder("handle_top", 0.024, 0.024, 0.56, (0, 0, 0.74), hoop, rot=(0, math.pi / 2, 0), segs=6)


def build_honey(tex):
    crock = make_res_mat("honey_crock", tex, "terracotta", roughness=0.52, tint=(0.95, 0.78, 0.52, 1.0))
    honey = make_res_mat("golden_honey", tex, "honey", roughness=0.15)
    cork = make_res_mat("honey_cork", tex, "bark", roughness=0.90)
    # Round glazed earthenware honey pot
    gen.add_sphere("pot_belly", 0.32, (0, 0, 0.28), crock, segs=14, rings=10, scale=(1.0, 1.0, 0.92))
    gen.add_cylinder("pot_neck", 0.20, 0.22, 0.14, (0, 0, 0.54), crock, segs=14)
    gen.add_cylinder("pot_lip", 0.24, 0.24, 0.06, (0, 0, 0.60), honey, segs=14)
    gen.add_cylinder("pot_cork", 0.15, 0.18, 0.12, (0, 0, 0.66), cork, segs=10)
    # Dripping golden honey blobs on rim
    for ang in (0.4, 2.2, 4.1):
        gen.add_sphere("drip", 0.055, (math.cos(ang) * 0.23, math.sin(ang) * 0.23, 0.52), honey, segs=8, rings=6, scale=(0.8, 0.8, 1.5))


def build_tools(tex):
    crate = make_res_mat("tool_crate", tex, "planks", roughness=0.78)
    handle = make_res_mat("tool_handle", tex, "bark", roughness=0.82)
    steel = make_res_mat("tool_steel", tex, "iron_metal", roughness=0.30, metallic=0.88)
    # Open wooden toolbox
    gen.add_box("box_base", (0.64, 0.44, 0.26), (0, 0, 0.13), crate, bevel=0.02)
    # Hammer protruding at an angle
    gen.add_cylinder("hammer_h", 0.036, 0.034, 0.54, (-0.12, 0.02, 0.36), handle, rot=(0.15, -0.35, 0), segs=8)
    gen.add_box("hammer_head", (0.24, 0.11, 0.12), (-0.21, 0.06, 0.60), steel, rot=(0.15, -0.35, 0), bevel=0.015)
    # Pickaxe protruding on the right
    gen.add_cylinder("pick_h", 0.034, 0.034, 0.56, (0.14, -0.02, 0.36), handle, rot=(-0.12, 0.38, 0), segs=8)
    gen.add_box("pick_head", (0.36, 0.07, 0.08), (0.24, -0.06, 0.60), steel, rot=(-0.12, 0.38, 0.1), bevel=0.015)


def build_weapons(tex):
    wood_s = make_res_mat("shield_wood", tex, "planks", roughness=0.72, tint=(0.76, 0.26, 0.22, 1.0))
    steel = make_res_mat("sword_blade", tex, "iron_metal", roughness=0.22, metallic=0.92)
    brass = make_res_mat("sword_guard", tex, "gold_metal", roughness=0.28, metallic=0.90)
    leather = make_simple_mat("sword_grip", (0.24, 0.13, 0.07, 1.0), roughness=0.80)
    # Round wooden-and-iron buckler shield resting slightly angled
    gen.add_cylinder("shield_disc", 0.38, 0.38, 0.07, (0, 0, 0.14), wood_s, rot=(0.35, 0, 0), segs=16)
    gen.add_sphere("shield_boss", 0.11, (0, -0.03, 0.18), steel, segs=10, rings=6, scale=(1.0, 1.0, 0.6))
    # Gleaming broadsword resting across the shield
    gen.add_box("blade", (0.10, 0.68, 0.03), (0.04, 0.14, 0.30), steel, rot=(0.35, 0.0, -0.55), bevel=0.008)
    gen.add_box("guard", (0.28, 0.055, 0.055), (-0.16, -0.14, 0.22), brass, rot=(0.35, 0.0, -0.55), bevel=0.01)
    gen.add_cylinder("grip", 0.03, 0.03, 0.18, (-0.23, -0.23, 0.19), leather, rot=(math.pi / 2 + 0.35, 0, -0.55), segs=8)
    gen.add_sphere("pommel", 0.05, (-0.30, -0.32, 0.16), brass, segs=8, rings=6)


def build_bread(tex):
    bread_m = make_res_mat("sourdough", tex, "bread", roughness=0.80)
    board = make_res_mat("baker_board", tex, "planks", roughness=0.82)
    gen.add_box("baker_tray", (0.76, 0.56, 0.05), (0, 0, 0.025), board, bevel=0.01)
    # 2 plump golden scored sourdough loaves
    gen.add_sphere("loaf_1", 0.24, (-0.14, -0.06, 0.17), bread_m, segs=12, rings=8, scale=(1.22, 0.86, 0.68))
    gen.add_sphere("loaf_2", 0.22, (0.16, 0.08, 0.20), bread_m, segs=12, rings=8, scale=(1.15, 0.85, 0.72))


def build_flour(tex):
    sack = make_res_mat("flour_burlap", tex, "burlap", roughness=0.92)
    twine = make_simple_mat("sack_twine", (0.48, 0.32, 0.16, 1.0), roughness=0.9)
    # Plump bottom-heavy grain/flour sack cinched at neck
    gen.add_sphere("sack_body", 0.34, (0, 0, 0.27), sack, segs=14, rings=10, scale=(1.05, 0.92, 0.96))
    gen.add_cylinder("sack_neck", 0.13, 0.22, 0.16, (0, 0, 0.62), sack, segs=10)
    gen.add_cylinder("sack_tie", 0.145, 0.145, 0.05, (0, 0, 0.55), twine, segs=12)


def build_mead(tex):
    stave = make_res_mat("mead_barrel", tex, "barrel", roughness=0.74)
    hoop = make_res_mat("mead_hoop", tex, "iron_metal", roughness=0.38, metallic=0.85)
    bung = make_simple_mat("mead_bung", (0.88, 0.66, 0.18, 1.0), roughness=0.45)
    # Chubby bulging medieval oak cask
    gen.add_cylinder("cask_bot", 0.26, 0.33, 0.32, (0, 0, 0.16), stave, segs=14)
    gen.add_cylinder("cask_top", 0.33, 0.26, 0.32, (0, 0, 0.48), stave, segs=14)
    gen.add_cylinder("cask_hoop1", 0.305, 0.315, 0.055, (0, 0, 0.14), hoop, segs=14)
    gen.add_cylinder("cask_hoop2", 0.315, 0.305, 0.055, (0, 0, 0.50), hoop, segs=14)
    gen.add_cylinder("cask_bung", 0.055, 0.055, 0.08, (0, -0.33, 0.32), bung, rot=(math.pi / 2, 0, 0), segs=8)


def build_wine(tex):
    clay = make_res_mat("wine_amphora", tex, "terracotta", roughness=0.62)
    wax = make_simple_mat("wine_seal", (0.58, 0.09, 0.16, 1.0), roughness=0.32)
    # Classic Roman two-handled terracotta wine amphora
    gen.add_cylinder("amp_foot", 0.13, 0.18, 0.12, (0, 0, 0.06), clay, segs=14)
    gen.add_sphere("amp_belly", 0.28, (0, 0, 0.34), clay, segs=14, rings=10, scale=(0.95, 0.95, 1.18))
    gen.add_cylinder("amp_neck", 0.11, 0.10, 0.24, (0, 0, 0.66), clay, segs=14)
    gen.add_cylinder("amp_lip", 0.15, 0.15, 0.05, (0, 0, 0.78), clay, segs=14)
    gen.add_cylinder("amp_wax", 0.095, 0.095, 0.06, (0, 0, 0.81), wax, segs=12)
    # Twin curved amphora handles
    for side in (-1, 1):
        gen.add_box(f"amp_h_top_{side}", (0.14, 0.045, 0.045), (side * 0.16, 0, 0.68), clay, bevel=0.01)
        gen.add_box(f"amp_h_side_{side}", (0.045, 0.045, 0.24), (side * 0.23, 0, 0.56), clay, rot=(0, side * 0.15, 0), bevel=0.01)


BUILDERS = {
    "wood": build_wood,
    "iron_ore": build_iron_ore,
    "coal": build_coal,
    "gold": build_gold,
    "stone": build_stone,
    "sulfur": build_sulfur,
    "fish": build_fish,
    "grain": build_grain,
    "meat": build_meat,
    "water": build_water,
    "honey": build_honey,
    "planks": build_planks,
    "tools": build_tools,
    "weapons": build_weapons,
    "bread": build_bread,
    "flour": build_flour,
    "iron_ingots": build_iron_ingots,
    "mead": build_mead,
    "wine": build_wine,
}


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def main():
    print(f"Generating painterly textures & 19 Settlers-IV 3D resource GLBs -> {RES_MODELS_DIR}")
    tex_paths = ensure_resource_textures()
    for name, fn in BUILDERS.items():
        clear_scene()
        fn(tex_paths)
        out_path = os.path.join(RES_MODELS_DIR, f"{name}.glb")
        finalize_and_export(name, out_path)
    print("Done generating all 19 3D resource models!")


if __name__ == "__main__":
    main()
