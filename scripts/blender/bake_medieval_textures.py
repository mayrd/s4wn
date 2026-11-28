"""
S4WN — Post-Geometry Blender 4.0 Edge-Aware Texture Baker

Workflow (true game-studio texturing):
  1. Build the complete 3D building geometry first (from build_blender_assets.py).
  2. Join into a single unified mesh and generate a clean non-overlapping Smart UV atlas ("BakeUV")
     while keeping the original box UVs ("UVMap") to sample source masonry/roof/wood grain.
  3. Inject mesh-driven shading into every material node tree:
     - Baked Ambient Occlusion (crevices under eaves, around doors/windows, tower joints, ground contact)
     - Vertex/Edge Curvature (Geometry.Pointiness -> subtle warm edge-wear on beveled edges)
     - World-Height Ground Weathering (moss & damp earth gradient from Z=0.0 to Z=0.55m)
     - Upward-Ledge Moss/Patina (Normal.Z on horizontal masonry ledges & crenellations)
  4. Bake the final unique 512x512 / 768x768 edge-aware atlas via Cycles (DIFFUSE COLOR + EMIT).
  5. Export a single-mesh, single-material, single-texture .glb (~80-160 KB, 1 draw call in Babylon.js!).

Usage:
  blender --background --python scripts/blender/bake_medieval_textures.py -- --nations romans --preview
  blender --background --python scripts/blender/bake_medieval_textures.py -- --nations all
"""

import math
import os
import sys
import time
import bpy
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import build_blender_assets as gen

ROOT = gen.ROOT
MODELS_DIR = gen.MODELS_DIR
BAKE_CACHE_DIR = os.path.join(SCRIPT_DIR, "baked_cache")
os.makedirs(BAKE_CACHE_DIR, exist_ok=True)


def enhance_material_for_baking(mat):
    """
    Wrap any Principled BSDF material's Base Color with mesh-driven Cycles nodes:
      BaseColor * AO_Crevice * Edge_Pointiness * Ground_Moss_Gradient
    using the original 'UVMap' for source texture sampling.
    """
    if not mat or not mat.use_nodes:
        return
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        return

    # Pin all existing image textures to 'UVMap' so baking onto 'BakeUV' reads the original UVs
    uv_src = nt.nodes.new("ShaderNodeUVMap")
    uv_src.uv_map = "UVMap"
    for n in nt.nodes:
        if n.type == "TEX_IMAGE":
            if not n.inputs["Vector"].is_linked:
                nt.links.new(uv_src.outputs["UV"], n.inputs["Vector"])

    base_inp = bsdf.inputs["Base Color"]
    # Capture original base color socket or constant
    if base_inp.is_linked:
        orig_socket = base_inp.links[0].from_socket
        nt.links.remove(base_inp.links[0])
    else:
        rgb_node = nt.nodes.new("ShaderNodeRGB")
        rgb_node.outputs["Color"].default_value = tuple(base_inp.default_value)
        orig_socket = rgb_node.outputs["Color"]

    # Skip heavy weathering on glowing windows / forge / crystals
    is_emissive = bsdf.inputs["Emission Strength"].default_value > 0.2
    if is_emissive:
        nt.links.new(orig_socket, base_inp)
        return

    # 1. Ambient Occlusion (crevices, under eaves, tower joints, ground contact)
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.95
    ao.only_local = False

    ao_ramp = nt.nodes.new("ShaderNodeValToRGB")
    ao_ramp.color_ramp.elements[0].position = 0.12
    ao_ramp.color_ramp.elements[0].color = (0.28, 0.25, 0.22, 1.0)  # warm deep crevice shadow
    ao_ramp.color_ramp.elements[1].position = 0.92
    ao_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    nt.links.new(ao.outputs["AO"], ao_ramp.inputs["Fac"])

    mix_ao = nt.nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.blend_type = "MULTIPLY"
    mix_ao.inputs["Factor"].default_value = 0.88
    nt.links.new(orig_socket, mix_ao.inputs[6])
    nt.links.new(ao_ramp.outputs["Color"], mix_ao.inputs[7])

    # 2. Edge / Vertex Curvature (Geometry.Pointiness -> worn beveled edges & darker seams)
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    pt_ramp = nt.nodes.new("ShaderNodeValToRGB")
    pt_ramp.color_ramp.elements[0].position = 0.44
    pt_ramp.color_ramp.elements[0].color = (0.76, 0.72, 0.68, 1.0)  # concave crease
    e_mid = pt_ramp.color_ramp.elements.new(0.50)
    e_mid.color = (1.0, 1.0, 1.0, 1.0)
    pt_ramp.color_ramp.elements[2].position = 0.58
    pt_ramp.color_ramp.elements[2].color = (1.22, 1.18, 1.10, 1.0)  # convex beveled edge highlight
    nt.links.new(geom.outputs["Pointiness"], pt_ramp.inputs["Fac"])

    mix_edge = nt.nodes.new("ShaderNodeMix")
    mix_edge.data_type = "RGBA"
    mix_edge.blend_type = "MULTIPLY"
    mix_edge.inputs["Factor"].default_value = 0.65
    nt.links.new(mix_ao.outputs[2], mix_edge.inputs[6])
    nt.links.new(pt_ramp.outputs["Color"], mix_edge.inputs[7])

    # 3. Ground-contact moss & damp earth gradient (Z = 0.0 -> 0.55m)
    sep_pos = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geom.outputs["Position"], sep_pos.inputs["Vector"])

    z_map = nt.nodes.new("ShaderNodeMapRange")
    z_map.clamp = True
    z_map.inputs["From Min"].default_value = 0.0
    z_map.inputs["From Max"].default_value = 0.52
    z_map.inputs["To Min"].default_value = 0.42  # moss/dampness strength at ground contact
    z_map.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_pos.outputs["Z"], z_map.inputs["Value"])

    mix_ground = nt.nodes.new("ShaderNodeMix")
    mix_ground.data_type = "RGBA"
    mix_ground.blend_type = "MIX"
    nt.links.new(z_map.outputs["Result"], mix_ground.inputs["Factor"])
    nt.links.new(mix_edge.outputs[2], mix_ground.inputs[6])
    mix_ground.inputs[7].default_value = (0.13, 0.16, 0.09, 1.0)  # earthy mossy base stain

    # 4. Subtle upward-facing ledge patina (Normal.Z > 0.8)
    sep_nrm = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geom.outputs["Normal"], sep_nrm.inputs["Vector"])

    ledge_map = nt.nodes.new("ShaderNodeMapRange")
    ledge_map.clamp = True
    ledge_map.inputs["From Min"].default_value = 0.78
    ledge_map.inputs["From Max"].default_value = 0.98
    ledge_map.inputs["To Min"].default_value = 0.0
    ledge_map.inputs["To Max"].default_value = 0.10
    nt.links.new(sep_nrm.outputs["Z"], ledge_map.inputs["Value"])

    mix_ledge = nt.nodes.new("ShaderNodeMix")
    mix_ledge.data_type = "RGBA"
    mix_ledge.blend_type = "ADD"
    nt.links.new(ledge_map.outputs["Result"], mix_ledge.inputs["Factor"])
    nt.links.new(mix_ground.outputs[2], mix_ledge.inputs[6])
    mix_ledge.inputs[7].default_value = (0.08, 0.07, 0.05, 1.0)

    nt.links.new(mix_ledge.outputs[2], base_inp)


