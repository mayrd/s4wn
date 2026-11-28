#!/usr/bin/env python3
"""
S4WN v2 — Deterministic glTF 2.0 (.glb) Generator for Roman Assets

Generates valid, self-contained binary glTF 2.0 (.glb) meshes with PBR
materials and computed flat/smooth normals under assets/models/romans/.
Zero external dependencies (Python 3 stdlib only).
Any generated .glb can be replaced 1:1 by a custom or CC0 .glb file.
"""

import json
import math
import os
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_BUILDINGS = ROOT / "assets" / "models" / "romans" / "buildings"
OUT_UNITS = ROOT / "assets" / "models" / "romans" / "units"


class GlbBuilder:
    """Builds a multi-primitive glTF 2.0 binary (.glb) with PBR materials."""

    def __init__(self) -> None:
        self.materials: list[dict] = []
        self.mat_map: dict[tuple, int] = {}
        self.primitives: list[tuple[int, list[float], list[float], list[int]]] = []

    def get_material(self, name: str, rgba: tuple[float, float, float, float], roughness: float = 0.85, metallic: float = 0.0) -> int:
        key = (name, rgba, roughness, metallic)
        if key not in self.mat_map:
            idx = len(self.materials)
            self.materials.append({
                "name": name,
                "pbrMetallicRoughness": {
                    "baseColorFactor": list(rgba),
                    "metallicFactor": metallic,
                    "roughnessFactor": roughness,
                },
            })
            self.mat_map[key] = idx
        return self.mat_map[key]

    def add_box(self, cx: float, cy: float, cz: float, sx: float, sy: float, sz: float, mat_idx: int) -> None:
        hx, hy, hz = sx / 2.0, sy / 2.0, sz / 2.0
        faces = [
            # (+Y) top
            ((0, 1, 0), [(-hx, hy, -hz), (hx, hy, -hz), (hx, hy, hz), (-hx, hy, hz)]),
            # (-Y) bottom
            ((0, -1, 0), [(-hx, -hy, hz), (hx, -hy, hz), (hx, -hy, -hz), (-hx, -hy, -hz)]),
            # (+X) right
            ((1, 0, 0), [(hx, -hy, -hz), (hx, -hy, hz), (hx, hy, hz), (hx, hy, -hz)]),
            # (-X) left
            ((-1, 0, 0), [(-hx, -hy, hz), (-hx, -hy, -hz), (-hx, hy, -hz), (-hx, hy, hz)]),
            # (+Z) front
            ((0, 0, 1), [(-hx, -hy, hz), (-hx, hy, hz), (hx, hy, hz), (hx, -hy, hz)]),
            # (-Z) back
            ((0, 0, -1), [(hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz), (-hx, -hy, -hz)]),
        ]
        positions: list[float] = []
        normals: list[float] = []
        indices: list[int] = []
        base = 0
        for (nx, ny, nz), verts in faces:
            for vx, vy, vz in verts:
                positions.extend([cx + vx, cy + vy, cz + vz])
                normals.extend([nx, ny, nz])
            indices.extend([base, base + 1, base + 2, base, base + 2, base + 3])
            base += 4
        self.primitives.append((mat_idx, positions, normals, indices))

    def add_cone(self, cx: float, base_y: float, cz: float, radius: float, height: float, sides: int, mat_idx: int, rot_y: float = 0.0) -> None:
        positions: list[float] = []
        normals: list[float] = []
        indices: list[int] = []
        ring = []
        for i in range(sides):
            a = rot_y + (2.0 * math.pi * i) / sides
            ring.append((cx + math.cos(a) * radius, base_y, cz + math.sin(a) * radius))
        apex = (cx, base_y + height, cz)

        base = 0
        for i in range(sides):
            p0 = ring[i]
            p1 = ring[(i + 1) % sides]
            # Compute outward face normal
            ux, uy, uz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
            vx, vy, vz = apex[0] - p0[0], apex[1] - p0[1], apex[2] - p0[2]
            nx = uy * vz - uz * vy
            ny = uz * vx - ux * vz
            nz = ux * vy - uy * vx
            l = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
            nx, ny, nz = -nx / l, -ny / l, -nz / l
            if ny < 0:
                nx, ny, nz = -nx, -ny, -nz
            for p in (p0, apex, p1):
                positions.extend(p)
                normals.extend([nx, ny, nz])
            indices.extend([base, base + 1, base + 2])
            base += 3

        self.primitives.append((mat_idx, positions, normals, indices))

    def add_cylinder(self, cx: float, base_y: float, cz: float, r_bottom: float, r_top: float, height: float, sides: int, mat_idx: int) -> None:
        positions: list[float] = []
        normals: list[float] = []
        indices: list[int] = []
        base = 0
        for i in range(sides):
            a0 = (2.0 * math.pi * i) / sides
            a1 = (2.0 * math.pi * (i + 1)) / sides
            c0, s0 = math.cos(a0), math.sin(a0)
            c1, s1 = math.cos(a1), math.sin(a1)
            b0 = (cx + c0 * r_bottom, base_y, cz + s0 * r_bottom)
            b1 = (cx + c1 * r_bottom, base_y, cz + s1 * r_bottom)
            t1 = (cx + c1 * r_top, base_y + height, cz + s1 * r_top)
            t0 = (cx + c0 * r_top, base_y + height, cz + s0 * r_top)
            for p, (nx, nz) in [(b0, (c0, s0)), (t0, (c0, s0)), (t1, (c1, s1)), (b1, (c1, s1))]:
                positions.extend(p)
                normals.extend([nx, 0.0, nz])
            indices.extend([base, base + 1, base + 2, base, base + 2, base + 3])
            base += 4

        # Top cap
        top_center_idx = base
        positions.extend([cx, base_y + height, cz])
        normals.extend([0.0, 1.0, 0.0])
        base += 1
        for i in range(sides):
            a = (2.0 * math.pi * i) / sides
            positions.extend([cx + math.cos(a) * r_top, base_y + height, cz + math.sin(a) * r_top])
            normals.extend([0.0, 1.0, 0.0])
        for i in range(sides):
            indices.extend([top_center_idx, base + (i + 1) % sides, base + i])

        self.primitives.append((mat_idx, positions, normals, indices))

    def export(self, filepath: Path) -> None:
        # Merge primitives by material index for minimal draw calls
        grouped: dict[int, tuple[list[float], list[float], list[int]]] = {}
        for mat_idx, pos, norm, idx in self.primitives:
            if mat_idx not in grouped:
                grouped[mat_idx] = ([], [], [])
            g_pos, g_norm, g_idx = grouped[mat_idx]
            v_offset = len(g_pos) // 3
            g_pos.extend(pos)
            g_norm.extend(norm)
            g_idx.extend([i + v_offset for i in idx])

        bin_chunks = bytearray()
        buffer_views = []
        accessors = []
        gltf_primitives = []

        def append_buffer(raw: bytes, target: int) -> int:
            while len(bin_chunks) % 4 != 0:
                bin_chunks.append(0)
            offset = len(bin_chunks)
            bin_chunks.extend(raw)
            bv_idx = len(buffer_views)
            buffer_views.append({
                "buffer": 0,
                "byteOffset": offset,
                "byteLength": len(raw),
                "target": target,
            })
            return bv_idx

        for mat_idx, (pos, norm, idx) in grouped.items():
            pos_bytes = struct.pack(f"<{len(pos)}f", *pos)
            norm_bytes = struct.pack(f"<{len(norm)}f", *norm)
            idx_bytes = struct.pack(f"<{len(idx)}H", *idx)

            bv_pos = append_buffer(pos_bytes, 34962)
            bv_norm = append_buffer(norm_bytes, 34962)
            bv_idx = append_buffer(idx_bytes, 34963)

            xs = pos[0::3]
            ys = pos[1::3]
            zs = pos[2::3]

            acc_pos = len(accessors)
            accessors.append({
                "bufferView": bv_pos,
                "componentType": 5126,
                "count": len(pos) // 3,
                "type": "VEC3",
                "min": [min(xs), min(ys), min(zs)],
                "max": [max(xs), max(ys), max(zs)],
            })
            acc_norm = len(accessors)
            accessors.append({
                "bufferView": bv_norm,
                "componentType": 5126,
                "count": len(norm) // 3,
                "type": "VEC3",
            })
            acc_idx = len(accessors)
            accessors.append({
                "bufferView": bv_idx,
                "componentType": 5123,
                "count": len(idx),
                "type": "SCALAR",
            })

            gltf_primitives.append({
                "attributes": {"POSITION": acc_pos, "NORMAL": acc_norm},
                "indices": acc_idx,
                "material": mat_idx,
            })

        while len(bin_chunks) % 4 != 0:
            bin_chunks.append(0)

        gltf = {
            "asset": {"version": "2.0", "generator": "S4WN Roman GLB Generator"},
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [{"name": filepath.stem, "mesh": 0}],
            "meshes": [{"name": filepath.stem, "primitives": gltf_primitives}],
            "materials": self.materials,
            "buffers": [{"byteLength": len(bin_chunks)}],
            "bufferViews": buffer_views,
            "accessors": accessors,
        }

        json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        while len(json_bytes) % 4 != 0:
            json_bytes += b" "

        total_length = 12 + 8 + len(json_bytes) + 8 + len(bin_chunks)
        header = struct.pack("<III", 0x46546C67, 2, total_length)
        json_header = struct.pack("<II", len(json_bytes), 0x4E4F534A)
        bin_header = struct.pack("<II", len(bin_chunks), 0x004E4942)

        filepath.parent.mkdir(parents=True, exist_ok=True)
        with open(filepath, "wb") as f:
            f.write(header)
            f.write(json_header)
            f.write(json_bytes)
            f.write(bin_header)
            f.write(bin_chunks)


