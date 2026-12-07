#!/usr/bin/env python3
"""
S4WN Art Pipeline (Milestone 1) — Seamless 1024x1024 PBR Terrain, Road & Apron Suite

Generates all 7 biome RGBA textures (RGB = Art-Bible Painterly Albedo, A = Physical
Heightmap for true height-blended splatting in SplatTerrainRenderer.ts), plus:
  - terrain_detail_normal.png (1024x1024 multi-octave tangent-space micro-relief)
  - road_cobble.png (Hand-hewn Roman basalt/travertine flagstones with mossy joints)
  - road_dirt.png (Packed ochre Mediterranean cart track with gravel & ruts)
  - terrain_apron.png (Radial-feathered stone-and-earth building courtyard apron)

100% original procedural art calibrated to scripts/art_pipeline/art_bible.json.
"""

import json
import math
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BIBLE_PATH = os.path.join(os.path.dirname(__file__), "art_bible.json")
TERRAIN_DIR = os.path.join(ROOT, "assets", "terrain")
TEX_DIR = os.path.join(ROOT, "assets", "textures")
os.makedirs(TERRAIN_DIR, exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)

with open(BIBLE_PATH, "r", encoding="utf-8") as f:
    BIBLE = json.load(f)

BIOME_PAL = BIBLE["palettes"]["biomes"]


def col_rgb(key: str) -> np.ndarray:
    return np.array(BIOME_PAL[key], dtype=np.float32)


# ── Seamless Periodic Noise Primitives ────────────────────────────────


