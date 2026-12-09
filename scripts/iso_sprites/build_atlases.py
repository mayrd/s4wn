#!/usr/bin/env python3
"""
S4WN v3 — Painterly 2D Isometric Sprite Atlas Generator

Generates 100% original, Settlers IV-inspired 2:1 isometric sprite sheets (.webp)
and PixiJS v8 compatible JSON atlas manifests under assets/sprites/.

All sprites are drawn at @2x retina resolution (128x64 px per logical 64x32 tile)
with consistent top-left warm sunlight, soft contact shadows, crisp outlines,
organic surface detail, and multi-frame animations for buildings, decorations,
nature, wildlife, water, and settlers.
"""

from __future__ import annotations

import json
import math
import os
import random
from pathlib import Path
from typing import Dict, List, Tuple

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "assets" / "sprites"

# Crisp @2x isometric tile dimensions (logical 64x32, retina 128x64)
TW = 128
TH = 64
HALF_W = TW // 2
HALF_H = TH // 2
OUTLINE = (42, 30, 22, 235)
SHADOW = (20, 30, 18, 90)


def clamp(v: float, lo: int = 0, hi: int = 255) -> int:
    return max(lo, min(hi, int(round(v))))


def shade(rgb: Tuple[int, int, int], factor: float, alpha: int = 255) -> Tuple[int, int, int, int]:
    return (
        clamp(rgb[0] * factor),
        clamp(rgb[1] * factor),
        clamp(rgb[2] * factor),
        alpha,
    )


def mix(a: Tuple[int, int, int], b: Tuple[int, int, int], t: float, alpha: int = 255) -> Tuple[int, int, int, int]:
    return (
        clamp(a[0] + (b[0] - a[0]) * t),
        clamp(a[1] + (b[1] - a[1]) * t),
        clamp(a[2] + (b[2] - a[2]) * t),
        alpha,
    )


def diamond_pts(cx: int, cy: int, hw: int = HALF_W, hh: int = HALF_H) -> List[Tuple[int, int]]:
    return [(cx, cy - hh), (cx + hw, cy), (cx, cy + hh), (cx - hw, cy)]


def draw_iso_box(
    draw: ImageDraw.ImageDraw,
    cx: int,
    base_y: int,
    rx: int,
    ry: int,
    h: int,
    top_rgb: Tuple[int, int, int],
    left_rgb: Tuple[int, int, int],
    right_rgb: Tuple[int, int, int],
    outline: Tuple[int, int, int, int] = OUTLINE,
) -> None:
    """Draw a crisp 2:1 isometric prism centered at (cx, base_y) with height h."""
    top = (cx, base_y - ry)
    right = (cx + rx, base_y)
    bot = (cx, base_y + ry)
    left = (cx - rx, base_y)

    t_top = (top[0], top[1] - h)
    t_right = (right[0], right[1] - h)
    t_bot = (bot[0], bot[1] - h)
    t_left = (left[0], left[1] - h)

    # Left face (sunlit)
    draw.polygon([t_left, t_bot, bot, left], fill=(*left_rgb, 255), outline=outline)
    # Right face (shaded)
    draw.polygon([t_bot, t_right, right, bot], fill=(*right_rgb, 255), outline=outline)
    # Top face
    draw.polygon([t_top, t_right, t_bot, t_left], fill=(*top_rgb, 255), outline=outline)