# Shared Roman palette
STONE = (0.78, 0.74, 0.66, 1.0)
MARBLE = (0.90, 0.88, 0.83, 1.0)
WOOD = (0.50, 0.33, 0.18, 1.0)
TERRACOTTA = (0.72, 0.29, 0.18, 1.0)
THATCH = (0.80, 0.68, 0.36, 1.0)
CRIMSON = (0.78, 0.16, 0.16, 1.0)
DARK = (0.16, 0.16, 0.19, 1.0)
SKIN = (0.91, 0.75, 0.60, 1.0)
STEEL = (0.74, 0.78, 0.83, 1.0)
FOLIAGE = (0.24, 0.50, 0.22, 1.0)
WHEAT = (0.88, 0.76, 0.28, 1.0)


def add_banner(b: GlbBuilder, x: float, y: float, z: float, h: float = 1.0) -> None:
    pole = b.get_material("wood", WOOD)
    flag = b.get_material("team_banner", CRIMSON, roughness=0.7)
    b.add_cylinder(x, y, z, 0.04, 0.03, h, 6, pole)
    b.add_box(x + 0.22, y + h - 0.16, z, 0.44, 0.24, 0.04, flag)


def build_castle() -> GlbBuilder:
    b = GlbBuilder()
    stone = b.get_material("stone", STONE)
    marble = b.get_material("marble", MARBLE)
    roof = b.get_material("terracotta", TERRACOTTA)
    b.add_box(0, 0.15, 0, 2.8, 0.3, 2.8, stone)
    b.add_box(0, 1.15, 0, 2.2, 1.7, 2.2, marble)
    b.add_cone(0, 2.0, 0, 1.55, 0.9, 4, roof, math.pi / 4)
    for ox, oz in [(-1.15, -1.15), (1.15, -1.15), (-1.15, 1.15), (1.15, 1.15)]:
        b.add_cylinder(ox, 0.0, oz, 0.38, 0.34, 2.6, 8, stone)
        b.add_cone(ox, 2.6, oz, 0.48, 0.75, 8, roof)
    add_banner(b, 0, 2.85, 0, 1.1)
    return b