def periodic_value_noise(size: int, freq: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((freq, freq), dtype=np.float32)
    coords = np.linspace(0.0, float(freq), size, endpoint=False, dtype=np.float32)
    ci = np.floor(coords).astype(np.int32)
    cf = coords - ci
    u = cf * cf * cf * (cf * (cf * 6.0 - 15.0) + 10.0)
    c0 = ci % freq
    c1 = (ci + 1) % freq

    n00 = grid[np.ix_(c0, c0)]
    n10 = grid[np.ix_(c0, c1)]
    n01 = grid[np.ix_(c1, c0)]
    n11 = grid[np.ix_(c1, c1)]
    nx0 = n00 * (1.0 - u[None, :]) + n10 * u[None, :]
    nx1 = n01 * (1.0 - u[None, :]) + n11 * u[None, :]
    return nx0 * (1.0 - u[:, None]) + nx1 * u[:, None]


def periodic_fbm(size: int, octaves: list[tuple[int, float]], seed: int) -> np.ndarray:
    acc = np.zeros((size, size), dtype=np.float32)
    wsum = 0.0
    for idx, (freq, w) in enumerate(octaves):
        acc += periodic_value_noise(size, freq, seed + idx * 131) * w
        wsum += w
    return acc / max(wsum, 1e-6)


def periodic_ridged_fbm(size: int, octaves: list[tuple[int, float]], seed: int) -> np.ndarray:
    acc = np.zeros((size, size), dtype=np.float32)
    wsum = 0.0
    for idx, (freq, w) in enumerate(octaves):
        n = periodic_value_noise(size, freq, seed + idx * 173)
        r = 1.0 - np.abs(n * 2.0 - 1.0)
        acc += (r * r) * w
        wsum += w
    return acc / max(wsum, 1e-6)


def periodic_aniso_noise(size: int, fx: int, fy: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((fy, fx), dtype=np.float32)
    xs = np.linspace(0.0, float(fx), size, endpoint=False, dtype=np.float32)
    ys = np.linspace(0.0, float(fy), size, endpoint=False, dtype=np.float32)
    xi = np.floor(xs).astype(np.int32)
    yi = np.floor(ys).astype(np.int32)
    u = xs - xi
    v = ys - yi
    u = u * u * (3.0 - 2.0 * u)
    v = v * v * (3.0 - 2.0 * v)
    n00 = grid[np.ix_(yi % fy, xi % fx)]
    n10 = grid[np.ix_(yi % fy, (xi + 1) % fx)]
    n01 = grid[np.ix_((yi + 1) % fy, xi % fx)]
    n11 = grid[np.ix_((yi + 1) % fy, (xi + 1) % fx)]
    return (n00 * (1.0 - u[None, :]) + n10 * u[None, :]) * (1.0 - v[:, None]) + (
        n01 * (1.0 - u[None, :]) + n11 * u[None, :]
    ) * v[:, None]


def periodic_worley(size: int, cells: int, seed: int, jitter: float = 0.85):
    """Return seamless (f1, f2, edge_dist, cell_id) for periodic Worley/Voronoi cells."""
    rng = np.random.default_rng(seed)
    pts_x = (np.arange(cells)[None, :] + 0.5 + (rng.random((cells, cells)) - 0.5) * jitter) / cells
    pts_y = (np.arange(cells)[:, None] + 0.5 + (rng.random((cells, cells)) - 0.5) * jitter) / cells
    cell_vals = rng.random((cells, cells), dtype=np.float32)

    u = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    xx, yy = np.meshgrid(u, u)
    gx = np.floor(xx * cells).astype(np.int32)
    gy = np.floor(yy * cells).astype(np.int32)

    f1 = np.full((size, size), 99.0, dtype=np.float32)
    f2 = np.full((size, size), 99.0, dtype=np.float32)
    cid = np.zeros((size, size), dtype=np.float32)

    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            nx = (gx + dx) % cells
            ny = (gy + dy) % cells
            px = pts_x[ny, nx]
            py = pts_y[ny, nx]
            ddx = xx - px
            ddx -= np.round(ddx)
            ddy = yy - py
            ddy -= np.round(ddy)
            dist = np.sqrt(ddx * ddx + ddy * ddy) * cells
            closer1 = dist < f1
            closer2 = (~closer1) & (dist < f2)
            f2 = np.where(closer1, f1, np.where(closer2, dist, f2))
            f1 = np.where(closer1, dist, f1)
            cid = np.where(closer1, cell_vals[ny, nx], cid)

    edge = np.clip(f2 - f1, 0.0, 1.0)
    return np.clip(f1, 0.0, 1.5), np.clip(f2, 0.0, 1.5), edge, cid


def domain_warp(field: np.ndarray, wx: np.ndarray, wy: np.ndarray, strength: float) -> np.ndarray:
    size = field.shape[0]
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    sx = (x + (wx - 0.5) * strength) % size
    sy = (y + (wy - 0.5) * strength) % size
    x0 = np.floor(sx).astype(np.int32) % size
    y0 = np.floor(sy).astype(np.int32) % size
    x1 = (x0 + 1) % size
    y1 = (y0 + 1) % size
    fx = sx - np.floor(sx)
    fy = sy - np.floor(sy)
    return (
        field[y0, x0] * (1 - fx) * (1 - fy)
        + field[y0, x1] * fx * (1 - fy)
        + field[y1, x0] * (1 - fx) * fy
        + field[y1, x1] * fx * fy
    )


def height_to_normal(height: np.ndarray, strength: float = 3.2) -> np.ndarray:
    h = height.astype(np.float32)
    dx = (
        np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)
        + 0.5 * (np.roll(np.roll(h, -1, axis=1), -1, axis=0) - np.roll(np.roll(h, 1, axis=1), -1, axis=0))
        + 0.5 * (np.roll(np.roll(h, -1, axis=1), 1, axis=0) - np.roll(np.roll(h, 1, axis=1), 1, axis=0))
    ) * 0.5
    dy = (
        np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)
        + 0.5 * (np.roll(np.roll(h, -1, axis=0), -1, axis=1) - np.roll(np.roll(h, 1, axis=0), -1, axis=1))
        + 0.5 * (np.roll(np.roll(h, -1, axis=0), 1, axis=1) - np.roll(np.roll(h, 1, axis=0), 1, axis=1))
    ) * 0.5

    nx = -dx * strength
    ny = -dy * strength
    nz = np.ones_like(h)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([(nx * inv_len) * 0.5 + 0.5, (ny * inv_len) * 0.5 + 0.5, (nz * inv_len) * 0.5 + 0.5], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def save_rgba(path: str, rgb: np.ndarray, height: np.ndarray) -> np.ndarray:
    rgba = np.zeros((rgb.shape[0], rgb.shape[1], 4), dtype=np.uint8)
    rgb_u8 = np.clip(rgb * 255.0, 0, 255).astype(np.uint8)
    rgba[..., :3] = rgb_u8
    h_norm = np.clip((height - height.min()) / max(height.max() - height.min(), 1e-5), 0.0, 1.0)
    rgba[..., 3] = np.clip(h_norm * 255.0, 0, 255).astype(np.uint8)
    Image.fromarray(rgba, mode="RGBA").save(path, optimize=True)
    print(f"  ✓ {os.path.relpath(path, ROOT)} ({os.path.getsize(path) / 1024:.0f} KB)")
    return rgb_u8


def draw_periodic_ellipse(draw: ImageDraw.ImageDraw, size: int, cx, cy, rx, ry, color):
    for ox in (-size, 0, size):
        for oy in (-size, 0, size):
            if cx + ox + rx >= 0 and cx + ox - rx <= size and cy + oy + ry >= 0 and cy + oy - ry <= size:
                draw.ellipse([cx + ox - rx, cy + oy - ry, cx + ox + rx, cy + oy + ry], fill=color)


# ── Biome 1: Lush Velvety Mediterranean Meadow Grass ──────────────────


def build_grass(size: int = 1024) -> np.ndarray:
    wx = periodic_fbm(size, [(4, 0.6), (10, 0.4)], seed=101)
    wy = periodic_fbm(size, [(4, 0.6), (10, 0.4)], seed=103)
    macro = domain_warp(periodic_fbm(size, [(4, 0.45), (8, 0.30), (16, 0.25)], seed=107), wx, wy, 42.0)

    # Pure isotropic domain-warped multi-octave meadow turf (zero axis-aligned plaid!)
    tuft_med = domain_warp(periodic_fbm(size, [(20, 0.45), (44, 0.35), (88, 0.20)], seed=111), wx, wy, 28.0)
    tuft_fine = periodic_fbm(size, [(64, 0.45), (128, 0.35), (256, 0.20)], seed=117)
    blades = tuft_med * 0.58 + tuft_fine * 0.42

    c_deep = col_rgb("grassDeep")
    c_base = col_rgb("grassBase")
    c_sun = col_rgb("grassSunlit")
    c_warm = np.array([0.56, 0.64, 0.24], dtype=np.float32)

    t = np.clip(macro * 0.52 + blades * 0.48, 0.0, 1.0)[..., None]
    rgb = c_deep * (1.0 - t) + c_base * t
    sun_w = np.clip((blades - 0.45) * 2.2, 0.0, 1.0) * np.clip(macro * 1.4, 0.25, 1.0)
    rgb = rgb * (1.0 - sun_w[..., None] * 0.72) + c_sun * (sun_w[..., None] * 0.72)
    warm_w = np.clip((macro - 0.60) * 2.5, 0.0, 0.42)[..., None]
    rgb = rgb * (1.0 - warm_w) + c_warm * warm_w
    shd = np.clip((0.38 - blades) * 2.4, 0.0, 0.42)[..., None]
    rgb *= (1.0 - shd * 0.52)

    # Restrained clover & daisy flecks clustered naturally
    img = Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(142)
    clover_field = periodic_fbm(size, [(8, 0.6), (18, 0.4)], seed=149)
    for _ in range(180):
        fx = float(rng.uniform(0, size))
        fy = float(rng.uniform(0, size))
        if clover_field[int(fy) % size, int(fx) % size] < 0.60:
            continue
        r = float(rng.uniform(1.2, 2.2))
        fl = (232, 226, 184) if rng.random() > 0.35 else (238, 204, 92)
        draw_periodic_ellipse(draw, size, fx, fy, r, r, fl)

    out_rgb = np.asarray(img, dtype=np.float32) / 255.0
    height = np.clip(0.25 + blades * 0.60 + macro * 0.15, 0.0, 1.0)
    return save_rgba(os.path.join(TERRAIN_DIR, "terrain_grass.png"), out_rgb, height)


# ── Biome 2: Organic Mossy Woodland Forest Floor ──────────────────────


def build_forest(size: int = 1024) -> np.ndarray:
    wx = periodic_fbm(size, [(5, 0.6), (12, 0.4)], seed=201)
    wy = periodic_fbm(size, [(5, 0.6), (12, 0.4)], seed=203)

    # Pure organic domain-warped moss cushions + fine isotropic leaf litter
    moss = domain_warp(periodic_fbm(size, [(5, 0.42), (12, 0.32), (28, 0.16), (64, 0.10)], seed=209), wx, wy, 52.0)
    litter = domain_warp(periodic_fbm(size, [(20, 0.35), (48, 0.35), (112, 0.30)], seed=217), wx, wy, 28.0)
    fine = periodic_fbm(size, [(64, 0.5), (144, 0.5)], seed=223)

    c_humus = np.array([0.19, 0.16, 0.11], dtype=np.float32)
    c_floor = col_rgb("forestFloor")
    c_moss = col_rgb("forestMoss")
    c_moss_hi = np.array([0.39, 0.56, 0.23], dtype=np.float32)
    c_needle = col_rgb("forestNeedle")

    rgb = c_humus * (0.78 + litter * 0.48)[..., None]
    n_mask = np.clip((litter - 0.36) * 2.0, 0.0, 0.68)[..., None]
    rgb = rgb * (1.0 - n_mask) + (c_needle * (0.80 + fine[..., None] * 0.38)) * n_mask
    fl_mask = np.clip((moss - 0.28) * 2.2, 0.0, 0.88)[..., None]
    rgb = rgb * (1.0 - fl_mask) + c_floor * fl_mask
    m_mask = np.clip((moss - 0.42) * 2.6, 0.0, 0.90)[..., None]
    rgb = rgb * (1.0 - m_mask) + c_moss * m_mask
    hi_mask = np.clip((moss - 0.60) * 3.0, 0.0, 0.62)[..., None]
    rgb = rgb * (1.0 - hi_mask) + c_moss_hi * hi_mask

    height = np.clip(moss * 0.62 + litter * 0.24 + fine * 0.14, 0.0, 1.0)
    return save_rgba(os.path.join(TERRAIN_DIR, "terrain_forest.png"), rgb, height)


# ── Biome 3: Fractured Stratified Alpine Granite & Limestone ──────────


def build_mountain(size: int = 1024) -> np.ndarray:
    wx = periodic_fbm(size, [(4, 0.55), (10, 0.30), (24, 0.15)], seed=301)
    wy = periodic_fbm(size, [(4, 0.55), (10, 0.30), (24, 0.15)], seed=307)

    # Sharp domain-warped geological ridges + horizontal strata + micro-chipped granite
    ridge_macro = domain_warp(
        periodic_ridged_fbm(size, [(5, 0.42), (10, 0.32), (22, 0.16), (48, 0.10)], seed=311),
        wx, wy, 42.0,
    )
    ridge_fine = domain_warp(
        periodic_ridged_fbm(size, [(18, 0.45), (36, 0.35), (84, 0.20)], seed=317),
        wx, wy, 18.0,
    )
    strata_y = np.linspace(0.0, math.tau * 7.0, size, endpoint=False)[:, None]
    strata = 0.5 + 0.35 * np.sin(strata_y + wx * 6.5) + 0.15 * np.sin(strata_y * 2.0 - wy * 4.2)
    grit = periodic_fbm(size, [(48, 0.5), (112, 0.5)], seed=323)

    # Directional bevel lighting baked subtly into height for faceted alpine rock feel
    height = np.clip(ridge_macro * 0.52 + ridge_fine * 0.26 + strata * 0.12 + grit * 0.10, 0.0, 1.0)
    slope_x = np.roll(height, -2, axis=1) - np.roll(height, 2, axis=1)
    slope_y = np.roll(height, -2, axis=0) - np.roll(height, 2, axis=0)
    facet_lit = np.clip(0.5 + (slope_x * 2.4 + slope_y * 2.8), 0.12, 0.98)

    c_base = col_rgb("mountainBase")
    c_hi = col_rgb("mountainHighlight")
    c_crev = col_rgb("mountainCrevice")
    c_warm = np.array([0.52, 0.49, 0.43], dtype=np.float32)
    c_lichen = np.array([0.44, 0.51, 0.34], dtype=np.float32)

    rgb = c_base * (0.76 + strata * 0.22 + grit * 0.18)[..., None]
    rgb = rgb * (1.0 - (wx[..., None] * 0.30)) + c_warm * (wx[..., None] * 0.30)
    # Lit upper facets
    hi_w = np.clip((facet_lit - 0.52) * 1.9, 0.0, 0.72)[..., None]
    rgb = rgb * (1.0 - hi_w) + c_hi * hi_w
    # Deep dark rock fissures
    crev_w = np.clip((0.40 - height) * 2.6, 0.0, 0.86)[..., None]
    rgb = rgb * (1.0 - crev_w) + c_crev * crev_w
    # Restrained alpine lichen flecks
    lich = periodic_fbm(size, [(10, 0.55), (24, 0.45)], seed=331)
    l_mask = np.clip((lich - 0.68) * 4.5, 0.0, 0.38) * np.clip((height - 0.48) * 2.0, 0.0, 1.0)
    rgb = rgb * (1.0 - l_mask[..., None]) + c_lichen * l_mask[..., None]

    return save_rgba(os.path.join(TERRAIN_DIR, "terrain_mountain.png"), rgb, height)


# ── Biome 4: Wind-Sculpted Coastal & Dune Sand ────────────────────────


def build_desert(size: int = 1024) -> np.ndarray:
    wx = periodic_fbm(size, [(4, 0.65), (10, 0.35)], seed=401)
    grain = periodic_fbm(size, [(48, 0.5), (96, 0.5)], seed=409)
    y = np.linspace(0, math.tau * 18.0, size, endpoint=False)[:, None]
    x = np.linspace(0, math.tau * 2.0, size, endpoint=False)[None, :]
    phase = y + x + wx * 5.2
    ripple = 0.5 + 0.38 * np.sin(phase) + 0.12 * np.sin(phase * 2.0 - 0.7)
    height = np.clip(ripple * 0.78 + grain * 0.22, 0.0, 1.0)

    c_sand = col_rgb("desertSand")
    c_shd = col_rgb("desertShadow")
    t = np.clip(height * 1.15 - 0.1, 0.0, 1.0)[..., None]
    rgb = c_shd * (1.0 - t) + c_sand * t
    sparkle = np.clip((grain - 0.76) * 4.0, 0.0, 0.16)[..., None]
    rgb = np.clip(rgb + sparkle * np.array([0.22, 0.20, 0.16]), 0.0, 0.90)

    return save_rgba(os.path.join(TERRAIN_DIR, "terrain_desert.png"), rgb, height)


# ── Biome 5: Alpine Powder & Wind-Carved Snowdrifts ───────────────────


def build_snow(size: int = 1024) -> np.ndarray:
    wx = periodic_fbm(size, [(4, 0.6), (8, 0.4)], seed=501)
    wy = periodic_fbm(size, [(4, 0.6), (8, 0.4)], seed=507)
    drifts = domain_warp(periodic_fbm(size, [(5, 0.45), (12, 0.35), (28, 0.20)], seed=513), wx, wy, 28.0)
    spark = periodic_fbm(size, [(64, 0.5), (128, 0.5)], seed=521)
    height = np.clip(drifts * 0.86 + spark * 0.14, 0.0, 1.0)

    c_hi = col_rgb("snowBright")
    c_low = col_rgb("snowHollow")
    t = np.clip((height - 0.18) * 1.35, 0.0, 1.0)[..., None]
    rgb = c_low * (1.0 - t) + c_hi * t
    glint = np.clip((spark - 0.78) * 4.5, 0.0, 0.14)[..., None]
    rgb = np.clip(rgb + glint, 0.0, 0.95)

    return save_rgba(os.path.join(TERRAIN_DIR, "terrain_snow.png"), rgb, height)


# ── Biome 6: Marshland Peat & Sedge Swamp ─────────────────────────────


def build_swamp(size: int = 1024) -> np.ndarray:
    wx = periodic_fbm(size, [(5, 0.6), (12, 0.4)], seed=601)
    wy = periodic_fbm(size, [(5, 0.6), (12, 0.4)], seed=603)
    sedge = domain_warp(periodic_fbm(size, [(6, 0.45), (16, 0.35), (40, 0.20)], seed=607), wx, wy, 36.0)
    fine = periodic_fbm(size, [(32, 0.55), (72, 0.45)], seed=613)
    height = np.clip(sedge * 0.72 + fine * 0.28, 0.0, 1.0)

    c_peat = col_rgb("swampPeat")
    c_mud = col_rgb("swampMud")
    c_moss = col_rgb("forestMoss") * 0.82
    t = np.clip((height - 0.22) * 1.6, 0.0, 1.0)[..., None]
    rgb = c_mud * (1.0 - t) + c_peat * t
    m = np.clip((sedge - 0.50) * 2.5, 0.0, 0.68)[..., None]
    rgb = rgb * (1.0 - m) + c_moss * m

    return save_rgba(os.path.join(TERRAIN_DIR, "terrain_swamp.png"), rgb, height)


# ── Biome 7: Sun-Dappled Riverbed & Coastal Pebbles ───────────────────


def build_water_seabed(size: int = 1024) -> np.ndarray:
    wx = periodic_fbm(size, [(6, 0.6), (16, 0.4)], seed=701)
    wy = periodic_fbm(size, [(6, 0.6), (16, 0.4)], seed=703)
    f1, _, edge, cid = periodic_worley(size, 26, seed=709, jitter=0.92)
    f1 = domain_warp(f1, wx, wy, 7.0)
    edge = domain_warp(edge, wx, wy, 7.0)
    ripple = periodic_fbm(size, [(6, 0.55), (16, 0.30), (36, 0.15)], seed=713)
    pebble = np.clip(1.0 - f1 * 1.15, 0.0, 1.0)
    pebble_mask = np.clip((edge - 0.08) * 5.0, 0.0, 1.0) * np.clip(pebble * 1.4, 0.0, 1.0)
    height = np.clip(ripple * 0.45 + pebble_mask * 0.55, 0.0, 1.0)

    c_sand = col_rgb("seabedSand")
    c_peb = col_rgb("seabedPebble")
    rgb = c_sand * (0.85 + ripple * 0.28)[..., None]
    p_col = c_peb * (0.72 + cid * 0.52)[..., None]
    rgb = rgb * (1.0 - pebble_mask[..., None] * 0.72) + p_col * (pebble_mask[..., None] * 0.72)

    return save_rgba(os.path.join(TERRAIN_DIR, "terrain_water.png"), rgb, height)


# ── High-Frequency Multi-Octave Terrain Detail Normal ─────────────────


def build_detail_normal(size: int = 1024):
    fbm = periodic_fbm(size, [(16, 0.34), (32, 0.30), (64, 0.22), (128, 0.14)], seed=809)
    ridge = periodic_ridged_fbm(size, [(24, 0.55), (64, 0.45)], seed=817)
    h = fbm * 0.68 + ridge * 0.32
    nrm = height_to_normal(h, strength=3.4)
    path = os.path.join(TERRAIN_DIR, "terrain_detail_normal.png")
    Image.fromarray(nrm, mode="RGB").save(path, optimize=True)
    print(f"  ✓ {os.path.relpath(path, ROOT)} ({os.path.getsize(path) / 1024:.0f} KB)")


# ── Hand-Hewn Roman Flagstone Road, Dirt Track & Courtyard Apron ──────


def build_roads_and_apron(size: int = 512) -> tuple[np.ndarray, np.ndarray]:
    wx = periodic_fbm(size, [(8, 0.6), (20, 0.4)], seed=901)
    wy = periodic_fbm(size, [(8, 0.6), (20, 0.4)], seed=903)
    _, _, edge, cid = periodic_worley(size, 11, seed=905, jitter=0.80)
    # Domain-warp stone edges so Roman flagstones look hand-chiseled, not mathematical polygons
    edge = domain_warp(edge, wx, wy, 9.5)
    cid = domain_warp(cid, wx, wy, 9.5)
    grain = periodic_fbm(size, [(16, 0.45), (48, 0.35), (96, 0.20)], seed=907)

    stone_mask = np.clip((edge - 0.07) * 9.5, 0.0, 1.0)
    bevel = np.clip((edge - 0.07) * 3.6, 0.0, 1.0)
    # Warm Roman travertine + cool basalt variety
    warm_stone = np.array([0.65, 0.60, 0.52], dtype=np.float32)
    cool_stone = np.array([0.48, 0.47, 0.44], dtype=np.float32)
    base_stone = cool_stone * (1.0 - cid[..., None]) + warm_stone * cid[..., None]
    base_stone *= (0.84 + grain[..., None] * 0.26) * (0.82 + bevel[..., None] * 0.22)
    mortar = np.array([0.21, 0.25, 0.15], dtype=np.float32) * (0.78 + grain[..., None] * 0.36)
    cobble_rgb = mortar * (1.0 - stone_mask[..., None]) + base_stone * stone_mask[..., None]
    cobble_u8 = np.clip(cobble_rgb * 255.0, 0, 255).astype(np.uint8)
    cobble_path = os.path.join(TEX_DIR, "road_cobble.png")
    Image.fromarray(cobble_u8, mode="RGB").save(cobble_path, optimize=True)
    print(f"  ✓ {os.path.relpath(cobble_path, ROOT)} ({os.path.getsize(cobble_path) / 1024:.0f} KB)")

    # Country Dirt Road
    d_fbm = periodic_fbm(size, [(6, 0.45), (18, 0.35), (48, 0.20)], seed=919)
    peb_f1, _, _, _ = periodic_worley(size, 36, seed=923, jitter=0.9)
    u = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)[None, :]
    ruts = np.exp(-((u - 0.30) / 0.09) ** 2) + np.exp(-((u - 0.70) / 0.09) ** 2)
    earth = np.array([0.55, 0.44, 0.29], dtype=np.float32) * (0.82 + d_fbm[..., None] * 0.32)
    earth *= (1.0 - ruts[..., None] * 0.16)
    pebbles = np.clip((0.32 - peb_f1) * 4.0, 0.0, 1.0)[..., None]
    dirt_rgb = earth * (1.0 - pebbles * 0.38) + np.array([0.66, 0.62, 0.54]) * (pebbles * 0.38)
    dirt_u8 = np.clip(dirt_rgb * 255.0, 0, 255).astype(np.uint8)
    dirt_path = os.path.join(TEX_DIR, "road_dirt.png")
    Image.fromarray(dirt_u8, mode="RGB").save(dirt_path, optimize=True)
    print(f"  ✓ {os.path.relpath(dirt_path, ROOT)} ({os.path.getsize(dirt_path) / 1024:.0f} KB)")

    # Radial-Feathered Courtyard Building Apron (RGBA)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size - 0.5
    rad = np.sqrt(xx * xx + yy * yy) * 2.0
    noise_edge = periodic_fbm(size, [(6, 0.55), (16, 0.45)], seed=937)
    r_noisy = rad + (noise_edge - 0.5) * 0.24
    alpha = np.clip(1.0 - np.clip((r_noisy - 0.58) / 0.38, 0.0, 1.0), 0.0, 1.0)
    alpha = alpha * alpha * (3.0 - 2.0 * alpha)
    inner_stone = np.clip(1.0 - np.clip((r_noisy - 0.32) / 0.36, 0.0, 1.0), 0.0, 1.0)[..., None]
    apron_rgb = dirt_rgb * (1.0 - inner_stone * 0.72) + cobble_rgb * (inner_stone * 0.72)
    apron_rgba = np.zeros((size, size, 4), dtype=np.uint8)
    apron_rgba[..., :3] = np.clip(apron_rgb * 255.0, 0, 255).astype(np.uint8)
    apron_rgba[..., 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
    apron_path = os.path.join(TEX_DIR, "terrain_apron.png")
    Image.fromarray(apron_rgba, mode="RGBA").save(apron_path, optimize=True)
    print(f"  ✓ {os.path.relpath(apron_path, ROOT)} ({os.path.getsize(apron_path) / 1024:.0f} KB)")
    return cobble_u8, dirt_u8


def main():
    print("=== S4WN Art Pipeline: Building 1024x1024 Seamless PBR Terrain Suite (v2) ===")
    tiles = [
        ("Grass", build_grass(1024)),
        ("Forest", build_forest(1024)),
        ("Mountain", build_mountain(1024)),
        ("Desert", build_desert(1024)),
        ("Snow", build_snow(1024)),
        ("Swamp", build_swamp(1024)),
        ("Seabed", build_water_seabed(1024)),
    ]
    build_detail_normal(1024)
    cobble, dirt = build_roads_and_apron(512)
    tiles.append(("Cobble", cobble))
    tiles.append(("Dirt", dirt))

    # Build RGB-only QA contact sheet in scratch/
    qa_dir = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/b069c283-de68-4542-af18-b3fa84e75baf/scratch"
    os.makedirs(qa_dir, exist_ok=True)
    cell = 256
    sheet = Image.new("RGB", (cell * 3, cell * 3), (24, 24, 24))
    for i, (_name, arr) in enumerate(tiles[:9]):
        im = Image.fromarray(arr, mode="RGB").resize((cell, cell), Image.Resampling.LANCZOS)
        sheet.paste(im, ((i % 3) * cell, (i // 3) * cell))
    qa_path = os.path.join(qa_dir, "terrain_qa_sheet.png")
    sheet.save(qa_path)
    print(f"  ✓ QA Contact Sheet: {qa_path}")
    print("=== Terrain PBR Suite Complete ===")


if __name__ == "__main__":
    main()
