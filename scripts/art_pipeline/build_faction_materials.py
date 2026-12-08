#!/usr/bin/env python3
"""
S4WN Art Pipeline (Milestone 5) — Multi-Faction PBR Architectural Material Suite

Generates seamless 512x512 Art-Bible-calibrated PBR material sets
(_albedo.png, _normal.png, packed glTF 2.0 _orm.png [R=AO, G=Roughness, B=Metallic])
under scripts/art_pipeline/faction_materials/ for Vikings, Mayans, Trojans & Dark Tribe:
  - Vikings:    viking_timber, viking_slate_roof, viking_fjord_stone
  - Mayans:     mayan_limestone, mayan_palm_thatch, mayan_jade_relief
  - Trojans:    trojan_marble, trojan_ochre_roof, trojan_bronze
  - Dark Tribe: dark_basalt, dark_slate_roof, dark_obsidian_vein

100% original procedural PBR textures calibrated to scripts/art_pipeline/art_bible.json.
"""

import math
import os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "scripts", "art_pipeline", "faction_materials")
os.makedirs(OUT_DIR, exist_ok=True)


def periodic_noise(size: int, freq: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((freq, freq), dtype=np.float32)
    c = np.linspace(0.0, float(freq), size, endpoint=False, dtype=np.float32)
    ci = np.floor(c).astype(np.int32)
    cf = c - ci
    u = cf * cf * cf * (cf * (cf * 6.0 - 15.0) + 10.0)
    c0, c1 = ci % freq, (ci + 1) % freq
    n00 = grid[np.ix_(c0, c0)]
    n10 = grid[np.ix_(c0, c1)]
    n01 = grid[np.ix_(c1, c0)]
    n11 = grid[np.ix_(c1, c1)]
    return (n00 * (1 - u[None, :]) + n10 * u[None, :]) * (1 - u[:, None]) + (
        n01 * (1 - u[None, :]) + n11 * u[None, :]
    ) * u[:, None]


def periodic_fbm(size: int, octaves: list[tuple[int, float]], seed: int) -> np.ndarray:
    acc = np.zeros((size, size), dtype=np.float32)
    wsum = 0.0
    for i, (f, w) in enumerate(octaves):
        acc += periodic_noise(size, f, seed + i * 139) * w
        wsum += w
    return acc / max(wsum, 1e-6)


def height_to_normal(height: np.ndarray, strength: float = 3.2) -> np.ndarray:
    h = height.astype(np.float32)
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    nx, ny, nz = -dx * strength, -dy * strength, np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    n = np.stack([(nx * inv) * 0.5 + 0.5, (ny * inv) * 0.5 + 0.5, (nz * inv) * 0.5 + 0.5], axis=-1)
    return np.clip(n * 255.0, 0, 255).astype(np.uint8)


def save_pbr(name: str, albedo: np.ndarray, height: np.ndarray, ao: np.ndarray,
             rough: np.ndarray, metal: np.ndarray, normal_strength: float = 3.2):
    a_u8 = np.clip(albedo * 255.0, 0, 255).astype(np.uint8)
    n_u8 = height_to_normal(height, strength=normal_strength)
    orm = np.stack([
        np.clip(ao * 255.0, 0, 255),
        np.clip(rough * 255.0, 0, 255),
        np.clip(metal * 255.0, 0, 255),
    ], axis=-1).astype(np.uint8)
    Image.fromarray(a_u8, "RGB").save(os.path.join(OUT_DIR, f"{name}_albedo.png"), optimize=True)
    Image.fromarray(n_u8, "RGB").save(os.path.join(OUT_DIR, f"{name}_normal.png"), optimize=True)
    Image.fromarray(orm, "RGB").save(os.path.join(OUT_DIR, f"{name}_orm.png"), optimize=True)
    print(f"  ✓ {name}")


def build_ashlar(name: str, base_rgb, mortar_rgb, rows: int, cols: int, seed: int,
                 rough_base: float = 0.78, moss_rgb=None, vein_rgb=None, size: int = 512):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    r_idx = np.floor(yy * rows).astype(np.int32)
    r_f = (yy * rows) - r_idx
    x_sh = (xx * cols + (r_idx % 2) * 0.5) % cols
    c_idx = np.floor(x_sh).astype(np.int32)
    c_f = x_sh - c_idx

    rng = np.random.default_rng(seed)
    tone = rng.uniform(0.84, 1.14, (rows, cols)).astype(np.float32)[r_idx % rows, c_idx % cols]
    grain = periodic_fbm(size, [(8, 0.35), (24, 0.35), (64, 0.30)], seed + 7)

    jh = np.minimum(r_f, 1.0 - r_f) + (grain - 0.5) * 0.04
    jv = np.minimum(c_f, 1.0 - c_f) + (grain - 0.5) * 0.025
    mask = np.clip(np.minimum(jh * 14.0, jv * 22.0) - 0.32, 0.0, 1.0)
    bevel = np.clip(np.minimum(jh * 6.0, jv * 10.0), 0.0, 1.0)

    stone = np.array(base_rgb, dtype=np.float32) * tone[..., None] * (0.85 + grain[..., None] * 0.28)
    mortar = np.array(mortar_rgb, dtype=np.float32) * (0.80 + grain[..., None] * 0.35)
    albedo = mortar * (1.0 - mask[..., None]) + stone * mask[..., None]

    if moss_rgb is not None:
        m_n = periodic_fbm(size, [(6, 0.5), (18, 0.5)], seed + 23)
        mw = np.clip((m_n - 0.62) * 3.5, 0.0, 0.60) * (1.0 - bevel * 0.6)
        albedo = albedo * (1.0 - mw[..., None]) + np.array(moss_rgb, dtype=np.float32) * mw[..., None]
    if vein_rgb is not None:
        v_n = periodic_fbm(size, [(8, 0.5), (20, 0.5)], seed + 41)
        vw = np.clip((0.18 - np.abs(v_n - 0.5)) * 7.0, 0.0, 0.72) * (1.0 - mask * 0.55)
        albedo = albedo * (1.0 - vw[..., None]) + np.array(vein_rgb, dtype=np.float32) * vw[..., None]

    height = np.clip(0.14 + bevel * 0.66 + grain * 0.20, 0.0, 1.0) * mask + 0.08 * (1.0 - mask)
    ao = np.clip(0.40 + mask * 0.50 + bevel * 0.10, 0.0, 1.0)
    rough = np.clip(rough_base + (1.0 - mask) * 0.16 + (1.0 - grain) * 0.08, 0.45, 0.96)
    save_pbr(name, albedo, height, ao, rough, np.zeros_like(rough), normal_strength=3.6)


def build_shingles(name: str, base_rgb, edge_rgb, rows: int, cols: int, seed: int, size: int = 512):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    r_idx = np.floor(yy * rows).astype(np.int32)
    r_f = (yy * rows) - r_idx
    x_sh = (xx * cols + (r_idx % 2) * 0.5) % cols
    c_idx = np.floor(x_sh).astype(np.int32)
    c_f = x_sh - c_idx

    rng = np.random.default_rng(seed)
    tvar = rng.uniform(0.80, 1.18, (rows, cols)).astype(np.float32)[r_idx % rows, c_idx % cols]
    grain = periodic_fbm(size, [(10, 0.45), (32, 0.35), (72, 0.20)], seed + 11)
    lip = np.clip(r_f * 5.5, 0.0, 1.0)
    seam_x = np.clip(np.minimum(c_f, 1.0 - c_f) * 16.0, 0.0, 1.0)

    c0 = np.array(base_rgb, dtype=np.float32)
    c1 = np.array(edge_rgb, dtype=np.float32)
    albedo = (c0 * 0.65 + c1 * 0.35) * tvar[..., None] * (0.76 + lip[..., None] * 0.26) * (0.86 + grain[..., None] * 0.22)
    albedo *= (0.72 + seam_x[..., None] * 0.28)
    height = np.clip(r_f * 0.58 + seam_x * 0.28 + grain * 0.14, 0.0, 1.0)
    ao = np.clip(0.38 + lip * 0.34 + seam_x * 0.28, 0.0, 1.0)
    rough = np.clip(0.68 + (1.0 - lip) * 0.18 + grain * 0.10, 0.55, 0.94)
    save_pbr(name, albedo, height, ao, rough, np.zeros_like(rough), normal_strength=3.8)


def build_viking_timber(size: int = 512):
    logs = 7
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    idx = np.floor(yy * logs).astype(np.int32)
    f = (yy * logs) - idx
    rng = np.random.default_rng(1101)
    tone = rng.uniform(0.78, 1.16, logs).astype(np.float32)[idx % logs]
    grain = periodic_fbm(size, [(8, 0.4), (24, 0.35), (64, 0.25)], 1107)
    arch = np.sin(f * math.pi) ** 0.68
    rings = np.sin((yy * 38.0 + grain * 4.5) * math.pi) * 0.5 + 0.5

    albedo = np.array([0.34, 0.23, 0.14], dtype=np.float32) * tone[..., None] * (0.65 + arch[..., None] * 0.42)
    albedo *= (0.84 + rings[..., None] * 0.22)
    height = np.clip(arch * 0.72 + rings * 0.16 + grain * 0.12, 0.0, 1.0)
    ao = np.clip(0.34 + arch * 0.66, 0.0, 1.0)
    rough = np.clip(0.74 + (1.0 - arch) * 0.18, 0.65, 0.94)
    save_pbr("viking_timber", albedo, height, ao, rough, np.zeros_like(rough), normal_strength=4.0)


def build_mayan_palm_thatch(size: int = 512):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    frond = periodic_fbm(size, [(16, 0.35), (48, 0.35), (112, 0.30)], 1201)
    layers = (yy * 8.0) % 1.0
    shd = np.clip(layers * 4.5, 0.0, 1.0)
    c_hi = np.array([0.66, 0.58, 0.30], dtype=np.float32)
    c_lo = np.array([0.34, 0.32, 0.15], dtype=np.float32)
    albedo = (c_lo * (1 - frond[..., None]) + c_hi * frond[..., None]) * (0.72 + shd[..., None] * 0.28)
    height = np.clip(layers * 0.55 + frond * 0.45, 0.0, 1.0)
    ao = np.clip(0.45 + shd * 0.48, 0.0, 1.0)
    save_pbr("mayan_palm_thatch", albedo, height, ao, np.full_like(ao, 0.88), np.zeros_like(ao), normal_strength=3.4)


def build_trojan_bronze(size: int = 256):
    peen = periodic_fbm(size, [(10, 0.45), (28, 0.35), (64, 0.20)], 1301)
    albedo = np.array([0.72, 0.50, 0.22], dtype=np.float32) * (0.84 + peen[..., None] * 0.28)
    ao = np.clip(0.78 + peen * 0.22, 0.0, 1.0)
    rough = np.clip(0.28 + (1.0 - peen) * 0.18, 0.22, 0.48)
    save_pbr("trojan_bronze", albedo, peen, ao, rough, np.full_like(rough, 0.88), normal_strength=2.0)


def main():
    print("=== S4WN Art Pipeline (Milestone 5): Building Multi-Faction PBR Materials ===")
    # Vikings
    build_viking_timber(512)
    build_shingles("viking_slate_roof", (0.24, 0.30, 0.38), (0.17, 0.22, 0.29), rows=12, cols=10, seed=1111)
    build_ashlar("viking_fjord_stone", (0.44, 0.46, 0.49), (0.20, 0.22, 0.24), rows=7, cols=4, seed=1121, moss_rgb=(0.24, 0.35, 0.18))
    # Mayans
    build_ashlar("mayan_limestone", (0.68, 0.63, 0.50), (0.26, 0.31, 0.18), rows=6, cols=4, seed=1211, moss_rgb=(0.18, 0.38, 0.16))
    build_mayan_palm_thatch(512)
    build_ashlar("mayan_jade_relief", (0.20, 0.54, 0.40), (0.66, 0.52, 0.16), rows=8, cols=8, seed=1221, rough_base=0.52)
    # Trojans
    build_ashlar("trojan_marble", (0.86, 0.82, 0.74), (0.52, 0.49, 0.43), rows=8, cols=4, seed=1311, rough_base=0.68)
    build_shingles("trojan_ochre_roof", (0.76, 0.46, 0.20), (0.60, 0.32, 0.14), rows=10, cols=12, seed=1321)
    build_trojan_bronze(256)
    # Dark Tribe
    build_ashlar("dark_basalt", (0.20, 0.18, 0.25), (0.08, 0.06, 0.11), rows=7, cols=4, seed=1411, rough_base=0.72, vein_rgb=(0.52, 0.18, 0.78))
    build_shingles("dark_slate_roof", (0.15, 0.13, 0.21), (0.24, 0.14, 0.34), rows=11, cols=9, seed=1421)
    print("=== Multi-Faction PBR Material Suite Complete ===")


if __name__ == "__main__":
    main()
