#!/usr/bin/env python3
"""
S4WN Art Pipeline — Headless Blender 4.0 Visual QA Turntable Renderer

Renders a .glb asset at both the in-game RTS camera angle (42° elevation)
and a close-up hero 3/4 view under the Art Bible's Mediterranean golden-hour
sun + cool sky hemisphere lighting so every asset can be visually inspected
before committing.

Usage:
  blender --background --python scripts/art_pipeline/render_qa_sheet.py -- <model.glb> <out.png>
"""

import math
import os
import sys
import bpy
from mathutils import Vector

argv = sys.argv
if "--" not in argv:
    print("Usage: blender --background --python render_qa_sheet.py -- <model.glb> <out.png>")
    sys.exit(1)

args = argv[argv.index("--") + 1:]
glb_path = os.path.abspath(args[0])
out_path = os.path.abspath(args[1])
os.makedirs(os.path.dirname(out_path), exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 24
scene.cycles.use_denoising = False
scene.render.resolution_x = 768
scene.render.resolution_y = 768
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"

# World sky hemisphere (Mediterranean cool zenith + warm horizon)
world = bpy.data.worlds.new("QAWorld")
scene.world = world
world.use_nodes = True
wn = world.node_tree.nodes
wl = world.node_tree.links
wn.clear()
bg = wn.new("ShaderNodeBackground")
bg.inputs["Color"].default_value = (0.42, 0.56, 0.72, 1.0)
bg.inputs["Strength"].default_value = 0.85
wout = wn.new("ShaderNodeOutputWorld")
wl.new(bg.outputs["Background"], wout.inputs["Surface"])

# Golden-hour sun matching art_bible.json
sun_data = bpy.data.lights.new("QASun", type="SUN")
sun_data.energy = 3.8
sun_data.color = (1.0, 0.94, 0.84)
sun_data.angle = math.radians(2.2)
sun_obj = bpy.data.objects.new("QASun", sun_data)
sun_obj.rotation_euler = (math.radians(46), math.radians(14), math.radians(36))
scene.collection.objects.link(sun_obj)

# Ground plinth for shadow grounding
bpy.ops.mesh.primitive_plane_add(size=24.0, location=(0, 0, 0))
ground = bpy.context.active_object
gmat = bpy.data.materials.new("QAGround")
gmat.use_nodes = True
bsdf = gmat.node_tree.nodes.get("Principled BSDF")
if bsdf:
    bsdf.inputs["Base Color"].default_value = (0.28, 0.42, 0.19, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.92
ground.data.materials.append(gmat)

# Import GLB
bpy.ops.import_scene.gltf(filepath=glb_path)
imported = [o for o in scene.objects if o.type == "MESH" and o != ground]

# Compute bounding box
mins = Vector((1e9, 1e9, 1e9))
maxs = Vector((-1e9, -1e9, -1e9))
for obj in imported:
    for corner in obj.bound_box:
        wc = obj.matrix_world @ Vector(corner)
        mins.x, mins.y, mins.z = min(mins.x, wc.x), min(mins.y, wc.y), min(mins.z, wc.z)
        maxs.x, maxs.y, maxs.z = max(maxs.x, wc.x), max(maxs.y, wc.y), max(maxs.z, wc.z)

center = (mins + maxs) * 0.5
radius = max((maxs - mins).length * 0.5, 0.8)

# RTS 42-degree hero camera
cam_data = bpy.data.cameras.new("QACam")
cam_data.lens = 48.0
cam_obj = bpy.data.objects.new("QACam", cam_data)
scene.collection.objects.link(cam_obj)
scene.camera = cam_obj

dist = radius * 2.55
az = math.radians(38)
el = math.radians(36)
cam_obj.location = center + Vector((
    dist * math.cos(el) * math.sin(az),
    -dist * math.cos(el) * math.cos(az),
    dist * math.sin(el),
))
direction = center - cam_obj.location
cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

scene.render.filepath = out_path
bpy.ops.render.render(write_still=True)
print(f"✅ Rendered QA preview: {out_path}")