def build_guard_tower() -> GlbBuilder:
    b = GlbBuilder()
    stone = b.get_material("stone", STONE)
    roof = b.get_material("terracotta", TERRACOTTA)
    b.add_box(0, 0.2, 0, 1.5, 0.4, 1.5, stone)
    b.add_cylinder(0, 0.4, 0, 0.58, 0.50, 2.3, 8, stone)
    b.add_box(0, 2.8, 0, 1.35, 0.32, 1.35, stone)
    b.add_cone(0, 2.96, 0, 0.85, 0.65, 8, roof)
    add_banner(b, 0, 3.55, 0, 0.85)
    return b


def build_barracks() -> GlbBuilder:
    b = GlbBuilder()
    stone = b.get_material("stone", STONE)
    marble = b.get_material("marble", MARBLE)
    roof = b.get_material("terracotta", TERRACOTTA)
    b.add_box(0, 0.1, 0, 2.4, 0.2, 2.0, stone)
    b.add_box(0, 0.75, -0.2, 2.1, 1.1, 1.4, marble)
    b.add_box(0, 1.42, -0.2, 2.3, 0.28, 1.65, roof)
    for ox in (-0.8, 0.0, 0.8):
        b.add_cylinder(ox, 0.2, 0.75, 0.1, 0.09, 1.1, 6, marble)
    add_banner(b, 0.9, 1.55, 0.5, 0.95)
    return b


