#!/usr/bin/env python3
"""
S4WN v2 — Seamless Painterly Cobblestone & Worn-Dirt Road Textures (512x512)

Generates:
  - assets/textures/road_cobble.png  — Sunlit medieval European stone cobbles with warm mortar & moss hints
  - assets/textures/road_dirt.png    — Worn sandy-earth footpath with subtle pebbles & organic ruts
"""

import math
import os
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TEX_DIR = os.path.join(ROOT, "assets", "textures")
os.makedirs(TEX_DIR, exist_ok=True)


def generate_cobble(size=512):
    """Seamless medieval stone cobblestone pavement with staggered curved rows & warm mortar."""
    # Warm earthy mortar base
    img = Image.new("RGB", (size, size), (82, 74, 62))
    draw = ImageDraw.Draw(img)
    rng = random.Random(3101)

    rows = 16
    cols = 12
    row_h = size / rows
    col_w = size / cols

    for r in range(rows):
        offset_x = (col_w * 0.5) if (r % 2 == 1) else 0.0
        for c in range(cols):
            cx = (c * col_w + offset_x + rng.uniform(-3.0, 3.0)) % size
            cy = (r * row_h + rng.uniform(-2.0, 2.0)) % size
            w = col_w * rng.uniform(0.76, 0.88)
            h = row_h * rng.uniform(0.74, 0.86)

            # Natural warm limestone / granite stone hue variation (Anno 1800 Mediterranean cobbles)
            base = rng.randint(128, 174)
            warm = rng.randint(-6, 12)
            cool = rng.randint(-12, 4)
            col = (
                max(0, min(255, base + warm)),
                max(0, min(255, base + warm // 2 - 2)),
                max(0, min(255, base + cool - 8)),
            )
            hi = (min(255, col[0] + 18), min(255, col[1] + 16), min(255, col[2] + 14))
            sh = (max(0, col[0] - 24), max(0, col[1] - 24), max(0, col[2] - 22))

            # Wrap across all 9 toroidal copies for 100% seamless tiling
            for ox in (-size, 0, size):
                if cx + ox + w * 0.6 < 0 or cx + ox - w * 0.6 > size:
                    continue
                for oy in (-size, 0, size):
                    if cy + oy + h * 0.6 < 0 or cy + oy - h * 0.6 > size:
                        continue
                    x0, y0 = cx + ox - w * 0.5, cy + oy - h * 0.5
                    x1, y1 = cx + ox + w * 0.5, cy + oy + h * 0.5
                    # Outer shadow bevel
                    draw.rounded_rectangle([x0, y0, x1, y1], radius=6, fill=sh)
                    # Sunlit stone top
                    draw.rounded_rectangle([x0 + 1.5, y0 + 1.5, x1 - 2.0, y1 - 2.0], radius=5, fill=col)
                    # Upper-left highlight edge
                    draw.rounded_rectangle([x0 + 3.0, y0 + 2.5, x1 - 5.0, y0 + h * 0.45], radius=3, fill=hi)

    # Subtle weathering grain & mossy mortar specks
    arr = np.asarray(img.filter(ImageFilter.GaussianBlur(radius=0.55)), dtype=np.float32)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    grain = (
        np.sin(xx * 24 * math.tau) * np.cos(yy * 24 * math.tau) * 3.5
        + np.random.default_rng(77).normal(0, 4.5, (size, size))
    )
    arr = np.clip(arr + grain[..., None], 0, 255).astype(np.uint8)
    Image.fromarray(arr, mode="RGB").save(os.path.join(TEX_DIR, "road_cobble.png"), "PNG", optimize=True)
    print("  ✓ road_cobble.png generated")


def generate_dirt(size=512):
    """Seamless warm worn-earth medieval footpath with scattered pebbles & sandy loam."""
    rng_np = np.random.default_rng(4207)

    def periodic(freq):
        grid = rng_np.random((freq, freq), dtype=np.float32)
        ys = (np.arange(size) * freq / size)
        xs = (np.arange(size) * freq / size)
        y0 = np.floor(ys).astype(int) % freq
        x0 = np.floor(xs).astype(int) % freq
        y1 = (y0 + 1) % freq
        x1 = (x0 + 1) % freq
        fy = ys - np.floor(ys)
        fx = xs - np.floor(xs)
        fy = fy * fy * (3 - 2 * fy)
        fx = fx * fx * (3 - 2 * fx)
        top = grid[y0[:, None], x0[None, :]] * (1 - fx[None, :]) + grid[y0[:, None], x1[None, :]] * fx[None, :]
        bot = grid[y1[:, None], x0[None, :]] * (1 - fx[None, :]) + grid[y1[:, None], x1[None, :]] * fx[None, :]
        return top * (1 - fy[:, None]) + bot * fy[:, None]

    n = periodic(6) * 0.42 + periodic(16) * 0.30 + periodic(40) * 0.18 + periodic(96) * 0.10
    loam = np.array([124, 96, 62], dtype=np.float32) * (1 - n[..., None]) + np.array([182, 152, 108], dtype=np.float32) * n[..., None]

    img = Image.fromarray(np.clip(loam, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(img)
    rng = random.Random(4209)
    # Scattered small worn road pebbles wrapped seamlessly
    for _ in range(950):
        px = rng.uniform(0, size)
        py = rng.uniform(0, size)
        rx = rng.uniform(1.5, 4.2)
        ry = rng.uniform(1.2, 3.2)
        v = rng.randint(115, 185)
        pcol = (v, int(v * 0.92), int(v * 0.80))
        for ox in (-size, 0, size):
            if px + ox < -6 or px + ox > size + 6:
                continue
            for oy in (-size, 0, size):
                if py + oy < -6 or py + oy > size + 6:
                    continue
                draw.ellipse([px + ox - rx, py + oy - ry, px + ox + rx, py + oy + ry], fill=pcol)

    out = img.filter(ImageFilter.GaussianBlur(radius=0.45))
    out.save(os.path.join(TEX_DIR, "road_dirt.png"), "PNG", optimize=True)
    print("  ✓ road_dirt.png generated")


if __name__ == "__main__":
    print("Generating Anno 1800 road textures...")
    generate_cobble()
    generate_dirt()
    print("✅ Road textures ready.")
