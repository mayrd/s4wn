#!/usr/bin/env python3
"""
S4WN — Fine Painterly Terrain Texture Suite (All 7 Biomes + Detail Normal)
& Anno 1800-Style RGBA Leaf/Needle Branch Cards + Furrowed Bark Generator.

100% original procedural painterly art — zero original S4 assets.
Uses periodic multi-octave FBM noise + supersampled PIL vector foliage strokes
so every terrain texture is 100% seamless and fine-grained up close.
"""

import math
import os
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TERRAIN_DIR = os.path.join(ROOT, "assets", "terrain")
NATURE_TEX_DIR = os.path.join(ROOT, "scripts", "blender", "textures", "nature")
os.makedirs(TERRAIN_DIR, exist_ok=True)
os.makedirs(NATURE_TEX_DIR, exist_ok=True)


# ── Periodic (Seamless) Value Noise & FBM ────────────────────────────

def periodic_noise(size: int, freq: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((freq, freq), dtype=np.float32)
    ys = np.linspace(0, freq, size, endpoint=False, dtype=np.float32)
    xs = np.linspace(0, freq, size, endpoint=False, dtype=np.float32)
    yi = np.floor(ys).astype(np.int32)
    xi = np.floor(xs).astype(np.int32)
    yf = ys - yi
    xf = xs - xi
    # Quintic smoothstep
    u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
    v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)

    x0 = xi % freq
    x1 = (xi + 1) % freq
    y0 = yi % freq
    y1 = (yi + 1) % freq

    n00 = grid[np.ix_(y0, x0)]
    n10 = grid[np.ix_(y0, x1)]
    n01 = grid[np.ix_(y1, x0)]
    n11 = grid[np.ix_(y1, x1)]

    nx0 = n00 * (1 - u[None, :]) + n10 * u[None, :]
    nx1 = n01 * (1 - u[None, :]) + n11 * u[None, :]
    return nx0 * (1 - v[:, None]) + nx1 * v[:, None]


def periodic_fbm(size: int, freqs: list[int], weights: list[float], seed: int) -> np.ndarray:
    out = np.zeros((size, size), dtype=np.float32)
    total = 0.0
    for i, (f, w) in enumerate(zip(freqs, weights)):
        out += periodic_noise(size, f, seed + i * 97) * w
        total += w
    return out / max(total, 1e-6)