def draw_pitched_roof(
    draw: ImageDraw.ImageDraw,
    cx: int,
    wall_top_y: int,
    rx: int,
    ry: int,
    ridge_h: int,
    roof_rgb: Tuple[int, int, int],
    gable_rgb: Tuple[int, int, int],
    overhang: int = 5,
    steep_viking: bool = False,
) -> None:
    """Draw a cozy pitched isometric roof with sunlit left slope & shaded right slope."""
    ox = rx + overhang
    oy = ry + overhang // 2
    # Ridge runs NW -> SE across the diamond
    n_eave = (cx, wall_top_y - oy)
    e_eave = (cx + ox, wall_top_y)
    s_eave = (cx, wall_top_y + oy)
    w_eave = (cx - ox, wall_top_y)

    ridge_nw = (cx - ox // 2 + 2, wall_top_y - oy // 2 - ridge_h)
    ridge_se = (cx + ox // 2 - 2, wall_top_y + oy // 2 - ridge_h)

    # Back-right / NE slope
    draw.polygon([ridge_nw, n_eave, e_eave, ridge_se], fill=shade(roof_rgb, 0.78), outline=OUTLINE)
    # Front-left / SW slope (sunlit)
    draw.polygon([ridge_nw, ridge_se, s_eave, w_eave], fill=shade(roof_rgb, 1.08), outline=OUTLINE)
    # Front-SE gable triangle
    draw.polygon([ridge_se, e_eave, s_eave], fill=shade(gable_rgb, 0.84), outline=OUTLINE)

    # Roof tile / shingle striations on sunlit slope
    for k in range(1, 4):
        t = k / 4.0
        p1 = (
            int(ridge_nw[0] + (w_eave[0] - ridge_nw[0]) * t),
            int(ridge_nw[1] + (w_eave[1] - ridge_nw[1]) * t),
        )
        p2 = (
            int(ridge_se[0] + (s_eave[0] - ridge_se[0]) * t),
            int(ridge_se[1] + (s_eave[1] - ridge_se[1]) * t),
        )
        draw.line([p1, p2], fill=shade(roof_rgb, 0.72, 165), width=2)

    # Crisp ridge beam
    draw.line([ridge_nw, ridge_se], fill=shade(roof_rgb, 1.25), width=3)

    if steep_viking:
        # Carved Viking crossed dragon-head bargeboards
        draw.line([(ridge_se[0] - 4, ridge_se[1] - 9), (ridge_se[0] + 6, ridge_se[1] + 5)], fill=(115, 76, 42, 255), width=3)
        draw.line([(ridge_se[0] + 5, ridge_se[1] - 9), (ridge_se[0] - 5, ridge_se[1] + 5)], fill=(115, 76, 42, 255), width=3)


def draw_door_and_windows(
    draw: ImageDraw.ImageDraw,
    cx: int,
    base_y: int,
    rx: int,
    ry: int,
    wall_h: int,
    wood_rgb: Tuple[int, int, int] = (92, 58, 34),
    lit_window: bool = True,
) -> None:
    """Draw timber door on sunlit left face and warm glowing window on right face."""
    # Door centered on front-left wall
    dx = cx - rx // 2
    dy = base_y + ry // 2
    dw, dh = max(8, rx // 4), min(wall_h - 6, 20)
    door_pts = [
        (dx - dw // 2, dy - dw // 4),
        (dx + dw // 2, dy + dw // 4),
        (dx + dw // 2, dy + dw // 4 - dh),
        (dx - dw // 2, dy - dw // 4 - dh),
    ]
    draw.polygon(door_pts, fill=(*wood_rgb, 255), outline=OUTLINE)

    # Warm lit window on right wall
    wx = cx + rx // 2
    wy = base_y + ry // 2 - wall_h // 2
    win_fill = (255, 222, 132, 255) if lit_window else (68, 86, 104, 255)
    win_pts = [
        (wx - 6, wy + 3),
        (wx + 6, wy - 3),
        (wx + 6, wy - 13),
        (wx - 6, wy - 7),
    ]
    draw.polygon(win_pts, fill=win_fill, outline=OUTLINE)


# ───────────────────────────────────────────────────────────────────────────
# 1. TERRAIN & WATER ATLAS
# ───────────────────────────────────────────────────────────────────────────

def make_terrain_tile(
    base_rgb: Tuple[int, int, int],
    hi_rgb: Tuple[int, int, int],
    lo_rgb: Tuple[int, int, int],
    skirt_rgb: Tuple[int, int, int],
    seed: int,
    kind: str,
    anim_frame: int = 0,
) -> Image.Image:
    """Generate a single 128x92 isometric terrain diamond with cliff skirt & organic detail."""
    img = Image.new("RGBA", (TW, 92), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = random.Random(seed)
    cy = 34
    skirt_h = 22
    pts = diamond_pts(HALF_W, cy)

    # Cliff / earth skirt underneath diamond so elevated hills never show gaps
    left_skirt = [pts[3], pts[2], (pts[2][0], pts[2][1] + skirt_h), (pts[3][0], pts[3][1] + skirt_h)]
    right_skirt = [pts[2], pts[1], (pts[1][0], pts[1][1] + skirt_h), (pts[2][0], pts[2][1] + skirt_h)]
    draw.polygon(left_skirt, fill=shade(skirt_rgb, 0.92), outline=shade(skirt_rgb, 0.65, 200))
    draw.polygon(right_skirt, fill=shade(skirt_rgb, 0.70), outline=shade(skirt_rgb, 0.55, 200))

    # Base diamond
    draw.polygon(pts, fill=(*base_rgb, 255))

    # Build diamond clip mask for crisp organic painting
    mask = Image.new("L", (TW, 92), 0)
    ImageDraw.Draw(mask).polygon(pts, fill=255)

    detail = Image.new("RGBA", (TW, 92), (0, 0, 0, 0))
    dd = ImageDraw.Draw(detail)

    if kind in ("grass", "forest", "swamp"):
        # Soft sunlit & shaded meadow patches
        for _ in range(18):
            px = rng.randint(10, TW - 10)
            py = rng.randint(4, cy + HALF_H - 4)
            rx = rng.randint(5, 16)
            ry = max(3, rx // 2)
            col = hi_rgb if rng.random() > 0.45 else lo_rgb
            dd.ellipse([px - rx, py - ry, px + rx, py + ry], fill=(*col, 72))
        # Tiny grass blades / clover specks
        for _ in range(28):
            px = rng.randint(12, TW - 12)
            py = rng.randint(8, cy + HALF_H - 6)
            dd.line([(px, py), (px + rng.randint(-2, 2), py - rng.randint(3, 6))], fill=(*hi_rgb, 140), width=2)
        if kind == "grass" and seed % 3 == 1:
            # Occasional warm meadow wildflowers
            for _ in range(5):
                px = rng.randint(24, TW - 24)
                py = rng.randint(16, cy + HALF_H - 12)
                fcol = (248, 226, 118, 220) if rng.random() > 0.35 else (245, 245, 240, 210)
                dd.ellipse([px - 2, py - 2, px + 2, py + 2], fill=fcol)
        if kind == "swamp":
            for _ in range(5):
                px = rng.randint(24, TW - 24)
                py = rng.randint(16, cy + HALF_H - 12)
                dd.ellipse([px - 10, py - 5, px + 10, py + 5], fill=(54, 78, 52, 145))
    elif kind == "desert":
        for i in range(4):
            y_off = 12 + i * 12
            dd.arc([12, y_off, TW - 12, y_off + 18], 10, 170, fill=(*lo_rgb, 95), width=3)
            dd.arc([16, y_off - 2, TW - 16, y_off + 16], 10, 170, fill=(*hi_rgb, 110), width=2)
    elif kind in ("mountain", "snow"):
        # Faceted rocky ridges
        for _ in range(14):
            px = rng.randint(16, TW - 16)
            py = rng.randint(10, cy + HALF_H - 8)
            sz = rng.randint(6, 15)
            dd.polygon([(px, py - sz // 2), (px + sz, py + 2), (px - sz // 2, py + 4)], fill=(*hi_rgb, 105))
            dd.polygon([(px, py - sz // 2), (px + sz, py + 2), (px + 2, py + 5)], fill=(*lo_rgb, 115))
    elif kind in ("water", "deep_water"):
        phase = anim_frame * (math.pi * 0.5)
        # Soft depth shimmer
        for row in range(5):
            wy = 12 + row * 10
            shift = int(math.sin(phase + row * 1.1) * 8)
            for col_i in range(3):
                wx = 26 + col_i * 30 + shift
                dd.arc([wx - 12, wy - 4, wx + 12, wy + 5], 15, 165, fill=(*hi_rgb, 175), width=2)
                dd.line([(wx - 6, wy + 3), (wx + 8, wy + 3)], fill=(235, 250, 255, 130), width=2)

    # Clip detail layer to diamond mask and alpha-composite over opaque base diamond
    clipped_detail = Image.new("RGBA", (TW, 92), (0, 0, 0, 0))
    clipped_detail.paste(detail, (0, 0), mask)
    img = Image.alpha_composite(img, clipped_detail)
    draw = ImageDraw.Draw(img)

    # Very subtle sunlit top-left bevel edge for crisp isometric tile readability
    draw.line([pts[3], pts[0], pts[1]], fill=(255, 252, 232, 34), width=2)
    draw.line([pts[3], pts[2], pts[1]], fill=(18, 24, 16, 36), width=1)
    return img


def make_road_tile(stone: bool) -> Image.Image:
    img = Image.new("RGBA", (TW, 92), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cy = 34
    rng = random.Random(77 if stone else 33)
    if stone:
        pts = diamond_pts(HALF_W, cy, HALF_W - 10, HALF_H - 5)
        draw.polygon(pts, fill=(154, 146, 132, 225), outline=(102, 95, 84, 210))
        # Cobblestone mosaic
        for _ in range(26):
            px = rng.randint(24, TW - 24)
            py = rng.randint(14, cy + HALF_H - 12)
            if abs(px - HALF_W) / (HALF_W - 12) + abs(py - cy) / (HALF_H - 6) < 0.95:
                rx = rng.randint(4, 7)
                ry = rng.randint(2, 4)
                c = rng.choice([(176, 168, 154, 235), (144, 138, 126, 235), (165, 157, 142, 235)])
                draw.ellipse([px - rx, py - ry, px + rx, py + ry], fill=c, outline=(96, 90, 80, 180))
    else:
        # Soft worn dirt footpath
        draw.ellipse([HALF_W - 34, cy - 16, HALF_W + 34, cy + 16], fill=(158, 128, 86, 145))
        draw.ellipse([HALF_W - 22, cy - 10, HALF_W + 22, cy + 10], fill=(176, 144, 98, 175))
    return img


def build_terrain_atlas() -> Dict[str, Image.Image]:
    frames: Dict[str, Image.Image] = {}
    for v in range(3):
        frames[f"grass_{v}"] = make_terrain_tile((116, 166, 72), (148, 194, 88), (88, 136, 54), (112, 86, 58), 100 + v, "grass")
        frames[f"forest_{v}"] = make_terrain_tile((86, 132, 58), (112, 158, 72), (62, 102, 44), (92, 72, 48), 200 + v, "forest")
        frames[f"mountain_{v}"] = make_terrain_tile((132, 128, 120), (168, 164, 154), (92, 88, 84), (96, 92, 88), 300 + v, "mountain")
        frames[f"desert_{v}"] = make_terrain_tile((214, 188, 130), (234, 212, 156), (178, 148, 94), (164, 132, 82), 400 + v, "desert")
        frames[f"snow_{v}"] = make_terrain_tile((218, 230, 240), (242, 248, 255), (174, 194, 214), (138, 154, 172), 500 + v, "snow")
        frames[f"swamp_{v}"] = make_terrain_tile((88, 108, 68), (110, 128, 82), (62, 78, 48), (74, 66, 48), 600 + v, "swamp")

    for f in range(4):
        frames[f"water_{f}"] = make_terrain_tile((64, 158, 198), (124, 208, 234), (44, 124, 166), (42, 112, 148), 700, "water", f)
        frames[f"deep_water_{f}"] = make_terrain_tile((38, 110, 156), (82, 162, 204), (24, 78, 122), (22, 68, 108), 800, "deep_water", f)

    frames["road_dirt"] = make_road_tile(False)
    frames["road_stone"] = make_road_tile(True)
    return frames


# ───────────────────────────────────────────────────────────────────────────
# 2. NATURE & WILDLIFE ATLAS
# ───────────────────────────────────────────────────────────────────────────

def make_tree(kind: str, sway_frame: int) -> Image.Image:
    w, h = 112, 140
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, base_y = w // 2, h - 18
    sway = (-3, 0, 3)[sway_frame]

    # Soft ground shadow
    draw.ellipse([cx - 30, base_y - 11, cx + 30, base_y + 11], fill=SHADOW)

    if kind == "oak":
        # Sculpted trunk + root flare
        draw.polygon([(cx - 7, base_y), (cx + 7, base_y), (cx + 4 + sway // 2, base_y - 42), (cx - 4 + sway // 2, base_y - 42)], fill=(104, 68, 40, 255), outline=OUTLINE)
        # Layered sunlit painterly foliage clusters
        blobs = [
            (cx - 20 + sway, base_y - 54, 22, (62, 122, 46)),
            (cx + 20 + sway, base_y - 52, 21, (48, 102, 38)),
            (cx + sway, base_y - 68, 28, (76, 144, 52)),
            (cx - 10 + sway, base_y - 78, 20, (108, 174, 66)),
            (cx + 12 + sway, base_y - 72, 18, (82, 148, 56)),
            (cx - 4 + sway, base_y - 88, 16, (132, 196, 78)),
        ]
        for bx, by, r, col in blobs:
            draw.ellipse([bx - r, by - r, bx + r, by + r], fill=(*col, 255), outline=(34, 66, 26, 200))
    elif kind == "pine":
        draw.rectangle([cx - 5, base_y - 28, cx + 5, base_y], fill=(92, 60, 36, 255), outline=OUTLINE)
        tiers = [
            (base_y - 22, 34, 32, (42, 92, 54)),
            (base_y - 46, 28, 30, (54, 112, 64)),
            (base_y - 68, 21, 28, (68, 134, 74)),
            (base_y - 88, 14, 24, (92, 160, 88)),
        ]
        for ty, rx, th, col in tiers:
            tip_x = cx + sway
            draw.polygon([(tip_x, ty - th), (cx + rx + sway // 2, ty), (cx - rx + sway // 2, ty)], fill=(*col, 255), outline=(28, 58, 34, 210))
            # Sunlit left half highlight
            draw.polygon([(tip_x, ty - th + 2), (cx + sway // 2, ty - 2), (cx - rx + 3 + sway // 2, ty - 2)], fill=shade(col, 1.18, 150))
    elif kind == "palm":
        # Curved trunk
        for s in range(6):
            t = s / 5.0
            px = int(cx + math.sin(t * 1.4) * 12 + sway * t)
            py = int(base_y - s * 14)
            r = int(7 - t * 2)
            draw.ellipse([px - r, py - 5, px + r, py + 5], fill=(142, 102, 62, 255), outline=OUTLINE)
        top_x = cx + 12 + sway
        top_y = base_y - 76
        fronds = [(-32, -8), (-26, 14), (28, -10), (30, 12), (-4, -22), (8, 18)]
        for fx, fy in fronds:
            draw.polygon(
                [(top_x, top_y), (top_x + fx // 2, top_y + fy // 2 - 7), (top_x + fx, top_y + fy), (top_x + fx // 2, top_y + fy // 2 + 4)],
                fill=(94, 164, 58, 255),
                outline=(38, 76, 26, 200),
            )
    return img


def make_wheat_stage(stage: int) -> Image.Image:
    w, h = TW, 92
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cy = 48
    pts = diamond_pts(HALF_W, cy, HALF_W - 8, HALF_H - 4)
    # Tilled soil bed
    draw.polygon(pts, fill=(134, 96, 58, 235), outline=(92, 64, 38, 200))
    rng = random.Random(900 + stage)
    stalk_h = (6, 12, 20, 26)[stage]
    col = [(114, 174, 68), (146, 188, 66), (218, 188, 68), (242, 204, 72)][stage]
    for _ in range(36):
        px = rng.randint(20, TW - 20)
        py = rng.randint(cy - 22, cy + 20)
        if abs(px - HALF_W) / (HALF_W - 12) + abs(py - cy) / (HALF_H - 6) < 0.9:
            lean = 4 if stage == 3 else 2
            draw.line([(px, py), (px + lean, py - stalk_h)], fill=(*col, 245), width=2)
            if stage >= 2:
                draw.ellipse([px + lean - 2, py - stalk_h - 4, px + lean + 3, py - stalk_h + 1], fill=shade(col, 1.12))
    return img


def make_wildlife(kind: str, frame: int) -> Image.Image:
    w, h = 48, 48
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = 24, 34
    bob = -2 if frame == 1 else 0
    if kind == "deer":
        draw.ellipse([cx - 12, cy - 3, cx + 12, cy + 5], fill=SHADOW)
        # Legs
        step = 3 if frame == 1 else -2
        draw.line([(cx - 6, cy - 8), (cx - 6 + step, cy + 1)], fill=(122, 78, 44, 255), width=2)
        draw.line([(cx + 5, cy - 8), (cx + 5 - step, cy + 1)], fill=(122, 78, 44, 255), width=2)
        # Body & head
        draw.ellipse([cx - 10, cy - 17 + bob, cx + 9, cy - 6 + bob], fill=(168, 114, 64, 255), outline=OUTLINE)
        draw.ellipse([cx + 5, cy - 25 + bob, cx + 14, cy - 15 + bob], fill=(182, 126, 72, 255), outline=OUTLINE)
        # Antlers
        draw.line([(cx + 9, cy - 24 + bob), (cx + 12, cy - 31 + bob)], fill=(96, 68, 44, 255), width=2)
    elif kind == "sheep":
        draw.ellipse([cx - 10, cy - 3, cx + 10, cy + 4], fill=SHADOW)
        draw.ellipse([cx - 9, cy - 15 + bob, cx + 8, cy - 3 + bob], fill=(244, 240, 230, 255), outline=(120, 114, 104, 220))
        draw.ellipse([cx + 4, cy - 14 + bob, cx + 12, cy - 7 + bob], fill=(64, 58, 54, 255))
    elif kind == "bird":
        wing = -7 if frame == 0 else 6
        draw.polygon([(cx - 12, cy - 16 + wing), (cx, cy - 14), (cx - 3, cy - 10)], fill=(244, 246, 250, 240), outline=(92, 102, 118, 200))
        draw.polygon([(cx + 12, cy - 16 + wing), (cx, cy - 14), (cx + 3, cy - 10)], fill=(230, 236, 244, 240), outline=(92, 102, 118, 200))
    elif kind == "butterfly":
        spread = 7 if frame == 0 else 3
        draw.ellipse([cx - spread - 2, cy - 20, cx, cy - 12], fill=(252, 206, 78, 240), outline=(168, 102, 24, 220))
        draw.ellipse([cx, cy - 20, cx + spread + 2, cy - 12], fill=(252, 184, 58, 240), outline=(168, 102, 24, 220))
    return img


def make_signpost(color: Tuple[int, int, int], empty: bool = False) -> Image.Image:
    w, h = 44, 56
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, by = 22, 46
    draw.ellipse([cx - 9, by - 4, cx + 9, by + 4], fill=SHADOW)
    draw.rectangle([cx - 2, by - 28, cx + 2, by], fill=(116, 78, 44, 255), outline=OUTLINE)
    if empty:
        draw.line([(cx - 8, by - 26), (cx + 8, by - 14)], fill=(186, 68, 56, 255), width=3)
        draw.line([(cx + 8, by - 26), (cx - 8, by - 14)], fill=(186, 68, 56, 255), width=3)
    else:
        draw.rectangle([cx - 11, by - 34, cx + 11, by - 18], fill=(236, 222, 190, 255), outline=OUTLINE)
        draw.ellipse([cx - 6, by - 31, cx + 6, by - 21], fill=(*color, 255), outline=OUTLINE)
    return img


def build_nature_atlas() -> Dict[str, Image.Image]:
    frames: Dict[str, Image.Image] = {}
    for kind in ("oak", "pine", "palm"):
        for f in range(3):
            frames[f"{kind}_{f}"] = make_tree(kind, f)

    # Sapling, stump, fallen log
    sap = Image.new("RGBA", (64, 72), (0, 0, 0, 0))
    d = ImageDraw.Draw(sap)
    d.ellipse([22, 54, 42, 62], fill=SHADOW)
    d.rectangle([30, 38, 34, 58], fill=(104, 72, 42, 255), outline=OUTLINE)
    d.ellipse([18, 22, 46, 44], fill=(104, 174, 68, 255), outline=(42, 86, 32, 210))
    frames["sapling"] = sap

    stump = Image.new("RGBA", (56, 48), (0, 0, 0, 0))
    d = ImageDraw.Draw(stump)
    d.ellipse([14, 28, 42, 40], fill=SHADOW)
    d.rectangle([20, 20, 36, 34], fill=(114, 76, 44, 255), outline=OUTLINE)
    d.ellipse([20, 16, 36, 24], fill=(208, 174, 124, 255), outline=OUTLINE)
    frames["stump"] = stump

    # Rocks
    for v in range(2):
        rock = Image.new("RGBA", (80, 68), (0, 0, 0, 0))
        d = ImageDraw.Draw(rock)
        d.ellipse([14, 42, 66, 58], fill=SHADOW)
        pts = [(16, 46), (26, 22 + v * 4), (48, 18 - v * 3), (64, 42), (44, 52)]
        d.polygon(pts, fill=(142, 138, 132, 255), outline=OUTLINE)
        d.polygon([(16, 46), (26, 22 + v * 4), (44, 34), (44, 52)], fill=(172, 168, 160, 255), outline=OUTLINE)
        frames[f"rock_{v}"] = rock

    # Wheat stages
    for s in range(4):
        frames[f"wheat_{s}"] = make_wheat_stage(s)

    # Geologist signposts
    frames["sign_coal"] = make_signpost((46, 48, 54))
    frames["sign_iron"] = make_signpost((156, 102, 74))
    frames["sign_gold"] = make_signpost((246, 202, 54))
    frames["sign_empty"] = make_signpost((160, 60, 60), empty=True)

    # Wildlife
    for wkind in ("deer", "sheep", "bird", "butterfly"):
        for f in range(2):
            frames[f"{wkind}_{f}"] = make_wildlife(wkind, f)

    return frames


# ───────────────────────────────────────────────────────────────────────────
# 3. BUILDINGS & DECORATIONS ATLAS (3 Factions + Animations)
# ───────────────────────────────────────────────────────────────────────────

FACTION_PALETTES = {
    "romans": {
        "wall": (222, 208, 184),
        "wall_shade": (184, 168, 144),
        "roof": (196, 86, 52),
        "stone": (196, 188, 172),
        "wood": (118, 78, 46),
        "accent": (196, 44, 44),
        "gold": (236, 192, 68),
    },
    "vikings": {
        "wall": (146, 106, 68),
        "wall_shade": (112, 78, 48),
        "roof": (84, 118, 92),
        "stone": (146, 152, 158),
        "wood": (94, 62, 38),
        "accent": (54, 132, 224),
        "gold": (224, 184, 72),
    },
    "mayans": {
        "wall": (212, 192, 146),
        "wall_shade": (172, 152, 112),
        "roof": (198, 164, 82),
        "stone": (198, 184, 148),
        "wood": (124, 82, 46),
        "accent": (46, 186, 128),
        "gold": (244, 202, 58),
    },
}


def make_construction_stage(stage: int) -> Image.Image:
    w, h = 192, 176
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, by = w // 2, h - 42

    # Cleared earth foundation diamond
    pts = diamond_pts(cx, by, 54, 27)
    draw.polygon(pts, fill=(158, 124, 82, 235), outline=(104, 78, 48, 220))
    # Corner pegs
    for px, py in pts:
        draw.rectangle([px - 3, py - 14, px + 3, py + 2], fill=(122, 82, 46, 255), outline=OUTLINE)

    if stage >= 1:
        # Timber floor beams & vertical posts
        for ox, oy in [(-32, 0), (32, 0), (0, -16), (0, 16)]:
            draw.rectangle([cx + ox - 3, by + oy - 36, cx + ox + 3, by + oy], fill=(154, 108, 62, 255), outline=OUTLINE)
        draw.line([(cx - 32, by - 28), (cx, by - 12), (cx + 32, by - 28)], fill=(182, 134, 78, 255), width=4)
    if stage >= 2:
        # Half-built plaster/stone walls + scaffolding
        draw_iso_box(draw, cx, by, 38, 19, 26, (186, 166, 136), (206, 188, 158), (168, 150, 124))
        draw.line([(cx - 44, by - 10), (cx - 44, by - 46)], fill=(134, 92, 48, 255), width=3)
        draw.line([(cx - 46, by - 26), (cx - 10, by - 8)], fill=(166, 118, 66, 255), width=3)
    if stage >= 3:
        # Nearly complete walls + open roof rafters
        draw_iso_box(draw, cx, by, 42, 21, 38, (186, 166, 136), (214, 198, 172), (176, 160, 136))
        for k in range(-2, 3):
            rx = cx + k * 12
            draw.line([(rx, by - 38), (rx + 6, by - 66)], fill=(154, 104, 54, 255), width=3)
    return img


def make_building(faction: str, bkey: str) -> Image.Image:
    w, h = 208, 200
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pal = FACTION_PALETTES[faction]
    cx, by = w // 2, h - 46
    is_viking = faction == "vikings"
    is_mayan = faction == "mayans"

    # Soft ground apron + shadow
    apron = diamond_pts(cx, by + 2, 64 if bkey in ("castle", "fortress", "barracks") else 52, 32 if bkey in ("castle", "fortress", "barracks") else 26)
    draw.polygon(apron, fill=(136, 122, 92, 118))
    draw.ellipse([cx - 56, by - 22, cx + 56, by + 28], fill=SHADOW)

    if bkey == "castle":
        # Grand faction headquarters
        if is_mayan:
            draw_iso_box(draw, cx, by + 4, 62, 31, 24, pal["stone"], pal["wall"], pal["wall_shade"])
            draw_iso_box(draw, cx, by - 18, 46, 23, 24, pal["stone"], pal["wall"], pal["wall_shade"])
            draw_iso_box(draw, cx, by - 40, 28, 14, 24, pal["gold"], pal["wall"], pal["wall_shade"])
            # Gold sun crest
            draw.ellipse([cx - 10, by - 82, cx + 10, by - 62], fill=(*pal["gold"], 255), outline=OUTLINE)
        else:
            draw_iso_box(draw, cx, by + 4, 58, 29, 44, pal["stone"], pal["wall"], pal["wall_shade"])
            # Corner turrets
            for tx, ty in [(-42, -8), (42, -8), (0, -24), (0, 14)]:
                draw_iso_box(draw, cx + tx, by + ty, 15, 8, 58, pal["stone"], pal["wall"], pal["wall_shade"])
                draw_pitched_roof(draw, cx + tx, by + ty - 58, 15, 8, 16, pal["roof"], pal["wall"], 3, is_viking)
            # Central keep
            draw_iso_box(draw, cx, by - 14, 26, 13, 52, pal["stone"], pal["wall"], pal["wall_shade"])
            draw_pitched_roof(draw, cx, by - 66, 26, 13, 24, pal["roof"], pal["wall"], 4, is_viking)
        draw_door_and_windows(draw, cx, by + 4, 58, 29, 42, pal["wood"], True)

    elif bkey in ("tower", "fortress"):
        rad = 36 if bkey == "fortress" else 24
        ht = 68 if bkey == "fortress" else 62
        draw_iso_box(draw, cx, by, rad, rad // 2, ht, pal["stone"], pal["stone"], shade(pal["stone"], 0.82)[:3])
        # Crenellations / parapet
        for ox, oy in [(-rad + 6, 0), (rad - 6, 0), (0, -rad // 2 + 4), (0, rad // 2 - 4)]:
            draw_iso_box(draw, cx + ox, by + oy - ht, 7, 4, 8, pal["stone"], pal["wall"], pal["wall_shade"])
        if bkey == "fortress":
            draw_pitched_roof(draw, cx, by - ht - 4, 22, 11, 18, pal["roof"], pal["wall"], 3, is_viking)
        # Shield / crest on front wall
        draw.ellipse([cx - 18, by - 36, cx - 4, by - 20], fill=(*pal["accent"], 255), outline=OUTLINE)
        draw_door_and_windows(draw, cx, by, rad, rad // 2, 34, pal["wood"], True)

    elif bkey == "barracks":
        draw_iso_box(draw, cx, by, 52, 26, 38, pal["stone"], pal["wall"], pal["wall_shade"])
        draw_pitched_roof(draw, cx, by - 38, 52, 26, 22, pal["roof"], pal["wall"], 5, is_viking)
        # Training weapon rack in yard
        draw.rectangle([cx + 28, by + 6, cx + 48, by + 16], fill=(*pal["wood"], 255), outline=OUTLINE)
        draw.line([(cx + 33, by + 14), (cx + 33, by - 6)], fill=(208, 214, 222, 255), width=3)
        draw.line([(cx + 42, by + 14), (cx + 42, by - 6)], fill=(208, 214, 222, 255), width=3)
        draw_door_and_windows(draw, cx, by, 52, 26, 38, pal["wood"], True)

    elif bkey == "mill":
        # Tall tapered windmill tower (animated sails overlaid in IsoBuildingLayer!)
        draw_iso_box(draw, cx, by, 28, 14, 62, pal["wall"], pal["wall"], pal["wall_shade"])
        draw_pitched_roof(draw, cx, by - 62, 28, 14, 22, pal["roof"], pal["wall"], 4, is_viking)
        draw_door_and_windows(draw, cx, by, 28, 14, 34, pal["wood"], True)

    elif bkey == "mine":
        # Rocky mountain mine entrance with timber A-frame & ore cart track
        draw.polygon([(cx - 48, by + 6), (cx - 26, by - 46), (cx + 12, by - 58), (cx + 48, by - 8), (cx + 30, by + 18)], fill=(124, 120, 114, 255), outline=OUTLINE)
        draw.polygon([(cx - 48, by + 6), (cx - 26, by - 46), (cx - 4, by - 30), (cx - 12, by + 16)], fill=(154, 148, 140, 255), outline=OUTLINE)
        # Dark tunnel portal + timber frame
        draw.polygon([(cx - 18, by + 12), (cx + 12, by + 4), (cx + 12, by - 26), (cx - 18, by - 18)], fill=(26, 22, 20, 255), outline=OUTLINE)
        draw.line([(cx - 20, by + 12), (cx - 20, by - 22), (cx + 14, by - 30), (cx + 14, by + 4)], fill=(*pal["wood"], 255), width=5)
        # Wooden crane hoist
        draw.line([(cx + 18, by + 8), (cx + 18, by - 44), (cx + 38, by - 36)], fill=(142, 98, 54, 255), width=4)

    elif bkey == "farm":
        draw_iso_box(draw, cx - 8, by - 4, 46, 23, 34, pal["wall"], pal["wall"], pal["wall_shade"])
        draw_pitched_roof(draw, cx - 8, by - 38, 46, 23, 24, (198, 162, 78), pal["wall"], 5, is_viking)
        # Haystack & wooden fence
        draw.ellipse([cx + 22, by - 8, cx + 52, by + 16], fill=(224, 188, 76, 255), outline=OUTLINE)
        draw_door_and_windows(draw, cx - 8, by - 4, 46, 23, 34, pal["wood"], True)

    elif bkey == "storage":
        # Open timber stockyard pavilion with crates
        draw_iso_box(draw, cx, by, 48, 24, 8, (172, 162, 142), (144, 134, 118), (122, 112, 98))
        for ox, oy in [(-38, -2), (38, -2), (0, -18), (0, 16)]:
            draw.rectangle([cx + ox - 3, by + oy - 38, cx + ox + 3, by + oy - 4], fill=(*pal["wood"], 255), outline=OUTLINE)
        draw_pitched_roof(draw, cx, by - 42, 46, 23, 18, pal["roof"], pal["wall"], 5, is_viking)
        # Stacked supply crates inside
        draw_iso_box(draw, cx - 10, by - 2, 12, 6, 12, (196, 148, 86), (176, 128, 72), (144, 102, 56))
        draw_iso_box(draw, cx + 10, by + 2, 10, 5, 10, (168, 164, 156), (146, 142, 134), (122, 118, 112))

    elif bkey in ("smelter", "toolsmith", "weaponsmith", "bakery"):
        # Workshop + prominent stone chimney & forge/oven hood
        draw_iso_box(draw, cx, by, 42, 21, 34, pal["wall"], pal["wall"], pal["wall_shade"])
        draw_pitched_roof(draw, cx, by - 34, 42, 21, 20, pal["roof"], pal["wall"], 4, is_viking)
        # Stone chimney stack
        draw_iso_box(draw, cx + 18, by - 42, 9, 5, 34, pal["stone"], pal["stone"], shade(pal["stone"], 0.78)[:3])
        # Forge anvil / oven arch in front
        draw.ellipse([cx - 32, by + 4, cx - 14, by + 18], fill=(64, 66, 72, 255), outline=OUTLINE)
        draw_door_and_windows(draw, cx, by, 42, 21, 34, pal["wood"], True)

    elif bkey in ("woodcutter", "forester", "sawmill"):
        draw_iso_box(draw, cx - 4, by, 38, 19, 30, pal["wood"], pal["wall"], pal["wall_shade"])
        draw_pitched_roof(draw, cx - 4, by - 30, 38, 19, 20, pal["roof"], pal["wall"], 4, is_viking)
        # Stacked logs / timber bench
        for i in range(3):
            draw.ellipse([cx + 18, by + 6 - i * 6, cx + 44, by + 16 - i * 6], fill=(148, 98, 54, 255), outline=OUTLINE)
        if bkey == "forester":
            # Nursery sapling planter
            draw.ellipse([cx - 42, by + 2, cx - 22, by + 16], fill=(82, 158, 56, 255), outline=OUTLINE)
        draw_door_and_windows(draw, cx - 4, by, 38, 19, 30, pal["wood"], True)

    elif bkey == "waterworks":
        draw_iso_box(draw, cx - 8, by, 34, 17, 28, pal["wall"], pal["wall"], pal["wall_shade"])
        draw_pitched_roof(draw, cx - 8, by - 28, 34, 17, 18, pal["roof"], pal["wall"], 4, is_viking)
        # Stone water well beside cottage
        draw_iso_box(draw, cx + 28, by + 6, 14, 7, 12, (74, 168, 214), pal["stone"], shade(pal["stone"], 0.8)[:3])
        draw_door_and_windows(draw, cx - 8, by, 34, 17, 28, pal["wood"], True)

    elif bkey == "healer":
        draw_iso_box(draw, cx, by, 38, 19, 32, pal["wall"], (236, 232, 224), (206, 200, 190))
        draw_pitched_roof(draw, cx, by - 32, 38, 19, 20, (74, 152, 92), pal["wall"], 4, is_viking)
        # Green cross / herb sign
        draw.rectangle([cx + 12, by - 24, cx + 22, by - 14], fill=(246, 244, 236, 255), outline=OUTLINE)
        draw.line([(cx + 17, by - 22), (cx + 17, by - 16)], fill=(48, 168, 78, 255), width=3)
        draw.line([(cx + 14, by - 19), (cx + 20, by - 19)], fill=(48, 168, 78, 255), width=3)
        draw_door_and_windows(draw, cx, by, 38, 19, 32, pal["wood"], True)

    elif bkey in ("residence_s", "residence_m"):
        rx = 34 if bkey == "residence_s" else 46
        wh = 32 if bkey == "residence_s" else 42
        draw_iso_box(draw, cx, by, rx, rx // 2, wh, pal["wall"], pal["wall"], pal["wall_shade"])
        draw_pitched_roof(draw, cx, by - wh, rx, rx // 2, 22, pal["roof"], pal["wall"], 4, is_viking)
        if bkey == "residence_m":
            # Cozy upper dormer wing
            draw_iso_box(draw, cx + 12, by - wh + 8, 18, 9, 18, pal["wall"], pal["wall"], pal["wall_shade"])
            draw_pitched_roof(draw, cx + 12, by - wh - 10, 18, 9, 12, pal["roof"], pal["wall"], 3, is_viking)
        draw_door_and_windows(draw, cx, by, rx, rx // 2, wh, pal["wood"], True)

    else:
        # Stonecutter, Fisherman, Butcher
        draw_iso_box(draw, cx, by, 38, 19, 32, pal["wall"], pal["wall"], pal["wall_shade"])
        draw_pitched_roof(draw, cx, by - 32, 38, 19, 20, pal["roof"], pal["wall"], 4, is_viking)
        if bkey == "stonecutter":
            draw_iso_box(draw, cx + 24, by + 6, 13, 7, 11, (176, 174, 168), (156, 152, 146), (128, 124, 120))
        elif bkey == "fisherman":
            draw.line([(cx + 24, by + 6), (cx + 46, by - 16)], fill=(128, 86, 46, 255), width=3)
            draw.ellipse([cx + 22, by + 4, cx + 38, by + 16], fill=(86, 162, 198, 235), outline=OUTLINE)
        elif bkey == "butcher":
            draw.ellipse([cx + 22, by + 2, cx + 44, by + 16], fill=(224, 164, 152, 255), outline=OUTLINE)
        draw_door_and_windows(draw, cx, by, 38, 19, 32, pal["wood"], True)

    return img


def make_decoration(key: str, frame: int = 0) -> Image.Image:
    w, h = 112, 124
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, by = w // 2, h - 26
    draw.ellipse([cx - 32, by - 14, cx + 32, by + 14], fill=SHADOW)

    if key == "decor_fountain":
        # Stone basin + animated sparkling water jet
        draw.ellipse([cx - 30, by - 16, cx + 30, by + 14], fill=(196, 190, 178, 255), outline=OUTLINE)
        draw.ellipse([cx - 24, by - 12, cx + 24, by + 10], fill=(74, 176, 224, 255), outline=(44, 122, 164, 220))
        draw.rectangle([cx - 5, by - 36, cx + 5, by - 2], fill=(214, 208, 196, 255), outline=OUTLINE)
        jet_h = (12, 18, 15)[frame]
        draw.ellipse([cx - 12 - frame * 2, by - 38 - jet_h, cx + 12 + frame * 2, by - 28], fill=(176, 236, 255, 215))
        draw.ellipse([cx - 6, by - 44 - jet_h, cx + 6, by - 34 - jet_h // 2], fill=(240, 252, 255, 240))
    elif key == "decor_lantern":
        draw_iso_box(draw, cx, by, 10, 5, 8, (164, 158, 148), (144, 138, 128), (118, 112, 104))
        draw.rectangle([cx - 3, by - 56, cx + 3, by - 6], fill=(54, 56, 62, 255), outline=OUTLINE)
        glow_r = 20 if frame == 0 else 25
        draw.ellipse([cx - glow_r, by - 64 - glow_r // 2, cx + glow_r, by - 64 + glow_r // 2], fill=(255, 218, 106, 95))
        draw.ellipse([cx - 8, by - 70, cx + 8, by - 54], fill=(255, 236, 152, 255), outline=OUTLINE)
    elif key == "decor_flowers":
        sway = -2 if frame == 0 else 2
        draw.ellipse([cx - 32, by - 14, cx + 32, by + 14], fill=(96, 154, 62, 245), outline=(56, 102, 38, 220))
        colors = [(242, 92, 92), (252, 212, 72), (174, 118, 242), (252, 146, 182), (250, 246, 234)]
        for i, (ox, oy) in enumerate([(-18, -4), (-6, 4), (8, -6), (18, 2), (0, -8), (-12, 6), (12, 6)]):
            draw.ellipse([cx + ox + sway - 5, by + oy - 9, cx + ox + sway + 5, by + oy + 1], fill=(*colors[i % len(colors)], 255), outline=OUTLINE)
    elif key.endswith("_small"):
        faction = key.split("_")[0]
        pal = FACTION_PALETTES[faction]
        draw_iso_box(draw, cx, by, 18, 9, 14, pal["stone"], pal["wall"], pal["wall_shade"])
        draw_iso_box(draw, cx, by - 14, 11, 6, 30, pal["gold"], pal["stone"], shade(pal["stone"], 0.8)[:3])
        draw.ellipse([cx - 9, by - 56, cx + 9, by - 38], fill=(*pal["wall"], 255), outline=OUTLINE)
    elif key.endswith("_medium"):
        faction = key.split("_")[0]
        pal = FACTION_PALETTES[faction]
        draw_iso_box(draw, cx, by, 24, 12, 16, pal["stone"], pal["wall"], pal["wall_shade"])
        draw.polygon([(cx, by - 82), (cx + 14, by - 16), (cx - 14, by - 16)], fill=(*pal["stone"], 255), outline=OUTLINE)
        draw.polygon([(cx, by - 82), (cx, by - 16), (cx - 14, by - 16)], fill=(*pal["wall"], 255), outline=OUTLINE)
        draw.ellipse([cx - 6, by - 86, cx + 6, by - 74], fill=(*pal["gold"], 255), outline=OUTLINE)
    elif key.endswith("_grand"):
        faction = key.split("_")[0]
        pal = FACTION_PALETTES[faction]
        draw_iso_box(draw, cx - 18, by + 4, 12, 6, 54, pal["stone"], pal["wall"], pal["wall_shade"])
        draw_iso_box(draw, cx + 18, by - 4, 12, 6, 54, pal["stone"], pal["wall"], pal["wall_shade"])
        draw_iso_box(draw, cx, by - 48, 34, 17, 16, pal["gold"], pal["wall"], pal["wall_shade"])
        draw.ellipse([cx - 10, by - 74, cx + 10, by - 54], fill=(*pal["gold"], 255), outline=OUTLINE)
    return img


def build_buildings_atlas() -> Dict[str, Image.Image]:
    frames: Dict[str, Image.Image] = {}
    for st in range(4):
        frames[f"construct_{st}"] = make_construction_stage(st)

    bkeys = [
        "castle", "woodcutter", "forester", "sawmill", "stonecutter", "mine",
        "fisherman", "waterworks", "farm", "mill", "bakery", "butcher",
        "smelter", "toolsmith", "weaponsmith", "residence_s", "residence_m",
        "storage", "tower", "fortress", "barracks", "healer",
    ]
    for faction in ("romans", "vikings", "mayans"):
        for bkey in bkeys:
            frames[f"{faction}_{bkey}"] = make_building(faction, bkey)
        for tier in ("small", "medium", "grand"):
            frames[f"{faction}_decor_{tier}"] = make_decoration(f"{faction}_decor_{tier}")

    # Animated generic decorations
    for f in range(3):
        frames[f"decor_fountain_{f}"] = make_decoration("decor_fountain", f)
    for f in range(2):
        frames[f"decor_lantern_{f}"] = make_decoration("decor_lantern", f)
        frames[f"decor_flowers_{f}"] = make_decoration("decor_flowers", f)

    # Animated building overlays (windmill sails, chimney smoke, hearth glow, banner, saw)
    for f in range(4):
        sail = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
        d = ImageDraw.Draw(sail)
        ang = f * (math.pi / 8.0)
        for arm in range(4):
            a = ang + arm * (math.pi / 2.0)
            x2 = int(48 + math.cos(a) * 38)
            y2 = int(48 + math.sin(a) * 38)
            px = int(-math.sin(a) * 8)
            py = int(math.cos(a) * 8)
            d.polygon([(48, 48), (x2, y2), (x2 + px, y2 + py), (48 + px // 2, 48 + py // 2)], fill=(238, 224, 192, 240), outline=OUTLINE)
            d.line([(48, 48), (x2, y2)], fill=(122, 78, 44, 255), width=3)
        d.ellipse([43, 43, 53, 53], fill=(96, 62, 36, 255), outline=OUTLINE)
        frames[f"anim_mill_sail_{f}"] = sail

    for f in range(4):
        sm = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        d = ImageDraw.Draw(sm)
        y_shift = f * 7
        alpha = 185 - f * 35
        r = 7 + f * 3
        d.ellipse([32 - r + f * 2, 44 - y_shift - r, 32 + r + f * 2, 44 - y_shift + r], fill=(236, 232, 226, alpha))
        d.ellipse([28 - r // 2, 52 - y_shift - r // 2, 28 + r // 2, 52 - y_shift + r // 2], fill=(246, 242, 236, max(40, alpha - 30)))
        frames[f"anim_smoke_{f}"] = sm

    for f in range(3):
        gl = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
        d = ImageDraw.Draw(gl)
        r = 10 + f * 3
        d.ellipse([24 - r, 24 - r, 24 + r, 24 + r], fill=(255, 148, 42, 130 - f * 15))
        d.ellipse([24 - r // 2, 24 - r // 2, 24 + r // 2, 24 + r // 2], fill=(255, 228, 124, 210))
        frames[f"anim_glow_{f}"] = gl

    for f in range(3):
        bn = Image.new("RGBA", (48, 56), (0, 0, 0, 0))
        d = ImageDraw.Draw(bn)
        d.rectangle([10, 8, 14, 52], fill=(122, 84, 48, 255), outline=OUTLINE)
        wave = (-3, 2, -1)[f]
        d.polygon([(14, 10), (38, 15 + wave), (34, 24 + wave), (14, 28)], fill=(255, 255, 255, 255), outline=OUTLINE)
        frames[f"anim_banner_{f}"] = bn

    return frames


# ───────────────────────────────────────────────────────────────────────────
# 4. UNITS, WARES & S4 BUILD-HELP BADGES ATLAS
# ───────────────────────────────────────────────────────────────────────────

def make_unit(role: str, frame: int) -> Image.Image:
    w, h = 56, 68
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, by = w // 2, h - 10
    step = (-4, 0, 4, 0)[frame % 4]
    bob = (-2, 0, -2, 0)[frame % 4]

    # Contact shadow
    draw.ellipse([cx - 12, by - 5, cx + 12, by + 5], fill=SHADOW)

    # Legs
    draw.line([(cx - 4, by - 14), (cx - 4 + step, by - 1)], fill=(78, 54, 38, 255), width=4)
    draw.line([(cx + 4, by - 14), (cx + 4 - step, by - 1)], fill=(78, 54, 38, 255), width=4)

    # Plump Settlers IV tunic (neutral bright white-cream so PixiJS tinting colors player 1..4 cleanly!)
    tunic = (242, 240, 236)
    if role == "swordsman":
        tunic = (232, 234, 242)
    elif role == "archer":
        tunic = (224, 242, 224)
    elif role == "geologist":
        tunic = (246, 232, 198)
    elif role == "pioneer":
        tunic = (234, 236, 212)

    draw.ellipse([cx - 10, by - 32 + bob, cx + 10, by - 11 + bob], fill=(*tunic, 255), outline=OUTLINE)
    # Leather belt
    draw.line([(cx - 9, by - 19 + bob), (cx + 9, by - 19 + bob)], fill=(96, 62, 34, 255), width=3)

    # Expressive Settlers head
    draw.ellipse([cx - 7, by - 45 + bob, cx + 7, by - 31 + bob], fill=(246, 206, 172, 255), outline=OUTLINE)
    # Eyes
    draw.point([(cx - 2, by - 39 + bob), (cx + 3, by - 39 + bob)], fill=(38, 28, 22, 255))

    # Role hat / helmet & animated tool
    swing = -8 if (frame % 2 == 1) else 4
    if role == "swordsman":
        # Crested helmet + shield + sword
        draw.arc([cx - 8, by - 48 + bob, cx + 8, by - 34 + bob], 180, 360, fill=(186, 192, 204, 255), width=5)
        draw.ellipse([cx - 16, by - 30 + bob, cx - 4, by - 14 + bob], fill=(224, 186, 64, 255), outline=OUTLINE)
        draw.line([(cx + 9, by - 24 + bob), (cx + 18, by - 38 + swing)], fill=(220, 226, 236, 255), width=3)
    elif role == "archer":
        draw.polygon([(cx - 8, by - 42 + bob), (cx + 8, by - 42 + bob), (cx, by - 52 + bob)], fill=(86, 146, 72, 255), outline=OUTLINE)
        draw.arc([cx + 4, by - 36 + bob, cx + 18, by - 16 + bob], -70, 70, fill=(142, 92, 46, 255), width=3)
    elif role == "builder":
        # Hammer
        draw.line([(cx + 8, by - 24 + bob), (cx + 18, by - 34 + swing)], fill=(128, 84, 44, 255), width=3)
        draw.rectangle([cx + 14, by - 38 + swing, cx + 22, by - 31 + swing], fill=(124, 128, 136, 255), outline=OUTLINE)
    elif role == "woodcutter":
        # Axe
        draw.line([(cx + 8, by - 24 + bob), (cx + 20, by - 36 + swing)], fill=(128, 84, 44, 255), width=3)
        draw.polygon([(cx + 16, by - 40 + swing), (cx + 24, by - 36 + swing), (cx + 18, by - 30 + swing)], fill=(196, 202, 210, 255), outline=OUTLINE)
    elif role == "miner" or role == "geologist":
        # Wide brim hat + pick/hammer
        draw.ellipse([cx - 10, by - 47 + bob, cx + 10, by - 40 + bob], fill=(156, 114, 62, 255), outline=OUTLINE)
        draw.line([(cx + 8, by - 24 + bob), (cx + 18, by - 34 + swing)], fill=(128, 84, 44, 255), width=3)
        draw.arc([cx + 10, by - 40 + swing, cx + 24, by - 28 + swing], 200, 350, fill=(184, 190, 198, 255), width=3)
    elif role == "pioneer":
        # Shovel / border flag
        draw.line([(cx + 9, by - 12 + bob), (cx + 13, by - 44 + swing // 2)], fill=(128, 84, 44, 255), width=3)
        draw.polygon([(cx + 13, by - 44 + swing // 2), (cx + 25, by - 39 + swing // 2), (cx + 13, by - 34 + swing // 2)], fill=(252, 208, 72, 255), outline=OUTLINE)
    elif role == "farmer":
        # Straw hat
        draw.ellipse([cx - 11, by - 47 + bob, cx + 11, by - 40 + bob], fill=(234, 196, 86, 255), outline=OUTLINE)
    elif role == "carry":
        # Arms raised to hold ware sprite
        draw.line([(cx - 8, by - 26 + bob), (cx - 12, by - 34 + bob)], fill=(246, 206, 172, 255), width=3)
        draw.line([(cx + 8, by - 26 + bob), (cx + 12, by - 34 + bob)], fill=(246, 206, 172, 255), width=3)
    return img


def make_ware(key: str) -> Image.Image:
    w, h = 28, 28
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = 14, 15
    d.ellipse([cx - 10, cy + 3, cx + 10, cy + 10], fill=(20, 28, 16, 75))
    styles = {
        "wood": ((136, 86, 46), "log"),
        "planks": ((196, 146, 84), "plank"),
        "stone": ((166, 164, 158), "rock"),
        "coal": ((48, 50, 56), "rock"),
        "ironore": ((148, 96, 72), "rock"),
        "iron": ((176, 184, 196), "bar"),
        "gold": ((248, 204, 58), "bar"),
        "grain": ((236, 198, 78), "sheaf"),
        "flour": ((244, 238, 224), "sack"),
        "bread": ((214, 144, 64), "loaf"),
        "fish": ((118, 176, 218), "fish"),
        "meat": ((208, 92, 82), "loaf"),
        "water": ((76, 176, 228), "bucket"),
        "tools": ((156, 164, 174), "tool"),
        "weapons": ((212, 218, 228), "sword"),
    }
    col, shape = styles.get(key, ((200, 180, 140), "rock"))
    if shape == "log":
        d.rectangle([4, 9, 22, 18], fill=(*col, 255), outline=OUTLINE)
        d.ellipse([18, 9, 25, 18], fill=(214, 178, 128, 255), outline=OUTLINE)
    elif shape == "plank":
        d.polygon([(4, 14), (16, 8), (24, 12), (12, 18)], fill=(*col, 255), outline=OUTLINE)
        d.polygon([(4, 18), (16, 12), (24, 16), (12, 22)], fill=shade(col, 0.85), outline=OUTLINE)
    elif shape == "bar":
        d.polygon([(5, 16), (11, 9), (23, 11), (18, 19)], fill=(*col, 255), outline=OUTLINE)
    elif shape == "sack":
        d.ellipse([6, 7, 22, 22], fill=(*col, 255), outline=OUTLINE)
        d.line([(10, 9), (18, 9)], fill=(154, 118, 72, 255), width=2)
    elif shape == "loaf":
        d.ellipse([5, 10, 23, 21], fill=(*col, 255), outline=OUTLINE)
    elif shape == "bucket":
        d.polygon([(7, 8), (21, 8), (19, 21), (9, 21)], fill=(142, 98, 56, 255), outline=OUTLINE)
        d.ellipse([7, 6, 21, 12], fill=(*col, 255), outline=OUTLINE)
    elif shape == "sword":
        d.line([(6, 21), (22, 6)], fill=(*col, 255), width=3)
        d.line([(8, 14), (14, 20)], fill=(224, 184, 62, 255), width=3)
    elif shape == "tool":
        d.line([(7, 21), (19, 9)], fill=(134, 88, 46, 255), width=3)
        d.rectangle([15, 6, 23, 12], fill=(*col, 255), outline=OUTLINE)
    else:
        d.polygon([(6, 18), (11, 8), (20, 10), (22, 19), (12, 22)], fill=(*col, 255), outline=OUTLINE)
    return img


def make_build_help_badge(kind: str) -> Image.Image:
    w, h = 44, 44
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = 22, 22
    if kind == "ping_beacon":
        d.ellipse([4, 4, 40, 40], fill=(255, 208, 62, 95), outline=(255, 224, 96, 240), width=3)
        d.ellipse([14, 14, 30, 30], fill=(255, 232, 112, 235), outline=OUTLINE)
        return img

    bg = (64, 198, 92, 225) if kind != "help_flag" else (242, 186, 54, 235)
    if kind == "help_mine":
        bg = (96, 166, 244, 230)
    d.ellipse([6, 6, 38, 38], fill=bg, outline=(255, 255, 255, 235), width=2)
    if kind == "help_small":
        d.polygon([(22, 14), (30, 22), (28, 22), (28, 30), (16, 30), (16, 22), (14, 22)], fill=(255, 255, 255, 245))
    elif kind in ("help_medium", "help_large"):
        sz = 10 if kind == "help_large" else 8
        d.polygon([(22, 22 - sz), (22 + sz, 22), (22 + sz - 2, 22), (22 + sz - 2, 22 + sz), (22 - sz + 2, 22 + sz), (22 - sz + 2, 22), (22 - sz, 22)], fill=(255, 255, 255, 245))
        if kind == "help_large":
            d.rectangle([20, 22, 24, 30], fill=bg)
    elif kind == "help_mine":
        d.line([(14, 30), (28, 16)], fill=(255, 255, 255, 245), width=3)
        d.arc([16, 11, 33, 28], 210, 350, fill=(255, 255, 255, 245), width=3)
    elif kind == "help_flag":
        d.line([(17, 13), (17, 32)], fill=(255, 255, 255, 245), width=3)
        d.polygon([(18, 13), (31, 18), (18, 23)], fill=(255, 255, 255, 245))
    return img


def build_units_atlas() -> Dict[str, Image.Image]:
    frames: Dict[str, Image.Image] = {}
    for f in range(4):
        frames[f"settler_walk_{f}"] = make_unit("settler", f)
        frames[f"settler_carry_{f}"] = make_unit("carry", f)
        frames[f"swordsman_walk_{f}"] = make_unit("swordsman", f)
        frames[f"archer_walk_{f}"] = make_unit("archer", f)
    for role in ("builder", "woodcutter", "miner", "farmer", "pioneer", "geologist", "swordsman", "archer"):
        for f in range(2):
            frames[f"{role}_work_{f}"] = make_unit(role, f)

    for wkey in (
        "wood", "planks", "stone", "coal", "ironore", "iron", "gold",
        "grain", "flour", "bread", "fish", "meat", "water", "tools", "weapons",
    ):
        frames[f"ware_{wkey}"] = make_ware(wkey)

    for hkey in ("help_small", "help_medium", "help_large", "help_mine", "help_flag", "ping_beacon"):
        frames[hkey] = make_build_help_badge(hkey)

    return frames


# ───────────────────────────────────────────────────────────────────────────
# PACKER & PIXIJS JSON ATLAS EXPORTER
# ───────────────────────────────────────────────────────────────────────────

def pack_and_save(name: str, sprites: Dict[str, Image.Image], max_width: int = 2048) -> Tuple[int, int, int]:
    """Shelf-pack named RGBA sprites into a crisp @2x WebP atlas + PixiJS JSON manifest."""
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pad = 4
    # Sort tallest first for clean shelf packing
    ordered = sorted(sprites.items(), key=lambda kv: (-kv[1].height, kv[0]))

    x, y, row_h = pad, pad, 0
    placements: Dict[str, Tuple[int, int, int, int]] = {}
    sheet_w = 0

    for key, im in ordered:
        w, h = im.size
        if x + w + pad > max_width:
            x = pad
            y += row_h + pad
            row_h = 0
        placements[key] = (x, y, w, h)
        x += w + pad
        row_h = max(row_h, h)
        sheet_w = max(sheet_w, x)

    sheet_h = y + row_h + pad
    # Round up to multiples of 4 for clean GPU texture alignment
    sheet_w = ((sheet_w + 3) // 4) * 4
    sheet_h = ((sheet_h + 3) // 4) * 4

    atlas = Image.new("RGBA", (sheet_w, sheet_h), (0, 0, 0, 0))
    json_frames = {}

    for key, (px, py, w, h) in placements.items():
        atlas.paste(sprites[key], (px, py))
        json_frames[key] = {
            "frame": {"x": px, "y": py, "w": w, "h": h},
            "rotated": False,
            "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": w, "h": h},
            "sourceSize": {"w": w, "h": h},
        }

    webp_name = f"{name}.webp"
    webp_path = OUT_DIR / webp_name
    json_path = OUT_DIR / f"{name}.json"

    atlas.save(webp_path, format="WEBP", quality=90, method=6)
    manifest = {
        "frames": json_frames,
        "meta": {
            "app": "S4WN v3 Isometric Sprite Pipeline",
            "version": "3.0",
            "image": webp_name,
            "format": "RGBA8888",
            "size": {"w": sheet_w, "h": sheet_h},
            "scale": "2",
        },
    }
    json_path.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    return len(sprites), webp_path.stat().st_size, sheet_w * sheet_h


def main() -> None:
    atlases = [
        ("terrain_atlas", build_terrain_atlas()),
        ("nature_atlas", build_nature_atlas()),
        ("buildings_atlas", build_buildings_atlas()),
        ("units_atlas", build_units_atlas()),
    ]
    total_bytes = 0
    total_frames = 0
    for name, sprites in atlases:
        count, size_b, _ = pack_and_save(name, sprites)
        total_bytes += size_b
        total_frames += count
        print(f"  ✓ {name}: {count} frames ({size_b / 1024:.1f} KB)")
    print(f"✅ Generated {len(atlases)} isometric atlases ({total_frames} frames, {total_bytes / 1024:.1f} KB total) in {OUT_DIR}")


if __name__ == "__main__":
    main()
