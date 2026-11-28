#!/usr/bin/env python3
"""
S4WN AAA Phase B — Procedural Painterly RGBA Foliage Card Generator

Generates 3 crisp 512x512 supersampled RGBA alpha-cutout textures under
assets/textures/foliage/ for GPU wind-swaying ThinInstance nature cards:
  - grass_tuft.png       : 13 arching tapered meadow grass blades with root-to-tip gradient
  - wildflower_clump.png : delicate green stems + multi-petal white blossoms (tinted in shader)
  - fern_frond.png       : lush feathered woodland fern fronds for forest floors

100% original procedural art — zero original S4 assets.
"""

import math
import os
from PIL import Image, ImageDraw

OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "assets", "textures", "foliage")
SIZE = 512
SS = 2  # 2x supersampling (1024 -> 512 LANCZOS)
W = SIZE * SS
H = SIZE * SS


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def lerp_rgb(c1: tuple[int, int, int], c2: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return (
        int(lerp(c1[0], c2[0], t)),
        int(lerp(c1[1], c2[1], t)),
        int(lerp(c1[2], c2[2], t)),
    )


def draw_curved_blade(
    draw: ImageDraw.ImageDraw,
    base_x: float,
    height: float,
    lean: float,
    base_width: float,
    root_col: tuple[int, int, int],
    tip_col: tuple[int, int, int],
    segments: int = 18,
) -> None:
    """Draw a smooth, arching, tapered grass blade from bottom (H) upward."""
    pts_left = []
    pts_right = []
    centers = []
    for i in range(segments + 1):
        t = i / segments
        cx = base_x + lean * (t * t)
        cy = H - 8 - height * t
        half_w = base_width * 0.5 * ((1.0 - t) ** 0.85)
        # Normal roughly perpendicular to tangent
        dx = 2 * lean * t
        dy = -height
        length = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / length, dx / length
        pts_left.append((cx + nx * half_w, cy + ny * half_w))
        pts_right.append((cx - nx * half_w, cy - ny * half_w))
        centers.append((cx, cy))

    for i in range(segments):
        t = (i + 0.5) / segments
        col = lerp_rgb(root_col, tip_col, t)
        quad = [pts_left[i], pts_left[i + 1], pts_right[i + 1], pts_right[i]]
        draw.polygon(quad, fill=(*col, 255))

    # Subtle sunlit midrib highlight along upper half
    for i in range(segments // 3, segments - 1):
        t = i / segments
        hi = lerp_rgb(tip_col, (250, 255, 225), 0.35 * t)
        draw.line([centers[i], centers[i + 1]], fill=(*hi, 210), width=max(1, int(3 * (1 - t))))


def generate_grass_tuft() -> Image.Image:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Neutral bright-green luminance so WindMaterial uBaseColor tints cleanly per season
    blades = [
        # (base_x_frac, height_frac, lean_px, width_px, shade)
        (0.16, 0.58, -120, 44, 0.78),
        (0.24, 0.72, -95, 48, 0.86),
        (0.30, 0.84, -65, 52, 0.94),
        (0.38, 0.90, -35, 54, 1.00),
        (0.45, 0.78, -15, 48, 0.92),
        (0.50, 0.93, 12, 56, 1.00),
        (0.56, 0.86, 38, 52, 0.96),
        (0.63, 0.76, 68, 48, 0.88),
        (0.70, 0.88, 92, 50, 0.95),
        (0.77, 0.68, 118, 46, 0.84),
        (0.84, 0.54, 138, 42, 0.76),
        # Foreground shorter shoots for lush base volume
        (0.35, 0.52, -45, 46, 0.88),
        (0.60, 0.56, 52, 46, 0.90),
    ]

    for bx, hf, lean, bw, shade in blades:
        r_col = (int(120 * shade), int(150 * shade), int(112 * shade))
        t_col = (int(228 * shade), int(252 * shade), int(208 * shade))
        draw_curved_blade(draw, bx * W, hf * H, lean, bw, r_col, t_col)

    return img.resize((SIZE, SIZE), Image.Resampling.LANCZOS)


def generate_wildflower_clump() -> Image.Image:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Stems & small base leaves (subtle green-gray so petal tint stays vivid)
    stems = [
        (0.28, 0.66, -110),
        (0.42, 0.82, -45),
        (0.52, 0.88, 22),
        (0.64, 0.78, 72),
        (0.74, 0.62, 115),
    ]
    for bx, hf, lean in stems:
        draw_curved_blade(draw, bx * W, hf * H, lean, 22, (115, 145, 110), (165, 200, 150), segments=14)

    # Base leaf shoots
    draw_curved_blade(draw, 0.36 * W, 0.36 * H, -80, 38, (110, 140, 105), (170, 205, 155), segments=10)
    draw_curved_blade(draw, 0.62 * W, 0.38 * H, 85, 38, (110, 140, 105), (170, 205, 155), segments=10)

    # Multi-petal white blossoms at stem tips (shader multiplies by yellow/white/crimson uBaseColor!)
    for bx, hf, lean in stems:
        tx = bx * W + lean
        ty = H - 8 - hf * H
        petal_r = 46
        for p in range(6):
            ang = (p / 6.0) * math.pi * 2.0
            px = tx + math.cos(ang) * 44
            py = ty + math.sin(ang) * 40
            draw.ellipse(
                [px - petal_r, py - petal_r * 0.82, px + petal_r, py + petal_r * 0.82],
                fill=(252, 250, 246, 255),
            )
        # Warm blossom center
        draw.ellipse([tx - 28, ty - 28, tx + 28, ty + 28], fill=(235, 215, 140, 255))

    return img.resize((SIZE, SIZE), Image.Resampling.LANCZOS)


def generate_fern_frond() -> Image.Image:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # 3 arching feathered fern fronds radiating from the base
    fronds = [
        (0.46, 0.78, -210, 0.88),
        (0.50, 0.90, 18, 1.00),
        (0.54, 0.76, 220, 0.90),
    ]

    for bx, hf, lean, shade in fronds:
        root_col = (int(105 * shade), int(142 * shade), int(98 * shade))
        tip_col = (int(215 * shade), int(248 * shade), int(185 * shade))
        # Central rachis stem
        draw_curved_blade(draw, bx * W, hf * H, lean, 24, root_col, tip_col, segments=16)

        # Paired leaflets (pinnae) along the arching frond
        for i in range(2, 15):
            t = i / 15.0
            cx = bx * W + lean * (t * t)
            cy = H - 8 - hf * H * t
            leaflet_len = 135 * math.sin(t * math.pi) * (1.0 - 0.15 * t)
            leaflet_w = 24 * (1.0 - 0.35 * t)
            col = lerp_rgb(root_col, tip_col, t)
            for side in (-1, 1):
                ang = side * (1.15 - 0.35 * t) + (lean / 450.0) * t
                ex = cx + math.sin(ang) * leaflet_len
                ey = cy - math.cos(ang) * leaflet_len * 0.55
                mx = (cx + ex) * 0.5
                my = (cy + ey) * 0.5
                nx = -(ey - cy)
                ny = ex - cx
                nl = math.hypot(nx, ny) or 1.0
                nx, ny = nx / nl * leaflet_w, ny / nl * leaflet_w
                poly = [
                    (cx, cy),
                    (mx + nx, my + ny),
                    (ex, ey),
                    (mx - nx, my - ny),
                ]
                draw.polygon(poly, fill=(*col, 255))

    return img.resize((SIZE, SIZE), Image.Resampling.LANCZOS)


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    outputs = {
        "grass_tuft.png": generate_grass_tuft(),
        "wildflower_clump.png": generate_wildflower_clump(),
        "fern_frond.png": generate_fern_frond(),
    }
    for name, img in outputs.items():
        path = os.path.join(OUT_DIR, name)
        img.save(path, format="PNG", optimize=True)
        print(f"Generated {path} ({os.path.getsize(path) // 1024} KB)")


if __name__ == "__main__":
    main()