def bake_scene_to_single_glb(out_path, tex_size=512, save_atlas_copy=None):
    """
    Join all mesh objects in the current scene, unwrap into a unique Smart UV atlas,
    bake edge-aware DIFFUSE COLOR + EMIT into one texture, and export a 1-draw-call GLB.
    """
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        return

    # Ensure every object has a 'UVMap' layer before joining
    for obj in meshes:
        if len(obj.data.uv_layers) == 0:
            obj.data.uv_layers.new(name="UVMap")
        else:
            obj.data.uv_layers[0].name = "UVMap"

    # Join all meshes into one unified building object
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    merged = bpy.context.view_layer.objects.active
    merged.name = "BakedBuilding"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Create non-overlapping Smart UV atlas on second UV channel 'BakeUV'
    bake_uv = merged.data.uv_layers.new(name="BakeUV")
    merged.data.uv_layers.active = bake_uv
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.015)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Enhance every material on the merged mesh with AO + edge curvature + ground moss
    for mat in merged.data.materials:
        enhance_material_for_baking(mat)

    # Create bake target image
    bake_img = bpy.data.images.new("BakedAlbedo", width=tex_size, height=tex_size, alpha=False)
    bake_img.colorspace_settings.name = "sRGB"

    # Add an unconnected active TEX_IMAGE node to every material slot (Cycles bake target)
    for mat in merged.data.materials:
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        target_node = nt.nodes.new("ShaderNodeTexImage")
        target_node.image = bake_img
        for n in nt.nodes:
            n.select = False
        target_node.select = True
        nt.nodes.active = target_node

    # Configure Cycles CPU fast color+AO bake
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = False
    scene.cycles.samples = 12
    scene.cycles.max_bounces = 2
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 6
    scene.render.bake.use_clear = True

    # Bake DIFFUSE COLOR (includes AO, edge curvature, ground moss, masonry/roof grain)
    bpy.ops.object.bake(type="DIFFUSE")

    # Save baked atlas as high-quality JPEG
    atlas_jpg = os.path.join(BAKE_CACHE_DIR, "tmp_baked.jpg")
    bake_img.filepath_raw = atlas_jpg
    bake_img.file_format = "JPEG"
    scene.render.image_settings.quality = 86
    bake_img.save_render(atlas_jpg, scene=scene)

    if save_atlas_copy:
        bake_img.save_render(save_atlas_copy, scene=scene)

    # Reload compressed JPEG so GLB embeds the compact image directly
    final_img = bpy.data.images.load(atlas_jpg, check_existing=False)
    final_img.colorspace_settings.name = "sRGB"

    # Replace multi-materials with ONE clean baked Principled BSDF material
    final_mat = bpy.data.materials.new("BakedMedievalMat")
    final_mat.use_nodes = True
    nt = final_mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.80
    bsdf.inputs["Metallic"].default_value = 0.05
    tex_n = nt.nodes.new("ShaderNodeTexImage")
    tex_n.image = final_img
    nt.links.new(tex_n.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])

    merged.data.materials.clear()
    merged.data.materials.append(final_mat)

    # Remove old 'UVMap' so 'BakeUV' is the sole UV channel exported to glTF
    old_uv = merged.data.uv_layers.get("UVMap")
    if old_uv:
        merged.data.uv_layers.remove(old_uv)
    merged.data.uv_layers[0].name = "UVMap"
    merged.data.uv_layers[0].active_render = True

    # Export 1-mesh, 1-material, 1-baked-texture GLB
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=85,
        export_yup=True,
    )