def build_woodcutter() -> GlbBuilder:
    b = GlbBuilder()
    wood = b.get_material("wood", WOOD)
    thatch = b.get_material("thatch", THATCH)
    b.add_box(0, 0.5, 0, 1.5, 1.0, 1.3, wood)
    b.add_cone(0, 1.0, 0, 1.18, 0.85, 4, thatch, math.pi / 4)
    b.add_box(0.0, 0.16, 0.92, 1.0, 0.28, 0.34, wood)
    return b


def build_forester() -> GlbBuilder:
    b = GlbBuilder()
    wood = b.get_material("wood", WOOD)
    foliage = b.get_material("foliage", FOLIAGE)
    b.add_box(0, 0.48, 0, 1.45, 0.96, 1.25, wood)
    b.add_cone(0, 0.96, 0, 1.15, 0.8, 4, foliage, math.pi / 4)
    b.add_cone(0.85, 0.2, 0.6, 0.32, 0.65, 6, foliage)
    return b


def build_sawmill() -> GlbBuilder:
    b = GlbBuilder()
    wood = b.get_material("wood", WOOD)
    stone = b.get_material("stone", STONE)
    roof = b.get_material("terracotta", TERRACOTTA)
    b.add_box(0, 0.12, 0, 2.1, 0.24, 1.7, stone)
    b.add_box(-0.2, 0.72, 0, 1.45, 0.96, 1.35, wood)
    b.add_cone(-0.2, 1.2, 0, 1.2, 0.75, 4, roof, math.pi / 4)
    b.add_box(0.82, 0.4, 0, 0.45, 0.4, 1.2, wood)
    return b


def build_farm() -> GlbBuilder:
    b = GlbBuilder()
    stone = b.get_material("stone", STONE)
    thatch = b.get_material("thatch", THATCH)
    wheat = b.get_material("wheat", WHEAT)
    b.add_box(-0.3, 0.55, 0, 1.5, 1.1, 1.4, stone)
    b.add_cone(-0.3, 1.1, 0, 1.22, 0.85, 4, thatch, math.pi / 4)
    b.add_box(0.95, 0.12, 0, 0.85, 0.24, 1.5, wheat)
    return b


def build_mill() -> GlbBuilder:
    b = GlbBuilder()
    stone = b.get_material("stone", STONE)
    wood = b.get_material("wood", WOOD)
    roof = b.get_material("terracotta", TERRACOTTA)
    b.add_cylinder(0, 0.0, 0, 0.75, 0.52, 1.9, 8, stone)
    b.add_cone(0, 1.9, 0, 0.68, 0.65, 8, roof)
    b.add_box(0, 1.5, 0.68, 1.8, 0.18, 0.08, wood)
    b.add_box(0, 1.5, 0.68, 0.18, 1.8, 0.08, wood)
    return b


def build_bakery() -> GlbBuilder:
    b = GlbBuilder()
    marble = b.get_material("marble", MARBLE)
    roof = b.get_material("terracotta", TERRACOTTA)
    stone = b.get_material("stone", STONE)
    b.add_box(0, 0.55, 0, 1.65, 1.1, 1.45, marble)
    b.add_cone(0, 1.1, 0, 1.3, 0.75, 4, roof, math.pi / 4)
    b.add_box(0.55, 1.4, -0.35, 0.35, 1.2, 0.35, stone)
    return b


def build_mine() -> GlbBuilder:
    b = GlbBuilder()
    wood = b.get_material("wood", WOOD)
    dark = b.get_material("dark", DARK)
    stone = b.get_material("stone", STONE)
    b.add_box(0, 0.6, -0.1, 1.6, 1.2, 1.2, stone)
    b.add_box(0, 0.5, 0.52, 0.85, 0.9, 0.16, dark)
    b.add_box(-0.55, 0.6, 0.62, 0.16, 1.2, 0.16, wood)
    b.add_box(0.55, 0.6, 0.62, 0.16, 1.2, 0.16, wood)
    b.add_box(0, 1.22, 0.62, 1.35, 0.18, 0.22, wood)
    return b