def periodic_anisotropic(size: int, fx: int, fy: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((fy, fx), dtype=np.float32)
    ys = np.linspace(0, fy, size, endpoint=False, dtype=np.float32)
    xs = np.linspace(0, fx, size, endpoint=False, dtype=np.float32)
    yi = np.floor(ys).astype(np.int32)
    xi = np.floor(xs).astype(np.int32)
    u = (xs - xi)
    v = (ys - yi)
    u = u * u * (3 - 2 * u)
    v = v * v * (3 - 2 * v)
    n00 = grid[np.ix_(yi % fy, xi % fx)]
    n10 = grid[np.ix_(yi % fy, (xi + 1) % fx)]
    n01 = grid[np.ix_((yi + 1) % fy, xi % fx)]
    n11 = grid[np.ix_((yi + 1) % fy, (xi + 1) % fx)]
    return (n00 * (1 - u[None, :]) + n10 * u[None, :]) * (1 - v[:, None]) + (
        n01 * (1 - u[None, :]) + n11 * u[None, :]
    ) * v[:, None]


def height_to_normal(h: np.ndarray, strength: float = 2.6) -> np.ndarray:
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * strength
    nz = np.ones_like(h)
    length = np.sqrt(dx * dx + dy * dy + nz * nz)
    nx = (-dx / length) * 0.5 + 0.5
    ny = (-dy / length) * 0.5 + 0.5
    nz = (nz / length) * 0.5 + 0.5
    rgb = np.stack([nx, ny, nz], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def mix_rgb(c0, c1, t):
    t = np.clip(t, 0.0, 1.0)[..., None]
    return np.array(c0, dtype=np.float32) * (1.0 - t) + np.array(c1, dtype=np.float32) * t


def save_rgb(arr: np.ndarray, path: str, quality: int | None = None):
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")
    if path.endswith(".jpg"):
        img.save(path, "JPEG", quality=quality or 86, optimize=True)
    else:
        img.save(path, "PNG", optimize=True)


# ── Phase 3: All 7 Fine-Grained Painterly Terrain Biomes (1024x1024) ─

def generate_all_terrains():
    S = 1024
    print("Generating 7 seamless 1024x1024 painterly terrain textures + detail normal...")

    # 1. GRASS — Lush Anno-1800 painterly meadow: seamless isotropic turf + 18,000+ wrapped curved grass blades
    macro = periodic_fbm(S, [3, 6, 12], [0.50, 0.32, 0.18], 101)
    mid = periodic_fbm(S, [18, 36, 72], [0.45, 0.35, 0.20], 117)
    fine = periodic_fbm(S, [96, 192], [0.60, 0.40], 131)
    clover = np.clip((periodic_fbm(S, [10, 22, 44], [0.5, 0.3, 0.2], 143) - 0.56) * 2.8, 0.0, 1.0)
    col = mix_rgb([64, 102, 40], [108, 146, 54], macro * 0.65 + mid * 0.35)
    col = mix_rgb(col, [52, 86, 34], np.clip((0.46 - fine) * 1.4, 0.0, 1.0) * 0.35)
    col = mix_rgb(col, [84, 128, 48], clover * 0.35)

    # Paint thousands of randomly-angled organic grass blades & tiny clover clusters wrapped seamlessly
    grass_img = Image.fromarray(np.clip(col, 0, 255).astype(np.uint8), mode="RGB")
    gdraw = ImageDraw.Draw(grass_img)
    grng = random.Random(2026)

    def draw_wrapped_blade(x0: float, y0: float, ang: float, length: float, bend: float, rgb: tuple[int, int, int], width: int):
        xm = x0 + math.cos(ang) * length * 0.55 - math.sin(ang) * bend
        ym = y0 + math.sin(ang) * length * 0.55 + math.cos(ang) * bend
        x1 = x0 + math.cos(ang) * length
        y1 = y0 + math.sin(ang) * length
        for ox in (-S, 0, S):
            if (x0 + ox < -24 and x1 + ox < -24) or (x0 + ox > S + 24 and x1 + ox > S + 24):
                continue
            for oy in (-S, 0, S):
                if (y0 + oy < -24 and y1 + oy < -24) or (y0 + oy > S + 24 and y1 + oy > S + 24):
                    continue
                gdraw.line([(x0 + ox, y0 + oy), (xm + ox, ym + oy), (x1 + ox, y1 + oy)], fill=rgb, width=width)

    # Pass A: soft shadowed meadow turf strokes
    for _ in range(9500):
        x0 = grng.uniform(0, S)
        y0 = grng.uniform(0, S)
        ang = grng.uniform(0, math.tau)
        length = grng.uniform(10, 26)
        bend = grng.uniform(-4.0, 4.0)
        rgb = (grng.randint(52, 74), grng.randint(88, 118), grng.randint(30, 46))
        draw_wrapped_blade(x0, y0, ang, length, bend, rgb, grng.choice([2, 3]))

    # Pass B: rich lush mid-tone meadow blades
    for _ in range(11000):
        x0 = grng.uniform(0, S)
        y0 = grng.uniform(0, S)
        ang = grng.uniform(0, math.tau)
        length = grng.uniform(8, 22)
        bend = grng.uniform(-3.6, 3.6)
        rgb = (grng.randint(76, 114), grng.randint(120, 156), grng.randint(38, 56))
        draw_wrapped_blade(x0, y0, ang, length, bend, rgb, grng.choice([1, 2]))

    # Pass C: warm sunlit grass blade tips (no confetti dots — 3D wildflowers handle blossoms!)
    for _ in range(5500):
        x0 = grng.uniform(0, S)
        y0 = grng.uniform(0, S)
        ang = grng.uniform(0, math.tau)
        length = grng.uniform(6, 16)
        bend = grng.uniform(-2.6, 2.6)
        rgb = (grng.randint(114, 146), grng.randint(150, 178), grng.randint(50, 70))
        draw_wrapped_blade(x0, y0, ang, length, bend, rgb, 1)

    grass_arr = np.asarray(grass_img.filter(ImageFilter.GaussianBlur(radius=0.75)), dtype=np.float32)
    # Re-apply gentle large-scale meadow light variation + subtle warm soil undertones
    grass_arr = grass_arr * (0.90 + 0.20 * macro[..., None])
    save_rgb(grass_arr, os.path.join(TERRAIN_DIR, "terrain_grass.png"))

    # 2. FOREST — Deep pine needle floor, moss patches, fallen leaves & loam (isotropic, no plaid!)
    macro = periodic_fbm(S, [4, 8, 16], [0.45, 0.35, 0.20], 201)
    loam = periodic_fbm(S, [32, 64, 128], [0.45, 0.35, 0.20], 211)
    moss = np.clip((periodic_fbm(S, [10, 22, 44], [0.5, 0.3, 0.2], 233) - 0.52) * 3.0, 0.0, 1.0)
    twigs = np.clip((periodic_noise(S, 140, 241) - 0.86) * 7.0, 0.0, 1.0)
    col = mix_rgb([58, 48, 32], [90, 72, 46], macro * 0.6 + loam * 0.4)
    col = mix_rgb(col, [48, 84, 36], moss * 0.68)
    col = mix_rgb(col, [126, 98, 60], twigs * 0.40)
    save_rgb(col, os.path.join(TERRAIN_DIR, "terrain_forest.png"))

    # 3. MOUNTAIN — Finely stratified granite/slate rock, scree & lichen
    strata = periodic_anisotropic(S, 12, 56, 307)
    fine = periodic_fbm(S, [16, 32, 64, 128], [0.35, 0.3, 0.2, 0.15], 313)
    cracks = np.clip((0.26 - np.abs(fine - 0.5)) * 4.5, 0.0, 1.0)
    lichen = np.clip((periodic_fbm(S, [10, 22], [0.6, 0.4], 331) - 0.65) * 3.2, 0.0, 1.0)
    col = mix_rgb([86, 84, 80], [148, 144, 136], strata * 0.55 + fine * 0.45)
    col = mix_rgb(col, [52, 50, 48], cracks * 0.48)
    col = mix_rgb(col, [118, 128, 92], lichen * 0.28)
    save_rgb(col, os.path.join(TERRAIN_DIR, "terrain_mountain.png"))

    # 4. DESERT — Fine wind-rippled golden sand + subtle desert pebbles
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    warp = periodic_fbm(S, [4, 8, 16], [0.55, 0.3, 0.15], 401)
    ripples = 0.5 + 0.5 * np.sin((yy * 18.0 + xx * 4.0 + warp * 2.2) * 2.0 * math.pi)
    grain = periodic_fbm(S, [48, 96, 192], [0.45, 0.35, 0.20], 419)
    peb = np.clip((periodic_noise(S, 140, 431) - 0.88) * 8.0, 0.0, 1.0)
    col = mix_rgb([184, 152, 98], [224, 196, 136], ripples * 0.45 + warp * 0.35 + grain * 0.20)
    col = mix_rgb(col, [152, 126, 84], peb * 0.42)
    save_rgb(col, os.path.join(TERRAIN_DIR, "terrain_desert.png"))

    # 5. SNOW — Crisp sunlit snowdrifts with soft blue-grey micro-shadows
    drift = periodic_anisotropic(S, 8, 22, 503)
    sparkle = periodic_fbm(S, [32, 64, 128], [0.45, 0.35, 0.20], 521)
    col = mix_rgb([188, 204, 222], [244, 248, 254], drift * 0.55 + sparkle * 0.45)
    save_rgb(col, os.path.join(TERRAIN_DIR, "terrain_snow.png"))

    # 6. SWAMP — Rich dark peat mud, wet mossy tussocks, damp sheen
    macro = periodic_fbm(S, [4, 8, 16, 32], [0.4, 0.3, 0.2, 0.1], 601)
    moss = np.clip((periodic_fbm(S, [14, 28, 56], [0.5, 0.3, 0.2], 617) - 0.52) * 3.0, 0.0, 1.0)
    fine = periodic_fbm(S, [48, 96], [0.6, 0.4], 631)
    col = mix_rgb([46, 52, 36], [78, 86, 54], macro * 0.6 + fine * 0.4)
    col = mix_rgb(col, [62, 98, 48], moss * 0.55)
    save_rgb(col, os.path.join(TERRAIN_DIR, "terrain_swamp.png"))

    # 7. WATER (riverbed/seabed) — Fine submerged sand & smooth river pebbles
    bed = periodic_fbm(S, [6, 14, 32, 64], [0.35, 0.3, 0.2, 0.15], 701)
    pebbles = periodic_noise(S, 96, 719)
    col = mix_rgb([48, 76, 86], [116, 134, 118], bed * 0.65 + pebbles * 0.35)
    save_rgb(col, os.path.join(TERRAIN_DIR, "terrain_water.png"))

    # 8. SHARED TERRAIN MICRO-NORMAL MAP (512x512 seamless)
    NS = 512
    relief = (
        periodic_fbm(NS, [12, 24, 48, 96], [0.35, 0.30, 0.20, 0.15], 809) * 0.7
        + periodic_noise(NS, 160, 821) * 0.3
    )
    nrm = height_to_normal(relief, strength=3.4)
    save_rgb(nrm, os.path.join(TERRAIN_DIR, "terrain_detail_normal.png"))
    print("  ✓ Terrain suite generated (7 biomes + terrain_detail_normal.png)")


# ── Phase 5: Anno 1800-Style Furrowed Bark & RGBA Leaf/Needle Cards ──

def generate_bark_textures():
    S = 512
    print("Generating furrowed tree bark albedo + normal...")
    furrows = periodic_anisotropic(S, 36, 6, 907)
    fine = periodic_anisotropic(S, 96, 18, 919)
    ridges = np.power(np.clip(furrows * 0.72 + fine * 0.28, 0.0, 1.0), 1.3)
    moss = np.clip((periodic_fbm(S, [8, 16], [0.6, 0.4], 937) - 0.68) * 3.5, 0.0, 1.0)
    col = mix_rgb([44, 30, 20], [108, 82, 58], ridges)
    col = mix_rgb(col, [62, 86, 42], moss * 0.35)
    save_rgb(col, os.path.join(NATURE_TEX_DIR, "bark_oak.jpg"), quality=86)
    save_rgb(height_to_normal(ridges, strength=4.2), os.path.join(NATURE_TEX_DIR, "bark_oak_normal.jpg"), quality=86)


def draw_oak_leaf(draw: ImageDraw.ImageDraw, cx: float, cy: float, angle: float, length: float, width: float, col: tuple[int, int, int], vein_col: tuple[int, int, int]):
    """Draw a lobed, serrated oak-style leaf polygon with central vein."""
    ca, sa = math.cos(angle), math.sin(angle)
    # Parametric lobed oak leaf silhouette
    pts_l, pts_r = [], []
    steps = 12
    for i in range(steps + 1):
        t = i / steps
        # Lobed wave along leaf margin
        lobe = 1.0 + 0.26 * math.sin(t * math.pi * 5.0)
        half_w = width * 0.5 * math.sin(t * math.pi) ** 0.75 * lobe
        lx = t * length
        pts_l.append((cx + lx * ca - half_w * sa, cy + lx * sa + half_w * ca))
        pts_r.append((cx + lx * ca + half_w * sa, cy + lx * sa - half_w * ca))
    poly = pts_l + list(reversed(pts_r))
    draw.polygon(poly, fill=(col[0], col[1], col[2], 255))
    # Central midrib vein
    tip_x = cx + length * 0.86 * ca
    tip_y = cy + length * 0.86 * sa
    draw.line([(cx, cy), (tip_x, tip_y)], fill=(vein_col[0], vein_col[1], vein_col[2], 255), width=2)


def generate_oak_leaf_card():
    """512x512 (2x supersampled from 1024) RGBA Anno-1800 oak branch + leaf cluster."""
    W = 1024
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = random.Random(42)

    # Branching woody twigs from bottom-center outward
    twigs = [
        ((W * 0.50, W * 0.96), (W * 0.49, W * 0.46), 14),
        ((W * 0.49, W * 0.76), (W * 0.22, W * 0.50), 9),
        ((W * 0.50, W * 0.70), (W * 0.80, W * 0.44), 9),
        ((W * 0.49, W * 0.54), (W * 0.26, W * 0.24), 7),
        ((W * 0.49, W * 0.50), (W * 0.74, W * 0.22), 7),
        ((W * 0.49, W * 0.46), (W * 0.50, W * 0.14), 6),
    ]
    for p0, p1, w in twigs:
        draw.line([p0, p1], fill=(78, 54, 34, 255), width=w)

    # Layer 1: Deeper shadowed interior leaves
    for p0, p1, _ in twigs:
        for i in range(18):
            t = 0.18 + 0.82 * (i / 17.0)
            bx = p0[0] + (p1[0] - p0[0]) * t + rng.uniform(-55, 55)
            by = p0[1] + (p1[1] - p0[1]) * t + rng.uniform(-55, 55)
            ang = math.atan2(p1[1] - p0[1], p1[0] - p0[0]) + rng.uniform(-1.35, 1.35)
            length = rng.uniform(72, 118)
            width = length * rng.uniform(0.46, 0.60)
            c = (rng.randint(36, 62), rng.randint(82, 118), rng.randint(24, 42))
            v = (c[0] + 18, c[1] + 24, c[2] + 10)
            draw_oak_leaf(draw, bx, by, ang, length, width, c, v)

    # Layer 2: Sunlit upper/outer oak leaves with warm sunlit highlights
    for p0, p1, _ in twigs:
        for i in range(14):
            t = 0.28 + 0.72 * (i / 13.0)
            bx = p0[0] + (p1[0] - p0[0]) * t + rng.uniform(-68, 68)
            by = p0[1] + (p1[1] - p0[1]) * t + rng.uniform(-68, 68)
            ang = math.atan2(p1[1] - p0[1], p1[0] - p0[0]) + rng.uniform(-1.5, 1.5)
            length = rng.uniform(62, 102)
            width = length * rng.uniform(0.44, 0.58)
            sun = max(0.0, 1.0 - by / W)
            r = int(58 + sun * 52 + rng.randint(-10, 12))
            g = int(118 + sun * 58 + rng.randint(-12, 14))
            b = int(34 + sun * 22 + rng.randint(-6, 8))
            c = (max(0, min(255, r)), max(0, min(255, g)), max(0, min(255, b)))
            v = (min(255, c[0] + 26), min(255, c[1] + 28), min(255, c[2] + 14))
            draw_oak_leaf(draw, bx, by, ang, length, width, c, v)

    out = img.resize((512, 512), Image.Resampling.LANCZOS)
    out.save(os.path.join(NATURE_TEX_DIR, "leaf_oak_cluster.png"), "PNG", optimize=True)


def generate_pine_bough_card():
    """512x512 RGBA Anno-1800 radiating pine conifer bough with crisp needle sprays."""
    W = 1024
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = random.Random(77)

    # Central woody branch + 6 lateral shoots
    shoots = [
        ((W * 0.50, W * 0.94), (W * 0.50, W * 0.10), 14),
        ((W * 0.50, W * 0.80), (W * 0.16, W * 0.52), 9),
        ((W * 0.50, W * 0.78), (W * 0.84, W * 0.50), 9),
        ((W * 0.50, W * 0.58), (W * 0.18, W * 0.30), 8),
        ((W * 0.50, W * 0.56), (W * 0.82, W * 0.28), 8),
        ((W * 0.50, W * 0.36), (W * 0.28, W * 0.14), 6),
        ((W * 0.50, W * 0.34), (W * 0.72, W * 0.14), 6),
    ]
    for p0, p1, w in shoots:
        draw.line([p0, p1], fill=(82, 56, 36, 255), width=w)

    # Hundreds of individual radiating pine needles along each shoot
    for p0, p1, _ in shoots:
        base_ang = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
        for i in range(42):
            t = 0.08 + 0.92 * (i / 41.0)
            bx = p0[0] + (p1[0] - p0[0]) * t
            by = p0[1] + (p1[1] - p0[1]) * t
            for side in (-1, 1):
                for _ in range(2):
                    ang = base_ang + side * rng.uniform(0.32, 1.05) + rng.uniform(-0.12, 0.12)
                    nlen = rng.uniform(52, 98) * (1.0 - 0.32 * t)
                    tx = bx + math.cos(ang) * nlen
                    ty = by + math.sin(ang) * nlen
                    sun = max(0.0, 1.0 - ty / W)
                    r = int(24 + sun * 34 + rng.randint(-6, 8))
                    g = int(74 + sun * 58 + rng.randint(-10, 12))
                    b = int(32 + sun * 22 + rng.randint(-6, 6))
                    draw.line(
                        [(bx, by), (tx, ty)],
                        fill=(max(0, min(255, r)), max(0, min(255, g)), max(0, min(255, b)), 255),
                        width=rng.randint(5, 8),
                    )

    out = img.resize((512, 512), Image.Resampling.LANCZOS)
    out.save(os.path.join(NATURE_TEX_DIR, "leaf_pine_bough.png"), "PNG", optimize=True)


def generate_bush_spray_card():
    """512x512 RGBA Anno-1800 hedgerow bush twigs, fine leaves & wild berries."""
    W = 1024
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = random.Random(109)

    stems = [
        ((W * 0.50, W * 0.96), (W * 0.24, W * 0.30), 10),
        ((W * 0.50, W * 0.96), (W * 0.50, W * 0.18), 11),
        ((W * 0.50, W * 0.96), (W * 0.76, W * 0.30), 10),
        ((W * 0.38, W * 0.66), (W * 0.14, W * 0.52), 7),
        ((W * 0.62, W * 0.66), (W * 0.86, W * 0.50), 7),
    ]
    for p0, p1, w in stems:
        draw.line([p0, p1], fill=(74, 52, 32, 255), width=w)

    for p0, p1, _ in stems:
        for i in range(28):
            t = 0.18 + 0.82 * (i / 27.0)
            bx = p0[0] + (p1[0] - p0[0]) * t + rng.uniform(-44, 44)
            by = p0[1] + (p1[1] - p0[1]) * t + rng.uniform(-44, 44)
            ang = math.atan2(p1[1] - p0[1], p1[0] - p0[0]) + rng.uniform(-1.4, 1.4)
            length = rng.uniform(52, 86)
            width = length * 0.52
            sun = max(0.0, 1.0 - by / W)
            c = (
                int(44 + sun * 46 + rng.randint(-8, 10)),
                int(98 + sun * 56 + rng.randint(-10, 12)),
                int(28 + sun * 20 + rng.randint(-6, 8)),
            )
            v = (min(255, c[0] + 22), min(255, c[1] + 24), min(255, c[2] + 12))
            draw_oak_leaf(draw, bx, by, ang, length, width, c, v)

    # Subtle wild crimson/golden berries
    for _ in range(18):
        bx = rng.uniform(W * 0.22, W * 0.78)
        by = rng.uniform(W * 0.24, W * 0.74)
        br = rng.uniform(7, 11)
        bcol = (210, 48, 42, 255) if rng.random() < 0.7 else (238, 198, 62, 255)
        draw.ellipse([bx - br, by - br, bx + br, by + br], fill=bcol)

    out = img.resize((512, 512), Image.Resampling.LANCZOS)
    out.save(os.path.join(NATURE_TEX_DIR, "leaf_bush_spray.png"), "PNG", optimize=True)


def generate_nature_prop_textures():
    """Generate painterly albedo/normal textures + RGBA cards for sculpted nature props."""
    S = 512
    print("Generating painterly alpine granite, cactus, marble, reed & wheat textures...")

    # 1. Cool Alpine Granite / Slate Rock (replaces brownish masonry on mountain boulders!)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    macro = periodic_fbm(S, [4, 8, 16], [0.50, 0.30, 0.20], 1103)
    fine = periodic_fbm(S, [24, 48, 96], [0.40, 0.35, 0.25], 1117)
    strata = 0.5 + 0.5 * np.sin((yy * 9.0 + macro * 1.4) * math.tau)
    quartz = np.clip((periodic_noise(S, 160, 1129) - 0.72) * 3.5, 0.0, 1.0)
    lichen = np.clip((periodic_fbm(S, [6, 14], [0.6, 0.4], 1151) - 0.68) * 3.2, 0.0, 1.0)
    rock_h = macro * 0.45 + strata * 0.25 + fine * 0.30
    rock = mix_rgb([76, 82, 90], [154, 160, 168], rock_h)
    rock = mix_rgb(rock, [196, 200, 206], quartz * 0.32)
    rock = mix_rgb(rock, [106, 122, 94], lichen * 0.22)
    save_rgb(rock, os.path.join(NATURE_TEX_DIR, "alpine_granite.jpg"), quality=86)
    save_rgb(height_to_normal(rock_h + quartz * 0.15, strength=3.6), os.path.join(NATURE_TEX_DIR, "alpine_granite_normal.jpg"), quality=86)

    # 2. Ribbed Desert Saguaro Cactus Skin
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    ribs = 0.5 + 0.5 * np.cos(xx * 14.0 * math.tau)
    mottle = periodic_fbm(S, [8, 16, 32], [0.5, 0.3, 0.2], 1201)
    cactus = mix_rgb([46, 98, 48], [94, 152, 74], ribs * 0.65 + mottle * 0.35)
    # Pale spine ridges along rib crests
    crest = np.clip((ribs - 0.88) * 8.0, 0.0, 1.0) * (0.5 + 0.5 * np.sin(yy * 28.0 * math.tau))
    cactus = mix_rgb(cactus, [208, 204, 168], crest * 0.55)
    save_rgb(cactus, os.path.join(NATURE_TEX_DIR, "cactus_ribbed.jpg"), quality=86)
    save_rgb(height_to_normal(ribs * 0.8 + mottle * 0.2, strength=4.0), os.path.join(NATURE_TEX_DIR, "cactus_ribbed_normal.jpg"), quality=86)

    # 3. Weathered Ancient Roman Travertine / Marble
    vein = periodic_fbm(S, [6, 14, 32, 64], [0.4, 0.3, 0.2, 0.1], 1301)
    moss = np.clip((periodic_fbm(S, [6, 12], [0.6, 0.4], 1319) - 0.62) * 3.0, 0.0, 1.0)
    marble = mix_rgb([162, 154, 138], [226, 218, 200], vein)
    marble = mix_rgb(marble, [92, 112, 68], moss * 0.36)
    save_rgb(marble, os.path.join(NATURE_TEX_DIR, "weathered_marble.jpg"), quality=86)
    save_rgb(height_to_normal(vein, strength=3.0), os.path.join(NATURE_TEX_DIR, "weathered_marble_normal.jpg"), quality=86)

    # 4. Shoreline Cattail Reed Spray (512x512 RGBA alpha-cutout)
    W = 1024
    rimg = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    rdraw = ImageDraw.Draw(rimg)
    rrng = random.Random(1409)
    # Arching reed grass blades
    for i in range(28):
        bx = W * (0.20 + 0.60 * (i / 27.0)) + rrng.uniform(-24, 24)
        lean = rrng.uniform(-210, 210)
        top_y = rrng.uniform(W * 0.08, W * 0.38)
        mid_x = bx + lean * 0.42
        mid_y = (W * 0.96 + top_y) * 0.52
        top_x = bx + lean
        rgb = (rrng.randint(76, 118), rrng.randint(118, 162), rrng.randint(44, 72), 255)
        w = rrng.randint(12, 20)
        rdraw.line([(bx, W * 0.97), (mid_x, mid_y), (top_x, top_y)], fill=rgb, width=w)
    # 5 velvety brown cattail seed heads on straight stalks
    for sx_frac in (0.30, 0.42, 0.52, 0.63, 0.72):
        bx = W * sx_frac
        lean = rrng.uniform(-65, 65)
        top_y = rrng.uniform(W * 0.14, W * 0.28)
        top_x = bx + lean
        rdraw.line([(bx, W * 0.97), (top_x, top_y - 45)], fill=(96, 134, 52, 255), width=12)
        cx = bx + lean * 0.85
        cy = top_y + 52
        rdraw.rounded_rectangle([cx - 20, cy - 68, cx + 20, cy + 68], radius=18, fill=(92, 54, 30, 255))
        rdraw.rounded_rectangle([cx - 10, cy - 58, cx + 4, cy + 58], radius=8, fill=(122, 74, 42, 255))
    rimg.resize((512, 512), Image.Resampling.LANCZOS).save(os.path.join(NATURE_TEX_DIR, "reed_stalks.png"), "PNG", optimize=True)

    # 5. Golden Mediterranean Wheat Sheaf Card (512x512 RGBA alpha-cutout)
    wimg = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    wdraw = ImageDraw.Draw(wimg)
    wrng = random.Random(1511)
    for i in range(34):
        bx = W * (0.14 + 0.72 * (i / 33.0)) + wrng.uniform(-18, 18)
        lean = wrng.uniform(-140, 140)
        top_y = wrng.uniform(W * 0.12, W * 0.34)
        mid_x = bx + lean * 0.45
        mid_y = (W * 0.96 + top_y) * 0.55
        top_x = bx + lean
        stalk_col = (wrng.randint(174, 212), wrng.randint(146, 184), wrng.randint(54, 82), 255)
        wdraw.line([(bx, W * 0.97), (mid_x, mid_y), (top_x, top_y)], fill=stalk_col, width=wrng.randint(9, 14))
        # Plump golden grain head made of overlapping oval kernels
        ang = math.atan2(top_y - mid_y, top_x - mid_x)
        ca, sa = math.cos(ang), math.sin(ang)
        for k in range(7):
            hx = top_x - ca * (k * 16)
            hy = top_y - sa * (k * 16)
            for side in (-1, 1):
                kx = hx - sa * side * 12
                ky = hy + ca * side * 12
                gcol = (wrng.randint(218, 248), wrng.randint(176, 212), wrng.randint(60, 92), 255)
                wdraw.ellipse([kx - 13, ky - 11, kx + 13, ky + 11], fill=gcol)
            # Fine golden awn whisker
            wdraw.line([(hx, hy), (hx + ca * 42 + wrng.uniform(-14, 14), hy + sa * 42 + wrng.uniform(-14, 14))], fill=(242, 212, 118, 230), width=3)
    wimg.resize((512, 512), Image.Resampling.LANCZOS).save(os.path.join(NATURE_TEX_DIR, "wheat_sheaf.png"), "PNG", optimize=True)


if __name__ == "__main__":
    generate_all_terrains()
    generate_bark_textures()
    generate_oak_leaf_card()
    generate_pine_bough_card()
    generate_bush_spray_card()
    generate_nature_prop_textures()
    print("✓ All terrain & Anno-1800 foliage/nature textures generated.")
