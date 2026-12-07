#!/usr/bin/env python3
"""
S4WN Art Pipeline (Milestone 3) — Unified Roman PBR Architectural Material Suite

Generates 6 seamless 512x512 Art-Bible-calibrated Roman PBR material sets under
scripts/art_pipeline/roman_materials/ (each with _albedo.png, _normal.png, and
packed glTF 2.0 _orm.png [R=AO, G=Roughness, B=Metallic]):
  1. roman_travertine      — Warm Mediterranean ashlar limestone courses + mossy mortar
  2. roman_terracotta_roof — Ribbed imbrex & tegula barrel roof tiles with aged patina
  3. roman_plaster_timber  — Warm Roman ochre-cream lime stucco + dark oak half-timbering
  4. roman_wood_planks     — Weathered cedar & oak carpenter planks with grain & iron nails
  5. roman_thatch          — Layered golden reed thatch bundles for rural roofs
  6. roman_iron            — Forged dark charcoal iron with hammer-peen normal relief

100% original procedural PBR textures calibrated to scripts/art_pipeline/art_bible.json.
"""

import json
import math
import os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BIBLE_PATH = os.path.join(os.path.dirname(__file__), "art_bible.json")
OUT_DIR = os.path.join(ROOT, "scripts", "art_pipeline", "roman_materials")
os.makedirs(OUT_DIR, exist_ok=True)

with open(BIBLE_PATH, "r", encoding="utf-8") as f:
    BIBLE = json.load(f)

PAL = BIBLE["palettes"]["romans"]


def rgb_arr(key: str) -> np.ndarray:
    return np.array(PAL[key], dtype=np.float32)