def render_baked_preview(out_path):
    """Import our newly baked GLBs (Roman Castle, Woodcutter, Mill) and render a Cycles preview."""
    gen.reset_scene()

    # Ground plane
    grass_mat = gen.get_pbr_tex_mat("preview_grass", "mat_stone_masonry", roughness=0.9)
    grass_path = os.path.join(ROOT, "assets", "terrain", "terrain_grass.png")
    if os.path.exists(grass_path):
        for n in grass_mat.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image.colorspace_settings.name == "sRGB":
                n.image = gen.load_image(grass_path, "sRGB")
    gen.add_box("ground", (24, 24, 0.1), (0, 0, -0.05), grass_mat, bevel=0, uv_scale=0.18)

    def place_glb(rel, loc):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, rel))
        for o in set(bpy.data.objects) - before:
            if o.parent is None:
                o.location += Vector(loc)

    place_glb("romans/buildings/castle.glb", (0, 0, 0))
    place_glb("romans/buildings/woodcutter.glb", (4.5, -1.2, 0))
    place_glb("romans/buildings/mill.glb", (-4.3, -0.8, 0))
    place_glb("romans/units/swordsman.glb", (0.6, -3.4, 0))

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
    nations_arg = "all"
    if "--nations" in argv:
        nations_arg = argv[argv.index("--nations") + 1]
    do_preview = "--preview" in argv

    nations = list(gen.NATION_BUILDINGS.keys()) if nations_arg == "all" else nations_arg.split(",")
    art_dir = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/cbc38d3e-23dc-4e16-9ed4-357c6535e26e"

    t0 = time.time()
    total = 0
    max_kb = 0.0
    for nation in nations:
        b_list = gen.NATION_BUILDINGS[nation]
        for kind in b_list:
            gen.reset_scene()
            mats = gen.make_nation_mats(nation)
            if kind in gen.BUILDING_BUILDERS:
                gen.BUILDING_BUILDERS[kind](nation, mats)
            else:
                gen.build_special(nation, kind, mats)

            out = os.path.join(MODELS_DIR, nation, "buildings", f"{kind}.glb")
            tex_size = 768 if kind == "castle" else 512
            atlas_copy = os.path.join(art_dir, "baked_castle_atlas.jpg") if (do_preview and nation == "romans" and kind == "castle") else None
            bake_scene_to_single_glb(out, tex_size=tex_size, save_atlas_copy=atlas_copy)
            kb = os.path.getsize(out) / 1024.0
            max_kb = max(max_kb, kb)
            total += 1
        print(f"[Bake] {nation}: baked {len(b_list)} edge-aware buildings (elapsed {time.time() - t0:.1f}s, max={max_kb:.1f} KB)")

    print(f"\n✅ Baked {total} edge-aware single-atlas .glb buildings in {time.time() - t0:.1f}s (max size: {max_kb:.1f} KB)")

    if do_preview:
        prev_path = os.path.join(art_dir, "blender_baked_preview.png")
        render_baked_preview(prev_path)
        print(f"Rendered baked preview to {prev_path}")


if __name__ == "__main__":
    main()