def build_smelter() -> GlbBuilder:
    b = GlbBuilder()
    stone = b.get_material("stone", STONE)
    dark = b.get_material("dark", DARK)
    roof = b.get_material("terracotta", TERRACOTTA)
    b.add_box(0, 0.55, 0, 1.75, 1.1, 1.5, stone)
    b.add_box(0, 1.22, 0, 1.88, 0.24, 1.62, roof)
    b.add_cylinder(-0.5, 0.8, -0.35, 0.32, 0.22, 1.55, 8, dark)
    return b


def build_weaponsmith() -> GlbBuilder:
    b = GlbBuilder()
    stone = b.get_material("stone", STONE)
    steel = b.get_material("steel", STEEL, roughness=0.4, metallic=0.6)
    roof = b.get_material("terracotta", TERRACOTTA)
    dark = b.get_material("dark", DARK)
    b.add_box(0, 0.55, -0.1, 1.75, 1.1, 1.4, stone)
    b.add_box(0, 1.22, -0.1, 1.9, 0.26, 1.55, roof)
    b.add_box(0.55, 1.35, -0.45, 0.32, 1.25, 0.32, dark)
    b.add_box(0, 0.25, 0.82, 0.45, 0.36, 0.28, steel)
    return b


def build_storage_yard() -> GlbBuilder:
    b = GlbBuilder()
    wood = b.get_material("wood", WOOD)
    stone = b.get_material("stone", STONE)
    b.add_box(0, 0.08, 0, 2.2, 0.16, 2.2, stone)
    for ox, oz in [(-0.55, -0.55), (0.55, -0.55), (-0.55, 0.55), (0.55, 0.55)]:
        b.add_box(ox, 0.38, oz, 0.55, 0.45, 0.55, wood)
    return b


def build_residence() -> GlbBuilder:
    b = GlbBuilder()
    marble = b.get_material("marble", MARBLE)
    roof = b.get_material("terracotta", TERRACOTTA)
    b.add_box(0, 0.55, 0, 1.6, 1.1, 1.5, marble)
    b.add_cone(0, 1.1, 0, 1.28, 0.72, 4, roof, math.pi / 4)
    return b


def build_unit(kind: str) -> GlbBuilder:
    b = GlbBuilder()
    skin = b.get_material("skin", SKIN)
    tunic_color = CRIMSON if kind in ("swordsman", "bowman") else MARBLE
    tunic = b.get_material("tunic", tunic_color)
    steel = b.get_material("steel", STEEL, roughness=0.35, metallic=0.65)
    wood = b.get_material("wood", WOOD)
    crimson = b.get_material("crimson", CRIMSON)

    b.add_cylinder(0, 0.05, 0, 0.22, 0.17, 0.68, 8, tunic)
    b.add_cylinder(0, 0.75, 0, 0.15, 0.15, 0.28, 8, skin)

    if kind == "swordsman":
        b.add_box(-0.25, 0.52, 0.12, 0.08, 0.54, 0.34, crimson)  # Scutum shield
        b.add_box(0.24, 0.56, 0.20, 0.06, 0.50, 0.06, steel)      # Gladius
        b.add_box(0, 1.08, 0, 0.08, 0.14, 0.30, crimson)          # Helm crest
    elif kind == "bowman":
        b.add_box(0.24, 0.58, 0.18, 0.06, 0.72, 0.12, wood)       # Bow
        b.add_cylinder(-0.14, 0.42, -0.18, 0.06, 0.06, 0.42, 6, wood)  # Quiver
    elif kind == "pioneer":
        add_banner(b, 0.24, 0.25, 0, 0.95)
    return b


def main() -> None:
    buildings = {
        "castle": build_castle(),
        "guard_tower": build_guard_tower(),
        "barracks": build_barracks(),
        "woodcutter": build_woodcutter(),
        "forester": build_forester(),
        "sawmill": build_sawmill(),
        "farm": build_farm(),
        "mill": build_mill(),
        "bakery": build_bakery(),
        "mine": build_mine(),
        "smelter": build_smelter(),
        "weaponsmith": build_weaponsmith(),
        "storage_yard": build_storage_yard(),
        "residence": build_residence(),
    }
    for name, builder in buildings.items():
        builder.export(OUT_BUILDINGS / f"{name}.glb")

    units = ["swordsman", "bowman", "settler", "pioneer"]
    for name in units:
        build_unit(name).export(OUT_UNITS / f"{name}.glb")

    total = len(buildings) + len(units)
    print(f"Generated {total} Roman glTF 2.0 (.glb) models under assets/models/romans/")


if __name__ == "__main__":
    main()