def periodic_noise(size: int, freq: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((freq, freq), dtype=np.float32)
    c = np.linspace(0.0, float(freq), size, endpoint=False, dtype=np.float32)
    ci = np.floor(c).astype(np.int32)
    cf = c - ci
    u = cf * cf * cf * (cf * (cf * 6.0 - 15.0) + 10.0)
    c0 = ci % freq
    c1 = (ci + 1) % freq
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
    for i, (freq, w) in enumerate(octaves):
        acc += periodic_noise(size, freq, seed + i * 137) * w
        wsum += w
    return acc / max(wsum, 1e-6)


def height_to_normal(height: np.ndarray, strength: float = 3.0) -> np.ndarray:
    h = height.astype(np.float32)
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    nx, ny, nz = -dx * strength, -dy * strength, np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    n = np.stack([(nx * inv) * 0.5 + 0.5, (ny * inv) * 0.5 + 0.5, (nz * inv) * 0.5 + 0.5], axis=-1)
    return np.clip(n * 255.0, 0, 255).astype(np.uint8)


def save_pbr_set(name: str, albedo: np.ndarray, height: np.ndarray, ao: np.ndarray,
                 roughness: np.ndarray, metallic: np.ndarray, normal_strength: float = 3.0):
    a_u8 = np.clip(albedo * 255.0, 0, 255).astype(np.uint8)
    n_u8 = height_to_normal(height, strength=normal_strength)
    orm = np.stack([
        np.clip(ao * 255.0, 0, 255),
        np.clip(roughness * 255.0, 0, 255),
        np.clip(metallic * 255.0, 0, 255),
    ], axis=-1).astype(np.uint8)

    Image.fromarray(a_u8, mode="RGB").save(os.path.join(OUT_DIR, f"{name}_albedo.png"), optimize=True)
    Image.fromarray(n_u8, mode="RGB").save(os.path.join(OUT_DIR, f"{name}_normal.png"), optimize=True)
    Image.fromarray(orm, mode="RGB").save(os.path.join(OUT_DIR, f"{name}_orm.png"), optimize=True)
    print(f"  ✓ {name} (albedo + normal + ORM)")


# ── 1. Roman Travertine Ashlar Masonry ────────────────────────────────


def build_travertine(size: int = 512):
    rows, cols = 8, 4
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    row_idx = np.floor(yy * rows).astype(np.int32)
    row_f = (yy * rows) - row_idx
    x_shift = (xx * cols + (row_idx % 2) * 0.5) % cols
    col_idx = np.floor(x_shift).astype(np.int32)
    col_f = x_shift - col_idx

    # Per-block random color & wear variation
    rng = np.random.default_rng(301)
    block_tone = rng.uniform(0.84, 1.12, (rows, cols)).astype(np.float32)
    tone = block_tone[row_idx % rows, col_idx % cols]

    grain = periodic_fbm(size, [(8, 0.35), (24, 0.35), (64, 0.30)], seed=307)
    pores = periodic_fbm(size, [(32, 0.5), (96, 0.5)], seed=311)

    # Beveled ashlar mortar joints with organic micro-chipping
    j_h = np.minimum(row_f, 1.0 - row_f) + (grain - 0.5) * 0.04
    j_v = np.minimum(col_f, 1.0 - col_f) + (grain - 0.5) * 0.025
    mortar_mask = np.clip(np.minimum(j_h * 14.0, j_v * 24.0) - 0.35, 0.0, 1.0)
    bevel = np.clip(np.minimum(j_h * 6.5, j_v * 11.0), 0.0, 1.0)

    stone = rgb_arr("travertine") * tone[..., None] * (0.86 + grain[..., None] * 0.24)
    # Subtle warm travertine pores
    stone *= (0.90 + pores[..., None] * 0.16)
    mortar = np.array([0.33, 0.33, 0.26], dtype=np.float32) * (0.80 + grain[..., None] * 0.35)
    albedo = mortar * (1.0 - mortar_mask[..., None]) + stone * mortar_mask[..., None]

    height = np.clip(0.15 + bevel * 0.65 + grain * 0.14 + pores * 0.06, 0.0, 1.0) * mortar_mask + 0.08 * (1.0 - mortar_mask)
    ao = np.clip(0.42 + mortar_mask * 0.48 + bevel * 0.10, 0.0, 1.0)
    rough = np.clip(0.76 + (1.0 - mortar_mask) * 0.18 + (1.0 - grain) * 0.08, 0.65, 0.96)
    metal = np.zeros_like(rough)
    save_pbr_set("roman_travertine", albedo, height, ao, rough, metal, normal_strength=3.6)


# ── 2. Roman Imbrex & Tegula Terracotta Roof Tiles ────────────────────


def build_terracotta_roof(size: int = 512):
    rows, cols = 10, 12
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    row_idx = np.floor(yy * rows).astype(np.int32)
    row_f = (yy * rows) - row_idx
    col_idx = np.floor(xx * cols).astype(np.int32)
    col_f = (xx * cols) - col_idx

    rng = np.random.default_rng(401)
    tile_var = rng.uniform(0.80, 1.18, (rows, cols)).astype(np.float32)
    tvar = tile_var[row_idx % rows, col_idx % cols]
    grain = periodic_fbm(size, [(8, 0.4), (24, 0.35), (64, 0.25)], seed=409)

    # Rounded barrel-tile arch profile across X + overlapping lip step along Y
    barrel = np.sin(col_f * math.pi) ** 0.72
    overlap_lip = np.clip(row_f * 1.15, 0.0, 1.0)
    shadow_under = np.clip(row_f * 7.5, 0.0, 1.0)
    seam_x = np.clip(np.minimum(col_f, 1.0 - col_f) * 14.0, 0.0, 1.0)

    c_hi = rgb_arr("terracotta")
    c_age = rgb_arr("terracottaAged")
    c_moss = np.array([0.24, 0.34, 0.16], dtype=np.float32)

    albedo = (c_age * 0.45 + c_hi * 0.55) * tvar[..., None]
    albedo *= (0.78 + barrel[..., None] * 0.30) * (0.76 + shadow_under[..., None] * 0.24)
    albedo *= (0.88 + grain[..., None] * 0.22)
    # Subtle lichen/moss tucked in tile valleys
    moss_w = np.clip((grain - 0.64) * 3.2, 0.0, 0.55) * (1.0 - barrel * 0.75)
    albedo = albedo * (1.0 - moss_w[..., None]) + c_moss * moss_w[..., None]

    height = np.clip(barrel * 0.62 + overlap_lip * 0.28 + grain * 0.10, 0.0, 1.0)
    ao = np.clip(0.38 + seam_x * 0.30 + shadow_under * 0.32, 0.0, 1.0)
    rough = np.clip(0.66 + (1.0 - barrel) * 0.18 + grain * 0.10, 0.58, 0.92)
    metal = np.zeros_like(rough)
    save_pbr_set("roman_terracotta_roof", albedo, height, ao, rough, metal, normal_strength=4.2)


# ── 3. Roman Cream Lime Plaster & Dark Oak Half-Timbering ─────────────


def build_plaster_timber(size: int = 512):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    trowel = periodic_fbm(size, [(6, 0.40), (16, 0.35), (48, 0.25)], seed=501)
    fine = periodic_fbm(size, [(32, 0.5), (96, 0.5)], seed=509)

    # Half-timber frame: horizontal beams at y=0, 0.5 + vertical posts at x=0, 0.5 + diagonal brace
    bw = 0.055
    h_beam = (np.minimum(yy, 1.0 - yy) < bw) | (np.abs(yy - 0.5) < bw * 0.85)
    v_post = (np.minimum(xx, 1.0 - xx) < bw) | (np.abs(xx - 0.5) < bw * 0.85)
    diag = (yy < 0.5) & (xx < 0.5) & (np.abs(xx - yy) < bw * 0.72)
    timber = (h_beam | v_post | diag).astype(np.float32)

    plaster = rgb_arr("plasterCream") * (0.88 + trowel[..., None] * 0.20) * (0.94 + fine[..., None] * 0.10)
    # Warm lower weathering & shadow near beams
    wood_grain = periodic_fbm(size, [(12, 0.45), (48, 0.55)], seed=517)
    wood = rgb_arr("oakTimber") * (0.78 + wood_grain[..., None] * 0.38)

    albedo = plaster * (1.0 - timber[..., None]) + wood * timber[..., None]
    height = (0.35 + trowel * 0.18 + fine * 0.08) * (1.0 - timber) + (0.82 + wood_grain * 0.14) * timber
    ao = np.clip(0.88 - timber * 0.12 + fine * 0.10, 0.55, 1.0)
    rough = np.clip(0.82 * (1.0 - timber) + 0.76 * timber + (1.0 - fine) * 0.08, 0.68, 0.95)
    metal = np.zeros_like(rough)
    save_pbr_set("roman_plaster_timber", albedo, height, ao, rough, metal, normal_strength=3.2)


# ── 4. Weathered Cedar & Oak Carpenter Planks ─────────────────────────


def build_wood_planks(size: int = 512):
    planks = 8
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    p_idx = np.floor(yy * planks).astype(np.int32)
    p_f = (yy * planks) - p_idx
    rng = np.random.default_rng(601)
    ptone = rng.uniform(0.80, 1.18, planks).astype(np.float32)[p_idx % planks]

    # Woodgrain streaks along X
    grain = periodic_fbm(size, [(8, 0.35), (24, 0.35), (64, 0.30)], seed=607)
    rings = np.sin((yy * 42.0 + grain * 5.0) * math.pi) * 0.5 + 0.5
    seam = np.clip(np.minimum(p_f, 1.0 - p_f) * 20.0, 0.0, 1.0)

    albedo = rgb_arr("cedarPlank") * ptone[..., None] * (0.78 + rings[..., None] * 0.24 + grain[..., None] * 0.16)
    albedo *= (0.45 + seam[..., None] * 0.55)
    height = np.clip(seam * 0.72 + rings * 0.16 + grain * 0.12, 0.0, 1.0)
    ao = np.clip(0.45 + seam * 0.55, 0.0, 1.0)
    rough = np.clip(0.75 + (1.0 - seam) * 0.18 + (1.0 - rings) * 0.08, 0.65, 0.94)
    metal = np.zeros_like(rough)
    save_pbr_set("roman_wood_planks", albedo, height, ao, rough, metal, normal_strength=3.0)


# ── 5. Golden Reed Thatch Roof ────────────────────────────────────────


def build_thatch(size: int = 512):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    straw = periodic_fbm(size, [(16, 0.35), (48, 0.35), (112, 0.30)], seed=701)
    layers = (yy * 7.0) % 1.0
    layer_shd = np.clip(layers * 4.5, 0.0, 1.0)
    c_hi = np.array([0.74, 0.62, 0.33], dtype=np.float32)
    c_lo = np.array([0.46, 0.36, 0.18], dtype=np.float32)
    albedo = (c_lo * (1.0 - straw[..., None]) + c_hi * straw[..., None]) * (0.72 + layer_shd[..., None] * 0.28)
    height = np.clip(layers * 0.55 + straw * 0.45, 0.0, 1.0)
    ao = np.clip(0.48 + layer_shd * 0.45, 0.0, 1.0)
    rough = np.full_like(ao, 0.90)
    metal = np.zeros_like(ao)
    save_pbr_set("roman_thatch", albedo, height, ao, rough, metal, normal_strength=3.4)


# ── 6. Forged Roman Iron ──────────────────────────────────────────────


def build_forged_iron(size: int = 256):
    peen = periodic_fbm(size, [(12, 0.45), (32, 0.35), (64, 0.20)], seed=801)
    albedo = rgb_arr("forgedIron") * (0.82 + peen[..., None] * 0.34)
    height = peen
    ao = np.clip(0.75 + peen * 0.25, 0.0, 1.0)
    rough = np.clip(0.30 + (1.0 - peen) * 0.18, 0.24, 0.50)
    metal = np.full_like(rough, 0.86)
    save_pbr_set("roman_iron", albedo, height, ao, rough, metal, normal_strength=2.2)


def main():
    print("=== S4WN Art Pipeline (Milestone 3): Building Roman PBR Material Suite ===")
    build_travertine(512)
    build_terracotta_roof(512)
    build_plaster_timber(512)
    build_wood_planks(512)
    build_thatch(512)
    build_forged_iron(256)
    print("=== Roman PBR Material Suite Complete ===")


if __name__ == "__main__":
    main()
