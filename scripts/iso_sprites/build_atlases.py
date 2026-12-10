#!/usr/bin/env python3
"""
S4WN v3.1 — Lush Painterly 2D Isometric Sprite Atlas Generator

Generates 100% original, Settlers IV-inspired @2x Retina 2:1 isometric sprite
sheets (.webp) and PixiJS v8 JSON atlas manifests under assets/sprites/.

Key visual upgrades:
- Seamless zero-grid terrain diamonds (expanded +3px overlap, zero border lines)
- 6 organic grass variants, 4 forest/mountain variants, 6-frame sparkling water
- Feathered sandy shoreline, 3-frame animated surf foam & forest/scree edge blends
- Layered painterly oak/pine/palm trees (4-frame breeze sway) & biome scatter props
- Distinct 3-faction architectural buildings (Romans, Vikings, Mayans) with
  masonry/timber/tile textures, storytelling props & 8-frame sails / saw / waterwheel
- Upgraded animated decorations (4-frame fountain, glowing lantern, flower garden, monuments)
- Expressive 4-direction (front + back) role-colored settlers (warm untouched skin tones)
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path
from typing import Dict, List, Tuple

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "assets" / "sprites"

# Crisp @2x isometric tile frame (logical 64x32 -> base 128x64, padded to 136x96 for seamless overlap)
FRAME_W = 136
FRAME_H = 96
CENTER_X = FRAME_W // 2  # 68
CENTER_Y = 36
HALF_W = 64
HALF_H = 32

OUTLINE = (44, 31, 22, 228)
SOFT_OUTLINE = (52, 38, 28, 175)
SHADOW = (18, 28, 16, 86)


def clamp(v: float, lo: int = 0, hi: int = 255) -> int:
    return max(lo, min(hi, int(round(v))))


def shade(rgb: Tuple[int, int, int], factor: float, alpha: int = 255) -> Tuple[int, int, int, int]:
    return (
        clamp(rgb[0] * factor),
        clamp(rgb[1] * factor),
        clamp(rgb[2] * factor),
        alpha,
    )


def mix_rgb(a: Tuple[int, int, int], b: Tuple[int, int, int], t: float) -> Tuple[int, int, int]:
    return (
        clamp(a[0] + (b[0] - a[0]) * t),
        clamp(a[1] + (b[1] - a[1]) * t),
        clamp(a[2] + (b[2] - a[2]) * t),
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
    timber_frame: bool = False,
    stone_courses: bool = False,
    log_beams: bool = False,
) -> None:
    """Draw a textured 2:1 isometric prism with sunlit left wall & cool-shaded right wall."""
    top = (cx, base_y - ry)
    right = (cx + rx, base_y)
    bot = (cx, base_y + ry)
    left = (cx - rx, base_y)

    t_top = (top[0], top[1] - h)
    t_right = (right[0], right[1] - h)
    t_bot = (bot[0], bot[1] - h)
    t_left = (left[0], left[1] - h)

    # Left face (warm sunlit) & Right face (cool shaded)
    draw.polygon([t_left, t_bot, bot, left], fill=(*left_rgb, 255), outline=outline)
    draw.polygon([t_bot, t_right, right, bot], fill=(*right_rgb, 255), outline=outline)
    draw.polygon([t_top, t_right, t_bot, t_left], fill=(*top_rgb, 255), outline=outline)

    # Subtle stone foundation plinth at base of walls
    plinth_h = min(6, max(3, h // 6))
    draw.polygon(
        [(left[0], left[1] - plinth_h), (bot[0], bot[1] - plinth_h), bot, left],
        fill=shade(left_rgb, 0.72),
    )
    draw.polygon(
        [(bot[0], bot[1] - plinth_h), (right[0], right[1] - plinth_h), right, bot],
        fill=shade(right_rgb, 0.72),
    )

    if stone_courses and h >= 14:
        step = max(6, h // 5)
        for dy in range(step, h - 2, step):
            draw.line([(left[0] + 1, left[1] - dy), (bot[0] - 1, bot[1] - dy)], fill=shade(left_rgb, 0.80, 140), width=1)
            draw.line([(bot[0] + 1, bot[1] - dy), (right[0] - 1, right[1] - dy)], fill=shade(right_rgb, 0.76, 140), width=1)

    if log_beams and h >= 12:
        for dy in range(5, h - 2, 5):
            draw.line([(left[0] + 1, left[1] - dy), (bot[0] - 1, bot[1] - dy)], fill=shade(left_rgb, 0.68, 170), width=2)
            draw.line([(bot[0] + 1, bot[1] - dy), (right[0] - 1, right[1] - dy)], fill=shade(right_rgb, 0.64, 170), width=2)

    if timber_frame and h >= 18:
        beam = (98, 66, 40, 225)
        # Corner & mid-wall timber posts + horizontal tie beam
        mid_l = ((left[0] + bot[0]) // 2, (left[1] + bot[1]) // 2)
        mid_r = ((bot[0] + right[0]) // 2, (bot[1] + right[1]) // 2)
        draw.line([(mid_l[0], mid_l[1] - 2), (mid_l[0], mid_l[1] - h + 1)], fill=beam, width=2)
        draw.line([(mid_r[0], mid_r[1] - 2), (mid_r[0], mid_r[1] - h + 1)], fill=beam, width=2)
        draw.line([(left[0] + 1, left[1] - h // 2), (bot[0] - 1, bot[1] - h // 2)], fill=beam, width=2)
        draw.line([(bot[0] + 1, bot[1] - h // 2), (right[0] - 1, right[1] - h // 2)], fill=beam, width=2)

    # Re-stroke crisp outer edges
    draw.line([t_left, left, bot, right, t_right], fill=outline, width=2)
    draw.line([t_bot, bot], fill=shade(right_rgb, 0.55, 190), width=1)


def draw_pitched_roof(
    draw: ImageDraw.ImageDraw,
    cx: int,
    wall_top_y: int,
    rx: int,
    ry: int,
    ridge_h: int,
    roof_rgb: Tuple[int, int, int],
    gable_rgb: Tuple[int, int, int],
    overhang: int = 6,
    style: str = "romans",
) -> None:
    """Draw a rich painterly pitched isometric roof with under-eave shadow, tiles/shingles & ridge cap."""
    ox = rx + overhang
    oy = ry + overhang // 2
    n_eave = (cx, wall_top_y - oy)
    e_eave = (cx + ox, wall_top_y)
    s_eave = (cx, wall_top_y + oy)
    w_eave = (cx - ox, wall_top_y)

    ridge_nw = (cx - ox // 2 + 2, wall_top_y - oy // 2 - ridge_h)
    ridge_se = (cx + ox // 2 - 2, wall_top_y + oy // 2 - ridge_h)

    # Soft cast eave shadow right beneath overhang
    draw.line([(w_eave[0] + 3, w_eave[1] + 3), (s_eave[0], s_eave[1] + 3), (e_eave[0] - 3, e_eave[1] + 3)], fill=(22, 18, 14, 120), width=4)

    # Back-right / NE slope
    draw.polygon([ridge_nw, n_eave, e_eave, ridge_se], fill=shade(roof_rgb, 0.78), outline=OUTLINE)
    # Front-left / SW slope (warm sunlit)
    draw.polygon([ridge_nw, ridge_se, s_eave, w_eave], fill=shade(roof_rgb, 1.09), outline=OUTLINE)
    # Front-SE gable triangle
    draw.polygon([ridge_se, e_eave, s_eave], fill=shade(gable_rgb, 0.84), outline=OUTLINE)

    # Horizontal shingle/tile courses
    rows = 5
    for k in range(1, rows):
        t = k / float(rows)
        p1 = (int(ridge_nw[0] + (w_eave[0] - ridge_nw[0]) * t), int(ridge_nw[1] + (w_eave[1] - ridge_nw[1]) * t))
        p2 = (int(ridge_se[0] + (s_eave[0] - ridge_se[0]) * t), int(ridge_se[1] + (s_eave[1] - ridge_se[1]) * t))
        draw.line([p1, p2], fill=shade(roof_rgb, 0.72, 160), width=2)
        draw.line([(p1[0], p1[1] - 1), (p2[0], p2[1] - 1)], fill=shade(roof_rgb, 1.24, 90), width=1)

    # Vertical terracotta rib lines for Roman roofs
    if style == "romans":
        for k in range(1, 5):
            t = k / 5.0
            rt = (int(ridge_nw[0] + (ridge_se[0] - ridge_nw[0]) * t), int(ridge_nw[1] + (ridge_se[1] - ridge_nw[1]) * t))
            ev = (int(w_eave[0] + (s_eave[0] - w_eave[0]) * t), int(w_eave[1] + (s_eave[1] - w_eave[1]) * t))
            draw.line([rt, ev], fill=shade(roof_rgb, 0.68, 120), width=1)

    # Highlighted ridge cap
    draw.line([ridge_nw, ridge_se], fill=shade(roof_rgb, 1.28), width=4)
    draw.line([ridge_nw, ridge_se], fill=OUTLINE, width=1)

    if style == "vikings":
        # Crossed Viking carved dragon-head gable horns + round shield under gable!
        draw.line([(ridge_se[0] - 5, ridge_se[1] - 11), (ridge_se[0] + 6, ridge_se[1] + 5)], fill=(122, 82, 46, 255), width=3)
        draw.line([(ridge_se[0] + 6, ridge_se[1] - 11), (ridge_se[0] - 5, ridge_se[1] + 5)], fill=(122, 82, 46, 255), width=3)
        gx, gy = (e_eave[0] + s_eave[0]) // 2, (e_eave[1] + s_eave[1]) // 2 - 4
        draw.ellipse([gx - 5, gy - 5, gx + 5, gy + 5], fill=(62, 134, 214, 255), outline=OUTLINE)
        draw.ellipse([gx - 2, gy - 2, gx + 2, gy + 2], fill=(232, 196, 78, 255))


def draw_door_and_windows(
    draw: ImageDraw.ImageDraw,
    cx: int,
    base_y: int,
    rx: int,
    ry: int,
    wall_h: int,
    wood_rgb: Tuple[int, int, int] = (96, 60, 34),
    lit_window: bool = True,
    flowerbox: bool = False,
) -> None:
    """Draw arched wooden doorway on sunlit left wall + shuttered warm window on right wall."""
    dx = cx - rx // 2
    dy = base_y + ry // 2
    dw, dh = max(9, rx // 4), min(wall_h - 6, 21)
    door_pts = [
        (dx - dw // 2, dy - dw // 4),
        (dx + dw // 2, dy + dw // 4),
        (dx + dw // 2, dy + dw // 4 - dh),
        (dx - dw // 2, dy - dw // 4 - dh),
    ]
    # Stone/timber lintel frame
    draw.polygon(door_pts, fill=(*wood_rgb, 255), outline=OUTLINE)
    # Iron door handle dot
    draw.ellipse([dx + 1, dy - dh // 2 - 1, dx + 4, dy - dh // 2 + 2], fill=(224, 192, 88, 255))

    # Shuttered glowing window on right wall
    wx = cx + rx // 2
    wy = base_y + ry // 2 - wall_h // 2
    win_fill = (255, 226, 136, 255) if lit_window else (66, 86, 108, 255)
    win_pts = [(wx - 6, wy + 3), (wx + 6, wy - 3), (wx + 6, wy - 14), (wx - 6, wy - 8)]
    draw.polygon(win_pts, fill=win_fill, outline=OUTLINE)
    # Mullion cross
    draw.line([(wx, wy), (wx, wy - 11)], fill=OUTLINE, width=1)
    draw.line([(wx - 6, wy - 2), (wx + 6, wy - 8)], fill=OUTLINE, width=1)

    if flowerbox:
        draw.line([(wx - 7, wy + 4), (wx + 7, wy - 2)], fill=(122, 78, 42, 255), width=4)
        for ox, oy, col in [(-4, 1, (238, 86, 86)), (0, -1, (250, 216, 78)), (4, -3, (238, 118, 174))]:
            draw.ellipse([wx + ox - 2, wy + oy - 2, wx + ox + 2, wy + oy + 2], fill=(*col, 255))


# ───────────────────────────────────────────────────────────────────────────
# 1. SEAMLESS ZERO-GRID TERRAIN, ANIMATED WATER & SHORELINE BLEND ATLAS
# ───────────────────────────────────────────────────────────────────────────

def make_seamless_terrain_tile(
    base_rgb: Tuple[int, int, int],
    hi_rgb: Tuple[int, int, int],
    lo_rgb: Tuple[int, int, int],
    skirt_rgb: Tuple[int, int, int],
    seed: int,
    kind: str,
    anim_frame: int = 0,
    with_skirt: bool = False,
) -> Image.Image:
    """Generate a seamless zero-grid-line isometric diamond (expanded +3px to prevent WebGL seams)."""
    img = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = random.Random(seed)

    # Expand diamond slightly outward (+3px X, +2px Y) so neighboring flat tiles overlap seamlessly!
    exp_pts = diamond_pts(CENTER_X, CENTER_Y, HALF_W + 3, HALF_H + 2)
    exact_pts = diamond_pts(CENTER_X, CENTER_Y, HALF_W, HALF_H)

    if with_skirt:
        skirt_h = 24
        left_skirt = [exact_pts[3], exact_pts[2], (exact_pts[2][0], exact_pts[2][1] + skirt_h), (exact_pts[3][0], exact_pts[3][1] + skirt_h)]
        right_skirt = [exact_pts[2], exact_pts[1], (exact_pts[1][0], exact_pts[1][1] + skirt_h), (exact_pts[2][0], exact_pts[2][1] + skirt_h)]
        draw.polygon(left_skirt, fill=shade(skirt_rgb, 0.96))
        draw.polygon(right_skirt, fill=shade(skirt_rgb, 0.74))
        # Subtle cliff striations
        for sy in range(5, skirt_h - 3, 6):
            draw.line(
                [(exact_pts[3][0] + 4, exact_pts[3][1] + sy), (exact_pts[2][0] - 2, exact_pts[2][1] + sy)],
                fill=shade(skirt_rgb, 0.78, 120),
                width=2,
            )

    # Opaque seamless base diamond (NO dark border lines!)
    draw.polygon(exp_pts, fill=(*base_rgb, 255))

    mask = Image.new("L", (FRAME_W, FRAME_H), 0)
    ImageDraw.Draw(mask).polygon(exp_pts, fill=255)

    detail = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    dd = ImageDraw.Draw(detail)

    if kind in ("grass", "forest", "swamp"):
        # Soft painterly meadow mottling (blurs softly so transitions feel organic)
        for _ in range(22):
            px = rng.randint(10, FRAME_W - 10)
            py = rng.randint(6, CENTER_Y + HALF_H - 4)
            rx = rng.randint(8, 22)
            ry = max(4, rx // 2)
            col = hi_rgb if rng.random() > 0.45 else lo_rgb
            dd.ellipse([px - rx, py - ry, px + rx, py + ry], fill=(*col, 54))
        detail = detail.filter(ImageFilter.GaussianBlur(radius=1.5))
        dd = ImageDraw.Draw(detail)

        # Crisp fine sunlit grass blades & clover specks
        blade_count = 24 if kind == "grass" else 16
        for _ in range(blade_count):
            px = rng.randint(18, FRAME_W - 18)
            py = rng.randint(12, CENTER_Y + HALF_H - 10)
            bcol = hi_rgb if rng.random() > 0.35 else lo_rgb
            dd.line([(px, py), (px + rng.randint(-2, 2), py - rng.randint(3, 6))], fill=(*bcol, 130), width=2)

        if kind == "grass" and (seed % 6 in (1, 4)):
            # Delicate meadow clover & daisy clusters
            for _ in range(5):
                px = rng.randint(30, FRAME_W - 30)
                py = rng.randint(18, CENTER_Y + HALF_H - 14)
                fcol = rng.choice([(252, 228, 118, 210), (248, 248, 240, 200), (242, 166, 178, 185)])
                dd.ellipse([px - 2, py - 2, px + 2, py + 2], fill=fcol)
        if kind == "forest":
            # Fallen pine needles & soft mossy spots
            for _ in range(10):
                px = rng.randint(24, FRAME_W - 24)
                py = rng.randint(14, CENTER_Y + HALF_H - 12)
                dd.ellipse([px - 6, py - 3, px + 6, py + 3], fill=(92, 138, 58, 70))
        if kind == "swamp":
            for _ in range(5):
                px = rng.randint(28, FRAME_W - 28)
                py = rng.randint(16, CENTER_Y + HALF_H - 12)
                dd.ellipse([px - 12, py - 6, px + 12, py + 6], fill=(54, 82, 58, 140))

    elif kind == "desert":
        for i in range(5):
            y_off = 10 + i * 11
            dd.arc([12, y_off, FRAME_W - 12, y_off + 20], 10, 170, fill=(*lo_rgb, 80), width=3)
            dd.arc([16, y_off - 2, FRAME_W - 16, y_off + 18], 10, 170, fill=(*hi_rgb, 100), width=2)

    elif kind in ("mountain", "snow"):
        for _ in range(14):
            px = rng.randint(18, FRAME_W - 18)
            py = rng.randint(12, CENTER_Y + HALF_H - 8)
            sz = rng.randint(8, 17)
            dd.polygon([(px, py - sz // 2), (px + sz, py + 3), (px - sz // 2, py + 5)], fill=(*hi_rgb, 115))
            dd.polygon([(px, py - sz // 2), (px + sz, py + 3), (px + 2, py + 6)], fill=(*lo_rgb, 125))

    elif kind in ("water", "deep_water"):
        phase = anim_frame * (math.pi / 3.0)
        # Soft turquoise depth bands
        for row in range(6):
            wy = 10 + row * 9
            shift = int(math.sin(phase + row * 0.95) * 9)
            for col_i in range(3):
                wx = 26 + col_i * 32 + shift
                dd.arc([wx - 13, wy - 4, wx + 13, wy + 5], 18, 162, fill=(*hi_rgb, 155), width=2)
        # Twinkling sunlit water sparkles
        for sp_i in range(4):
            sx = 34 + ((sp_i * 29 + anim_frame * 17) % 68)
            sy = 18 + ((sp_i * 19 + anim_frame * 7) % 34)
            dd.ellipse([sx - 2, sy - 1, sx + 2, sy + 1], fill=(242, 252, 255, 195))

    clipped = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    clipped.paste(detail, (0, 0), mask)
    return Image.alpha_composite(img, clipped)


def make_edge_blend(side: str, color: Tuple[int, int, int], width_px: int = 16, foam_frame: int = -1) -> Image.Image:
    """Generate a soft feathered edge transition overlay along one side (n/e/s/w) of a diamond."""
    img = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pts = diamond_pts(CENTER_X, CENTER_Y, HALF_W + 3, HALF_H + 2)
    # Exact isometric neighbor edge mapping for tileToIso(tx, ty):
    # n (ty-1) = top-right (pts[0]->pts[1]), e (tx+1) = bot-right (pts[1]->pts[2]),
    # s (ty+1) = bot-left  (pts[2]->pts[3]), w (tx-1) = top-left  (pts[3]->pts[0])
    edges = {
        "n": (pts[0], pts[1]),
        "e": (pts[1], pts[2]),
        "s": (pts[2], pts[3]),
        "w": (pts[3], pts[0]),
    }
    p1, p2 = edges[side]
    mx = (p1[0] + p2[0]) * 0.5
    my = (p1[1] + p2[1]) * 0.5
    # Inward normal toward diamond center
    nx = CENTER_X - mx
    ny = CENTER_Y - my
    nlen = max(1.0, math.hypot(nx, ny))
    nx /= nlen
    ny /= nlen

    if foam_frame >= 0:
        # Organic scalloped bubbly surf foam gently pulsing inward along the shoreline
        wave_push = (2.5, 5.0, 7.2)[foam_frame % 3]
        foam_alpha = (210, 185, 140)[foam_frame % 3]
        for i in range(9):
            t = (i + 0.5) / 9.0
            bx = p1[0] + (p2[0] - p1[0]) * t
            by = p1[1] + (p2[1] - p1[1]) * t
            scallop = math.sin(t * math.pi * 3.0 + foam_frame * 1.1) * 2.2
            cx = bx + nx * (wave_push + scallop)
            cy = by + ny * (wave_push + scallop)
            rx = 5.5 + (i % 2) * 1.5
            ry = 3.0 + (i % 2) * 0.8
            draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(238, 250, 255, foam_alpha))
            # Soft turquoise inner ripple behind the foam
            cx2 = bx + nx * (wave_push + 5.5 + scallop)
            cy2 = by + ny * (wave_push + 5.5 + scallop)
            draw.ellipse([cx2 - rx * 0.8, cy2 - ry * 0.8, cx2 + rx * 0.8, cy2 + ry * 0.8], fill=(168, 232, 248, 95))
        img = img.filter(ImageFilter.GaussianBlur(radius=1.2))
    else:
        # Soft wavy feathered biome / beach cove blend strictly clipped inside the diamond
        for i in range(11):
            t = i / 10.0
            bx = p1[0] + (p2[0] - p1[0]) * t
            by = p1[1] + (p2[1] - p1[1]) * t
            wobble = math.sin(t * math.pi * 2.5 + len(side)) * 2.5
            rad = width_px * (0.55 + 0.14 * math.sin(t * math.pi))
            cx = bx + nx * (rad * 0.32 + wobble * 0.4)
            cy = by + ny * (rad * 0.32 + wobble * 0.4)
            draw.ellipse([cx - rad, cy - rad * 0.58, cx + rad, cy + rad * 0.58], fill=(*color, 215))
        img = img.filter(ImageFilter.GaussianBlur(radius=3.8))

    mask = Image.new("L", (FRAME_W, FRAME_H), 0)
    ImageDraw.Draw(mask).polygon(pts, fill=255)
    # Clip strictly inside diamond while preserving feathered alpha
    r_ch, g_ch, b_ch, a_ch = img.split()
    clipped_a = Image.new("L", (FRAME_W, FRAME_H), 0)
    clipped_a.paste(a_ch, (0, 0), mask)
    return Image.merge("RGBA", (r_ch, g_ch, b_ch, clipped_a))


def make_road_tile(stone: bool) -> Image.Image:
    img = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = random.Random(77 if stone else 33)
    if stone:
        # Soft sandy mortar bed + cobblestone stones
        pts = diamond_pts(CENTER_X, CENTER_Y, HALF_W - 10, HALF_H - 5)
        draw.polygon(pts, fill=(146, 138, 124, 200))
        img = img.filter(ImageFilter.GaussianBlur(radius=1.5))
        draw = ImageDraw.Draw(img)
        for _ in range(30):
            px = rng.randint(24, FRAME_W - 24)
            py = rng.randint(14, CENTER_Y + HALF_H - 12)
            if abs(px - CENTER_X) / (HALF_W - 11) + abs(py - CENTER_Y) / (HALF_H - 6) < 0.94:
                rx = rng.randint(4, 7)
                ry = rng.randint(2, 4)
                c = rng.choice([(182, 174, 158, 238), (150, 144, 132, 238), (168, 160, 146, 238)])
                draw.ellipse([px - rx, py - ry, px + rx, py + ry], fill=c, outline=(96, 90, 78, 170))
    else:
        draw.ellipse([CENTER_X - 36, CENTER_Y - 17, CENTER_X + 36, CENTER_Y + 17], fill=(162, 134, 92, 125))
        draw.ellipse([CENTER_X - 24, CENTER_Y - 11, CENTER_X + 24, CENTER_Y + 11], fill=(180, 148, 102, 165))
        img = img.filter(ImageFilter.GaussianBlur(radius=2.5))
    return img


def build_terrain_atlas() -> Dict[str, Image.Image]:
    frames: Dict[str, Image.Image] = {}
    grass_tints = [
        ((118, 168, 70), (152, 198, 88), (92, 140, 52)),
        ((122, 172, 72), (158, 202, 92), (96, 144, 54)),
        ((114, 164, 68), (146, 192, 84), (88, 134, 50)),
        ((124, 170, 74), (160, 200, 96), (98, 142, 56)),
        ((116, 166, 70), (150, 196, 86), (90, 138, 52)),
        ((120, 169, 71), (154, 198, 90), (94, 140, 53)),
    ]
    for v, (b, hi, lo) in enumerate(grass_tints):
        frames[f"grass_{v}"] = make_seamless_terrain_tile(b, hi, lo, (116, 92, 62), 100 + v, "grass", with_skirt=False)
    for v in range(4):
        frames[f"forest_{v}"] = make_seamless_terrain_tile((86, 134, 56), (114, 162, 72), (62, 104, 42), (92, 74, 48), 200 + v, "forest", with_skirt=False)
        frames[f"mountain_{v}"] = make_seamless_terrain_tile((138, 134, 126), (174, 170, 160), (96, 92, 86), (104, 100, 94), 300 + v, "mountain", with_skirt=True)
    for v in range(3):
        frames[f"desert_{v}"] = make_seamless_terrain_tile((216, 190, 134), (236, 214, 160), (182, 152, 98), (164, 134, 84), 400 + v, "desert", with_skirt=False)
        frames[f"snow_{v}"] = make_seamless_terrain_tile((220, 232, 242), (244, 250, 255), (178, 198, 218), (142, 158, 176), 500 + v, "snow", with_skirt=True)
        frames[f"swamp_{v}"] = make_seamless_terrain_tile((88, 110, 68), (112, 132, 84), (62, 80, 48), (74, 66, 48), 600 + v, "swamp", with_skirt=False)

    for f in range(6):
        frames[f"water_{f}"] = make_seamless_terrain_tile((58, 160, 202), (128, 216, 240), (38, 124, 168), (38, 112, 148), 700, "water", f, with_skirt=False)
        frames[f"deep_water_{f}"] = make_seamless_terrain_tile((34, 108, 158), (80, 164, 210), (20, 74, 122), (20, 66, 108), 800, "deep_water", f, with_skirt=False)

    # Feathered shoreline sand, animated scalloped surf foam, shallow-to-deep blend, and forest/scree blends
    for side in ("n", "e", "s", "w"):
        frames[f"shore_sand_{side}"] = make_edge_blend(side, (224, 202, 144), width_px=20)
        frames[f"forest_edge_{side}"] = make_edge_blend(side, (84, 132, 54), width_px=17)
        frames[f"scree_edge_{side}"] = make_edge_blend(side, (132, 128, 118), width_px=16)
        frames[f"deep_edge_{side}"] = make_edge_blend(side, (54, 152, 196), width_px=18)
        for ff in range(3):
            frames[f"shore_foam_{side}_{ff}"] = make_edge_blend(side, (240, 252, 255), foam_frame=ff)

    frames["road_dirt"] = make_road_tile(False)
    frames["road_stone"] = make_road_tile(True)
    return frames


# ───────────────────────────────────────────────────────────────────────────
# 2. LUSH PAINTERLY NATURE, SCATTER PROPS & WILDLIFE ATLAS
# ───────────────────────────────────────────────────────────────────────────

def make_tree(kind: str, sway_frame: int) -> Image.Image:
    w, h = 124, 152
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, base_y = w // 2, h - 20
    sway = (-3, -1, 2, 0)[sway_frame % 4]

    # Soft diffused canopy shadow on meadow
    draw.ellipse([cx - 36, base_y - 13, cx + 36, base_y + 13], fill=(16, 28, 14, 78))

    if kind == "oak":
        # Gnarled bark trunk with root flares
        draw.polygon(
            [(cx - 10, base_y + 2), (cx + 10, base_y + 2), (cx + 5 + sway // 2, base_y - 44), (cx - 5 + sway // 2, base_y - 44)],
            fill=(104, 68, 38, 255),
            outline=OUTLINE,
        )
        draw.line([(cx - 3, base_y - 4), (cx - 2 + sway // 2, base_y - 40)], fill=(134, 92, 54, 210), width=3)
        # Painterly multi-tier leaf boughs (deep shadow base -> rich mid -> warm sunlit crown)
        clusters = [
            (cx - 24 + sway, base_y - 52, 22, (46, 98, 36)),
            (cx + 24 + sway, base_y - 50, 22, (38, 84, 32)),
            (cx + sway, base_y - 62, 29, (58, 122, 44)),
            (cx - 18 + sway, base_y - 72, 22, (74, 146, 52)),
            (cx + 16 + sway, base_y - 68, 20, (62, 128, 46)),
            (cx - 6 + sway, base_y - 84, 22, (98, 168, 60)),
            (cx + 8 + sway, base_y - 80, 17, (84, 152, 54)),
            (cx - 10 + sway, base_y - 94, 15, (132, 198, 76)),
            (cx + 2 + sway, base_y - 92, 12, (148, 210, 86)),
        ]
        for bx, by, r, col in clusters:
            draw.ellipse([bx - r, by - r, bx + r, by + r], fill=(*col, 255), outline=(32, 66, 24, 165))
        # Sunlit leaf highlight flecks
        for ox, oy in [(-14, -92), (-4, -84), (-20, -70), (4, -88), (-8, -98)]:
            draw.ellipse([cx + ox + sway - 4, base_y + oy - 3, cx + ox + sway + 4, base_y + oy + 3], fill=(176, 226, 102, 180))

    elif kind == "pine":
        draw.rectangle([cx - 6, base_y - 28, cx + 6, base_y + 1], fill=(94, 62, 36, 255), outline=OUTLINE)
        tiers = [
            (base_y - 22, 38, 34, (36, 84, 48)),
            (base_y - 46, 32, 32, (46, 104, 58)),
            (base_y - 70, 24, 30, (60, 126, 68)),
            (base_y - 92, 16, 26, (82, 154, 82)),
        ]
        for ty, rx, th, col in tiers:
            tip_x = cx + sway
            draw.polygon([(tip_x, ty - th), (cx + rx + sway // 2, ty), (cx - rx + sway // 2, ty)], fill=(*col, 255), outline=(26, 56, 32, 190))
            draw.polygon([(tip_x, ty - th + 2), (cx + sway // 2, ty - 2), (cx - rx + 4 + sway // 2, ty - 2)], fill=shade(col, 1.22, 155))
            # Soft scalloped needle edge tufts
            for bx in range(-rx + 8, rx - 4, 12):
                draw.ellipse([cx + bx + sway // 2 - 5, ty - 5, cx + bx + sway // 2 + 5, ty + 3], fill=shade(col, 0.88))

    elif kind == "palm":
        for s in range(7):
            t = s / 6.0
            px = int(cx + math.sin(t * 1.45) * 14 + sway * t)
            py = int(base_y - s * 13)
            r = int(8 - t * 2.5)
            draw.ellipse([px - r, py - 5, px + r, py + 5], fill=(144, 104, 64, 255), outline=OUTLINE)
        top_x = cx + 14 + sway
        top_y = base_y - 82
        # Coconuts
        for ox, oy in [(-4, 4), (4, 5), (0, 8)]:
            draw.ellipse([top_x + ox - 3, top_y + oy - 3, top_x + ox + 3, top_y + oy + 3], fill=(116, 76, 40, 255), outline=OUTLINE)
        fronds = [(-38, -6), (-30, 16), (34, -10), (34, 14), (-6, -24), (10, 22), (-22, -20), (22, -22)]
        for fx, fy in fronds:
            draw.polygon(
                [(top_x, top_y), (top_x + fx // 2, top_y + fy // 2 - 7), (top_x + fx, top_y + fy), (top_x + fx // 2, top_y + fy // 2 + 4)],
                fill=(96, 168, 56, 255),
                outline=(38, 76, 26, 185),
            )
    return img


def make_scatter_prop(kind: str, frame: int = 0) -> Image.Image:
    w, h = 64, 64
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, by = 32, 46
    sway = -2 if frame == 0 else 2

    if kind == "tuft_flowers":
        d.ellipse([cx - 14, by - 5, cx + 14, by + 5], fill=(64, 118, 42, 130))
        for ox, oy, col in [(-9, -4, (248, 224, 92)), (-2, 2, (250, 248, 238)), (6, -5, (242, 118, 126)), (10, 1, (192, 144, 244)), (1, -7, (252, 212, 74))]:
            d.line([(cx + ox, by + oy + 4), (cx + ox + sway // 2, by + oy - 4)], fill=(78, 142, 48, 235), width=2)
            d.ellipse([cx + ox + sway // 2 - 3, by + oy - 7, cx + ox + sway // 2 + 3, by + oy - 1], fill=(*col, 245))
    elif kind == "tuft_fern":
        for ang in (-0.9, -0.4, 0.1, 0.55, 1.0):
            ex = int(cx + math.sin(ang) * 16 + sway)
            ey = int(by - math.cos(ang) * 14)
            d.line([(cx, by), (ex, ey)], fill=(66, 136, 46, 235), width=3)
            d.ellipse([ex - 3, ey - 3, ex + 3, ey + 3], fill=(96, 168, 60, 230))
    elif kind == "shore_reeds":
        for ox, ht in [(-9, 22), (-3, 28), (3, 25), (9, 19)]:
            d.line([(cx + ox, by + 2), (cx + ox + sway, by - ht)], fill=(96, 148, 56, 240), width=2)
            d.ellipse([cx + ox + sway - 2, by - ht - 3, cx + ox + sway + 2, by - ht + 4], fill=(122, 82, 46, 245))
    elif kind == "meadow_bush":
        d.ellipse([cx - 18, by - 6, cx + 18, by + 7], fill=SHADOW)
        for ox, oy, r, col in [(-10, -8, 11, (54, 112, 42)), (10, -7, 10, (46, 98, 38)), (0, -13, 13, (74, 144, 52)), (-3, -17, 8, (108, 174, 66))]:
            d.ellipse([cx + ox - r, by + oy - r, cx + ox + r, by + oy + r], fill=(*col, 255), outline=(34, 68, 26, 175))
        # Red berries
        for ox, oy in [(-6, -12), (5, -10), (0, -16)]:
            d.ellipse([cx + ox - 2, by + oy - 2, cx + ox + 2, by + oy + 2], fill=(224, 68, 64, 245))
    elif kind == "mossy_stones":
        d.ellipse([cx - 16, by - 5, cx + 16, by + 6], fill=SHADOW)
        d.polygon([(cx - 14, by + 1), (cx - 8, by - 10), (cx + 4, by - 8), (cx + 8, by + 2)], fill=(144, 142, 136, 255), outline=SOFT_OUTLINE)
        d.polygon([(cx + 2, by + 3), (cx + 7, by - 5), (cx + 15, by - 2), (cx + 14, by + 4)], fill=(124, 122, 118, 255), outline=SOFT_OUTLINE)
        d.ellipse([cx - 10, by - 10, cx, by - 4], fill=(92, 148, 56, 210))
    elif kind == "fallen_log":
        d.ellipse([cx - 20, by - 4, cx + 20, by + 7], fill=SHADOW)
        d.polygon([(cx - 18, by - 2), (cx + 14, by - 10), (cx + 18, by - 2), (cx - 14, by + 6)], fill=(116, 78, 46, 255), outline=OUTLINE)
        d.ellipse([cx + 11, by - 10, cx + 19, by - 1], fill=(208, 174, 124, 255), outline=OUTLINE)
        d.ellipse([cx - 8, by - 6, cx + 2, by], fill=(88, 146, 52, 215))
    return img


def make_wheat_stage(stage: int) -> Image.Image:
    w, h = FRAME_W, FRAME_H
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pts = diamond_pts(CENTER_X, CENTER_Y, HALF_W - 8, HALF_H - 4)
    draw.polygon(pts, fill=(134, 96, 58, 220), outline=(92, 64, 38, 165))
    rng = random.Random(900 + stage)
    stalk_h = (6, 13, 21, 28)[stage]
    col = [(114, 176, 68), (154, 194, 66), (222, 192, 68), (246, 208, 72)][stage]
    for _ in range(44):
        px = rng.randint(22, FRAME_W - 22)
        py = rng.randint(CENTER_Y - 22, CENTER_Y + 20)
        if abs(px - CENTER_X) / (HALF_W - 11) + abs(py - CENTER_Y) / (HALF_H - 6) < 0.9:
            lean = 4 if stage == 3 else 2
            draw.line([(px, py), (px + lean, py - stalk_h)], fill=(*col, 245), width=2)
            if stage >= 2:
                draw.ellipse([px + lean - 2, py - stalk_h - 4, px + lean + 3, py - stalk_h + 1], fill=shade(col, 1.14))
    return img


def make_wildlife(kind: str, frame: int) -> Image.Image:
    w, h = 48, 48
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = 24, 34
    bob = -2 if frame == 1 else 0
    if kind == "deer":
        draw.ellipse([cx - 12, cy - 3, cx + 12, cy + 5], fill=SHADOW)
        step = 3 if frame == 1 else -2
        draw.line([(cx - 6, cy - 8), (cx - 6 + step, cy + 1)], fill=(122, 78, 44, 255), width=2)
        draw.line([(cx + 5, cy - 8), (cx + 5 - step, cy + 1)], fill=(122, 78, 44, 255), width=2)
        draw.ellipse([cx - 10, cy - 17 + bob, cx + 9, cy - 6 + bob], fill=(172, 116, 64, 255), outline=OUTLINE)
        draw.ellipse([cx + 5, cy - 25 + bob, cx + 14, cy - 15 + bob], fill=(186, 128, 74, 255), outline=OUTLINE)
        draw.line([(cx + 9, cy - 24 + bob), (cx + 12, cy - 32 + bob)], fill=(96, 68, 44, 255), width=2)
    elif kind == "sheep":
        draw.ellipse([cx - 10, cy - 3, cx + 10, cy + 4], fill=SHADOW)
        draw.ellipse([cx - 9, cy - 15 + bob, cx + 8, cy - 3 + bob], fill=(246, 242, 232, 255), outline=(120, 114, 104, 210))
        draw.ellipse([cx + 4, cy - 14 + bob, cx + 12, cy - 7 + bob], fill=(64, 58, 54, 255))
    elif kind == "bird":
        wing = -7 if frame == 0 else 6
        draw.polygon([(cx - 12, cy - 16 + wing), (cx, cy - 14), (cx - 3, cy - 10)], fill=(246, 248, 252, 240), outline=(92, 102, 118, 195))
        draw.polygon([(cx + 12, cy - 16 + wing), (cx, cy - 14), (cx + 3, cy - 10)], fill=(232, 238, 246, 240), outline=(92, 102, 118, 195))
    elif kind == "butterfly":
        spread = 7 if frame == 0 else 3
        draw.ellipse([cx - spread - 2, cy - 20, cx, cy - 12], fill=(252, 206, 78, 240), outline=(168, 102, 24, 215))
        draw.ellipse([cx, cy - 20, cx + spread + 2, cy - 12], fill=(252, 184, 58, 240), outline=(168, 102, 24, 215))
    return img


def make_signpost(color: Tuple[int, int, int], empty: bool = False) -> Image.Image:
    w, h = 44, 56
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, by = 22, 46
    draw.ellipse([cx - 9, by - 4, cx + 9, by + 4], fill=SHADOW)
    draw.rectangle([cx - 2, by - 28, cx + 2, by], fill=(116, 78, 44, 255), outline=OUTLINE)
    if empty:
        draw.line([(cx - 8, by - 26), (cx + 8, by - 14)], fill=(192, 68, 56, 255), width=3)
        draw.line([(cx + 8, by - 26), (cx - 8, by - 14)], fill=(192, 68, 56, 255), width=3)
    else:
        draw.rectangle([cx - 11, by - 34, cx + 11, by - 18], fill=(240, 226, 194, 255), outline=OUTLINE)
        draw.ellipse([cx - 6, by - 31, cx + 6, by - 21], fill=(*color, 255), outline=OUTLINE)
    return img


def build_nature_atlas() -> Dict[str, Image.Image]:
    frames: Dict[str, Image.Image] = {}
    for kind in ("oak", "pine", "palm"):
        for f in range(4):
            frames[f"{kind}_{f}"] = make_tree(kind, f)

    for skind in ("tuft_flowers", "tuft_fern", "shore_reeds"):
        for f in range(2):
            frames[f"{skind}_{f}"] = make_scatter_prop(skind, f)
    frames["meadow_bush"] = make_scatter_prop("meadow_bush")
    frames["mossy_stones"] = make_scatter_prop("mossy_stones")
    frames["fallen_log"] = make_scatter_prop("fallen_log")

    sap = Image.new("RGBA", (64, 72), (0, 0, 0, 0))
    d = ImageDraw.Draw(sap)
    d.ellipse([22, 54, 42, 62], fill=SHADOW)
    d.rectangle([30, 38, 34, 58], fill=(104, 72, 42, 255), outline=OUTLINE)
    d.ellipse([18, 22, 46, 44], fill=(104, 178, 68, 255), outline=(42, 86, 32, 195))
    frames["sapling"] = sap

    stump = Image.new("RGBA", (56, 48), (0, 0, 0, 0))
    d = ImageDraw.Draw(stump)
    d.ellipse([14, 28, 42, 40], fill=SHADOW)
    d.rectangle([20, 20, 36, 34], fill=(114, 76, 44, 255), outline=OUTLINE)
    d.ellipse([20, 16, 36, 24], fill=(214, 180, 130, 255), outline=OUTLINE)
    frames["stump"] = stump

    for v in range(2):
        rock = Image.new("RGBA", (84, 72), (0, 0, 0, 0))
        d = ImageDraw.Draw(rock)
        d.ellipse([14, 44, 70, 60], fill=SHADOW)
        pts = [(16, 48), (28, 22 + v * 4), (50, 18 - v * 3), (68, 44), (46, 54)]
        d.polygon(pts, fill=(142, 138, 132, 255), outline=OUTLINE)
        d.polygon([(16, 48), (28, 22 + v * 4), (46, 36), (46, 54)], fill=(176, 172, 164, 255), outline=OUTLINE)
        d.ellipse([28, 24 + v * 4, 48, 32 + v * 4], fill=(96, 148, 56, 185))
        frames[f"rock_{v}"] = rock

    for s in range(4):
        frames[f"wheat_{s}"] = make_wheat_stage(s)

    frames["sign_coal"] = make_signpost((46, 48, 54))
    frames["sign_iron"] = make_signpost((156, 102, 74))
    frames["sign_gold"] = make_signpost((248, 204, 54))
    frames["sign_empty"] = make_signpost((164, 60, 60), empty=True)

    for wkind in ("deer", "sheep", "bird", "butterfly"):
        for f in range(2):
            frames[f"{wkind}_{f}"] = make_wildlife(wkind, f)

    return frames


# ───────────────────────────────────────────────────────────────────────────
# 3. PAINTERLY 3-FACTION BUILDINGS, DECORATIONS & ANIMATED OVERLAYS ATLAS
# ───────────────────────────────────────────────────────────────────────────

FACTION_PALETTES = {
    "romans": {
        "wall": (228, 214, 188),
        "wall_shade": (188, 172, 148),
        "roof": (198, 86, 50),
        "stone": (200, 192, 176),
        "wood": (118, 78, 46),
        "accent": (198, 46, 44),
        "gold": (240, 196, 68),
    },
    "vikings": {
        "wall": (148, 108, 68),
        "wall_shade": (112, 78, 48),
        "roof": (78, 120, 88),
        "stone": (148, 154, 162),
        "wood": (94, 62, 38),
        "accent": (54, 134, 226),
        "gold": (228, 186, 72),
    },
    "mayans": {
        "wall": (218, 198, 150),
        "wall_shade": (176, 156, 114),
        "roof": (202, 168, 84),
        "stone": (204, 190, 152),
        "wood": (124, 82, 46),
        "accent": (46, 188, 128),
        "gold": (248, 206, 58),
    },
}


def make_construction_stage(stage: int) -> Image.Image:
    w, h = 196, 180
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, by = w // 2, h - 42

    pts = diamond_pts(cx, by, 54, 27)
    draw.polygon(pts, fill=(158, 126, 84, 232), outline=(104, 78, 48, 200))
    for px, py in pts:
        draw.rectangle([px - 3, py - 14, px + 3, py + 2], fill=(122, 82, 46, 255), outline=OUTLINE)

    if stage >= 1:
        for ox, oy in [(-32, 0), (32, 0), (0, -16), (0, 16)]:
            draw.rectangle([cx + ox - 3, by + oy - 36, cx + ox + 3, by + oy], fill=(154, 108, 62, 255), outline=OUTLINE)
        draw.line([(cx - 32, by - 28), (cx, by - 12), (cx + 32, by - 28)], fill=(184, 136, 80, 255), width=4)
    if stage >= 2:
        draw_iso_box(draw, cx, by, 38, 19, 26, (186, 166, 136), (208, 190, 160), (170, 152, 126), stone_courses=True)
        draw.line([(cx - 44, by - 10), (cx - 44, by - 46)], fill=(134, 92, 48, 255), width=3)
        draw.line([(cx - 46, by - 26), (cx - 10, by - 8)], fill=(168, 120, 68, 255), width=3)
    if stage >= 3:
        draw_iso_box(draw, cx, by, 42, 21, 38, (186, 166, 136), (216, 200, 174), (178, 162, 138), timber_frame=True)
        for k in range(-2, 3):
            rx = cx + k * 12
            draw.line([(rx, by - 38), (rx + 6, by - 66)], fill=(156, 106, 56, 255), width=3)
    return img


def make_building(faction: str, bkey: str) -> Image.Image:
    w, h = 216, 208
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pal = FACTION_PALETTES[faction]
    cx, by = w // 2, h - 46
    is_viking = faction == "vikings"
    is_mayan = faction == "mayans"
    tf = faction == "romans"
    lb = is_viking
    sc = is_mayan

    # Soft cobblestone/earth courtyard apron + warm drop shadow
    big = bkey in ("castle", "fortress", "barracks", "farm")
    apron = diamond_pts(cx, by + 2, 64 if big else 50, 32 if big else 25)
    draw.polygon(apron, fill=(144, 126, 94, 108))
    draw.ellipse([cx - (58 if big else 48), by - 22, cx + (58 if big else 48), by + 26], fill=SHADOW)

    if bkey == "castle":
        if is_mayan:
            draw_iso_box(draw, cx, by + 5, 64, 32, 24, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
            draw_iso_box(draw, cx, by - 18, 48, 24, 24, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
            draw_iso_box(draw, cx, by - 40, 30, 15, 26, pal["gold"], pal["wall"], pal["wall_shade"], stone_courses=True)
            # Grand ceremonial stairs & golden sun crest
            draw.polygon([(cx - 14, by + 24), (cx - 2, by + 30), (cx - 2, by - 24), (cx - 14, by - 30)], fill=(192, 174, 134, 255), outline=OUTLINE)
            draw.ellipse([cx - 11, by - 84, cx + 11, by - 62], fill=(*pal["gold"], 255), outline=OUTLINE)
            draw.ellipse([cx - 6, by - 79, cx + 6, by - 67], fill=(*pal["accent"], 255))
        elif is_viking:
            # Grand Nordic Great Hall with twin carved towers & shields
            draw_iso_box(draw, cx, by + 4, 60, 30, 38, pal["wood"], pal["wall"], pal["wall_shade"], log_beams=True)
            draw_pitched_roof(draw, cx, by - 34, 60, 30, 30, pal["roof"], pal["wall"], 6, style="vikings")
            for tx, ty in [(-42, -6), (42, -6)]:
                draw_iso_box(draw, cx + tx, by + ty, 16, 8, 56, pal["stone"], pal["wall"], pal["wall_shade"], log_beams=True)
                draw_pitched_roof(draw, cx + tx, by + ty - 56, 16, 8, 18, pal["roof"], pal["wall"], 4, style="vikings")
        else:
            # Imperial Roman Fortress-Villa with arched courtyard & 4 corner towers
            draw_iso_box(draw, cx, by + 4, 58, 29, 44, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
            for tx, ty in [(-42, -8), (42, -8), (0, -24), (0, 14)]:
                draw_iso_box(draw, cx + tx, by + ty, 15, 8, 58, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
                draw_pitched_roof(draw, cx + tx, by + ty - 58, 15, 8, 17, pal["roof"], pal["wall"], 4, style="romans")
            draw_iso_box(draw, cx, by - 14, 26, 13, 52, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
            draw_pitched_roof(draw, cx, by - 66, 26, 13, 24, pal["roof"], pal["wall"], 4, style="romans")
        draw_door_and_windows(draw, cx, by + 4, 58, 29, 40, pal["wood"], True, flowerbox=(faction == "romans"))

    elif bkey in ("tower", "fortress"):
        rad = 36 if bkey == "fortress" else 24
        ht = 68 if bkey == "fortress" else 62
        draw_iso_box(draw, cx, by, rad, rad // 2, ht, pal["stone"], pal["stone"], shade(pal["stone"], 0.80)[:3], stone_courses=True)
        for ox, oy in [(-rad + 6, 0), (rad - 6, 0), (0, -rad // 2 + 4), (0, rad // 2 - 4)]:
            draw_iso_box(draw, cx + ox, by + oy - ht, 7, 4, 8, pal["stone"], pal["wall"], pal["wall_shade"])
        if bkey == "fortress":
            draw_pitched_roof(draw, cx, by - ht - 4, 22, 11, 18, pal["roof"], pal["wall"], 4, style=faction)
        # Faction emblem shield + arrow slits
        draw.ellipse([cx - 18, by - 40, cx - 4, by - 24], fill=(*pal["accent"], 255), outline=OUTLINE)
        draw.ellipse([cx - 14, by - 36, cx - 8, by - 28], fill=(*pal["gold"], 255))
        draw.rectangle([cx + 10, by - 46, cx + 13, by - 34], fill=(32, 28, 24, 255))
        draw_door_and_windows(draw, cx, by, rad, rad // 2, 34, pal["wood"], True)

    elif bkey == "barracks":
        draw_iso_box(draw, cx, by, 54, 27, 38, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
        draw_pitched_roof(draw, cx, by - 38, 54, 27, 23, pal["roof"], pal["wall"], 6, style=faction)
        # Training dummy & weapon rack in courtyard
        draw.line([(cx + 36, by + 16), (cx + 36, by - 8)], fill=(128, 84, 46, 255), width=4)
        draw.line([(cx + 28, by - 1), (cx + 44, by - 1)], fill=(128, 84, 46, 255), width=3)
        draw.ellipse([cx + 31, by - 12, cx + 41, by - 2], fill=(220, 188, 128, 255), outline=OUTLINE)
        draw_door_and_windows(draw, cx, by, 54, 27, 38, pal["wood"], True)

    elif bkey == "mill":
        # Tall tapered-feel stone/timber windmill tower (8-frame sails overlaid live!)
        draw_iso_box(draw, cx, by + 2, 32, 16, 22, pal["stone"], pal["stone"], shade(pal["stone"], 0.80)[:3], stone_courses=True)
        draw_iso_box(draw, cx, by - 20, 26, 13, 44, pal["wall"], pal["wall"], pal["wall_shade"], timber_frame=tf, log_beams=lb, stone_courses=sc)
        draw_pitched_roof(draw, cx, by - 64, 26, 13, 22, pal["roof"], pal["wall"], 5, style=faction)
        # Flour sacks by front steps
        for ox, oy in [(-24, 10), (-16, 14)]:
            draw.ellipse([cx + ox - 6, by + oy - 8, cx + ox + 6, by + oy + 4], fill=(244, 238, 224, 255), outline=OUTLINE)
        draw_door_and_windows(draw, cx, by + 2, 30, 15, 34, pal["wood"], True)

    elif bkey == "mine":
        # Craggy rocky mine entrance + timber A-frame + ore cart rails & ore pile
        draw.polygon([(cx - 52, by + 8), (cx - 28, by - 50), (cx + 12, by - 62), (cx + 52, by - 8), (cx + 34, by + 20)], fill=(126, 122, 116, 255), outline=OUTLINE)
        draw.polygon([(cx - 52, by + 8), (cx - 28, by - 50), (cx - 4, by - 32), (cx - 12, by + 18)], fill=(158, 152, 144, 255), outline=OUTLINE)
        draw.polygon([(cx - 18, by + 14), (cx + 12, by + 6), (cx + 12, by - 26), (cx - 18, by - 18)], fill=(24, 20, 18, 255), outline=OUTLINE)
        draw.line([(cx - 20, by + 14), (cx - 20, by - 22), (cx + 14, by - 30), (cx + 14, by + 6)], fill=(*pal["wood"], 255), width=5)
        # Ore cart & golden ore nuggets outside
        draw_iso_box(draw, cx - 22, by + 16, 10, 5, 9, (92, 86, 78), (112, 76, 44), (86, 58, 34))
        draw.line([(cx + 18, by + 10), (cx + 18, by - 46), (cx + 40, by - 38)], fill=(144, 98, 54, 255), width=4)

    elif bkey == "farm":
        # Spacious L-shaped farmhouse + hayloft + golden haystack + wooden fence
        draw_iso_box(draw, cx - 10, by - 4, 46, 23, 34, pal["wall"], pal["wall"], pal["wall_shade"], timber_frame=tf, log_beams=lb, stone_courses=sc)
        draw_pitched_roof(draw, cx - 10, by - 38, 46, 23, 25, (206, 170, 78), pal["wall"], 6, style=faction)
        draw.ellipse([cx + 22, by - 10, cx + 56, by + 16], fill=(232, 194, 74, 255), outline=OUTLINE)
        draw.arc([cx + 26, by - 6, cx + 52, by + 12], 190, 350, fill=(252, 224, 114, 200), width=2)
        draw_door_and_windows(draw, cx - 10, by - 4, 46, 23, 34, pal["wood"], True, flowerbox=True)

    elif bkey == "sawmill":
        # Open-sided lumber shed (animated saw & log overlaid in IsoWorldRenderer!)
        draw_iso_box(draw, cx - 12, by - 2, 32, 16, 30, pal["wall"], pal["wall"], pal["wall_shade"], timber_frame=tf, log_beams=lb)
        draw_pitched_roof(draw, cx - 12, by - 32, 34, 17, 19, pal["roof"], pal["wall"], 5, style=faction)
        # Open timber saw table & neat plank stacks on right side
        draw_iso_box(draw, cx + 24, by + 8, 18, 9, 8, (194, 146, 86), (156, 112, 62), (124, 86, 46))
        draw_door_and_windows(draw, cx - 12, by - 2, 32, 16, 30, pal["wood"], True)

    elif bkey == "woodcutter":
        draw_iso_box(draw, cx - 6, by, 36, 18, 28, pal["wood"], pal["wall"], pal["wall_shade"], log_beams=True)
        draw_pitched_roof(draw, cx - 6, by - 28, 36, 18, 20, pal["roof"], pal["wall"], 5, style=faction)
        # Stacked timber logs + chopping stump with embedded axe!
        for i in range(3):
            draw.ellipse([cx + 20, by + 6 - i * 6, cx + 46, by + 16 - i * 6], fill=(148, 98, 54, 255), outline=OUTLINE)
        draw.rectangle([cx - 42, by + 4, cx - 28, by + 16], fill=(124, 82, 46, 255), outline=OUTLINE)
        draw.ellipse([cx - 42, by + 1, cx - 28, by + 7], fill=(214, 178, 128, 255), outline=OUTLINE)
        draw.line([(cx - 35, by + 3), (cx - 26, by - 9)], fill=(134, 88, 44, 255), width=3)
        draw_door_and_windows(draw, cx - 6, by, 36, 18, 28, pal["wood"], True)

    elif bkey == "forester":
        draw_iso_box(draw, cx - 4, by, 36, 18, 28, pal["wall"], pal["wall"], pal["wall_shade"], timber_frame=tf, log_beams=lb)
        draw_pitched_roof(draw, cx - 4, by - 28, 36, 18, 20, (74, 142, 64), pal["wall"], 5, style=faction)
        # Fenced sapling nursery beds in front
        draw_iso_box(draw, cx + 26, by + 8, 18, 9, 5, (118, 86, 52), (138, 96, 56), (108, 74, 42))
        for ox, oy in [(20, 4), (27, 7), (33, 4)]:
            draw.ellipse([cx + ox - 5, by + oy - 12, cx + ox + 5, by + oy - 2], fill=(92, 168, 58, 255), outline=(36, 74, 26, 200))
        draw_door_and_windows(draw, cx - 4, by, 36, 18, 28, pal["wood"], True, flowerbox=True)

    elif bkey == "stonecutter":
        draw_iso_box(draw, cx - 6, by, 36, 18, 30, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
        draw_pitched_roof(draw, cx - 6, by - 30, 36, 18, 19, pal["roof"], pal["wall"], 5, style=faction)
        # Chiseled stone blocks + wooden pulley derrick
        draw_iso_box(draw, cx + 24, by + 10, 14, 7, 13, (186, 184, 178), (164, 160, 154), (134, 130, 124))
        draw.line([(cx + 16, by + 10), (cx + 28, by - 24), (cx + 42, by + 8)], fill=(128, 86, 46, 255), width=3)
        draw_door_and_windows(draw, cx - 6, by, 36, 18, 30, pal["wood"], True)

    elif bkey == "fisherman":
        draw_iso_box(draw, cx - 8, by, 34, 17, 28, pal["wall"], pal["wall"], pal["wall_shade"], log_beams=True)
        draw_pitched_roof(draw, cx - 8, by - 28, 34, 17, 19, pal["roof"], pal["wall"], 5, style=faction)
        # Wooden jetty + moored blue-trimmed rowboat + fishing pole
        draw_iso_box(draw, cx + 26, by + 8, 18, 9, 5, (158, 114, 68), (128, 88, 48), (98, 66, 36))
        draw.ellipse([cx + 18, by + 10, cx + 44, by + 22], fill=(142, 92, 48, 255), outline=OUTLINE)
        draw.line([(cx + 16, by + 2), (cx + 42, by - 20)], fill=(126, 84, 44, 255), width=3)
        draw_door_and_windows(draw, cx - 8, by, 34, 17, 28, pal["wood"], True)

    elif bkey == "waterworks":
        draw_iso_box(draw, cx - 10, by, 34, 17, 28, pal["wall"], pal["wall"], pal["wall_shade"], stone_courses=True)
        draw_pitched_roof(draw, cx - 10, by - 28, 34, 17, 18, pal["roof"], pal["wall"], 5, style=faction)
        # Stone water trough / well basin (animated turning wheel overlaid live!)
        draw_iso_box(draw, cx + 26, by + 7, 15, 8, 13, (68, 176, 224), pal["stone"], shade(pal["stone"], 0.78)[:3], stone_courses=True)
        draw_door_and_windows(draw, cx - 10, by, 34, 17, 28, pal["wood"], True)

    elif bkey == "bakery":
        draw_iso_box(draw, cx - 6, by, 40, 20, 32, pal["wall"], pal["wall"], pal["wall_shade"], timber_frame=tf, log_beams=lb, stone_courses=sc)
        draw_pitched_roof(draw, cx - 6, by - 32, 40, 20, 20, pal["roof"], pal["wall"], 5, style=faction)
        # Protruding domed brick bread oven + chimney stack
        draw.ellipse([cx + 14, by - 14, cx + 44, by + 16], fill=(184, 96, 62, 255), outline=OUTLINE)
        draw.ellipse([cx + 22, by - 2, cx + 36, by + 12], fill=(42, 26, 18, 255), outline=OUTLINE)
        draw_iso_box(draw, cx + 18, by - 36, 8, 4, 28, pal["stone"], pal["stone"], shade(pal["stone"], 0.78)[:3])
        draw_door_and_windows(draw, cx - 6, by, 40, 20, 32, pal["wood"], True, flowerbox=True)

    elif bkey == "butcher":
        draw_iso_box(draw, cx - 6, by, 38, 19, 32, pal["wall"], pal["wall"], pal["wall_shade"], timber_frame=True)
        draw_pitched_roof(draw, cx - 6, by - 32, 38, 19, 20, pal["roof"], pal["wall"], 5, style=faction)
        # Small wooden livestock pen + cozy pink pig
        draw.line([(cx + 16, by + 16), (cx + 46, by + 4), (cx + 46, by - 6)], fill=(134, 92, 48, 255), width=3)
        draw.ellipse([cx + 22, by + 2, cx + 38, by + 13], fill=(236, 168, 158, 255), outline=OUTLINE)
        draw_door_and_windows(draw, cx - 6, by, 38, 19, 32, pal["wood"], True)

    elif bkey in ("smelter", "toolsmith", "weaponsmith"):
        draw_iso_box(draw, cx, by, 44, 22, 34, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
        draw_pitched_roof(draw, cx, by - 34, 44, 22, 20, pal["roof"], pal["wall"], 5, style=faction)
        # Prominent tall furnace chimney + forge anvil & coal bin
        draw_iso_box(draw, cx + 18, by - 42, 10, 5, 36, (112, 108, 104), (132, 126, 120), (96, 92, 88), stone_courses=True)
        draw.ellipse([cx - 34, by + 4, cx - 14, by + 18], fill=(56, 58, 66, 255), outline=OUTLINE)
        if bkey == "weaponsmith":
            draw.line([(cx + 28, by + 12), (cx + 42, by - 4)], fill=(216, 222, 232, 255), width=3)
        draw_door_and_windows(draw, cx, by, 44, 22, 34, pal["wood"], True)

    elif bkey == "storage":
        draw_iso_box(draw, cx, by, 50, 25, 8, (176, 166, 146), (146, 136, 120), (124, 114, 100))
        for ox, oy in [(-40, -2), (40, -2), (0, -18), (0, 16)]:
            draw.rectangle([cx + ox - 3, by + oy - 38, cx + ox + 3, by + oy - 4], fill=(*pal["wood"], 255), outline=OUTLINE)
        draw_pitched_roof(draw, cx, by - 42, 48, 24, 19, pal["roof"], pal["wall"], 5, style=faction)
        draw_iso_box(draw, cx - 12, by - 2, 12, 6, 12, (198, 150, 86), (178, 130, 72), (144, 102, 56))
        draw_iso_box(draw, cx + 10, by + 2, 11, 5, 11, (172, 168, 160), (150, 146, 138), (124, 120, 114))

    elif bkey == "healer":
        draw_iso_box(draw, cx, by, 38, 19, 32, pal["wall"], (242, 238, 228), (210, 204, 194), timber_frame=True)
        draw_pitched_roof(draw, cx, by - 32, 38, 19, 21, (68, 156, 88), pal["wall"], 5, style=faction)
        draw.rectangle([cx + 12, by - 25, cx + 23, by - 14], fill=(250, 248, 240, 255), outline=OUTLINE)
        draw.line([(cx + 17, by - 23), (cx + 17, by - 16)], fill=(44, 174, 78, 255), width=3)
        draw.line([(cx + 14, by - 19), (cx + 21, by - 19)], fill=(44, 174, 78, 255), width=3)
        draw_door_and_windows(draw, cx, by, 38, 19, 32, pal["wood"], True, flowerbox=True)

    else:
        # Small & Medium Residences with charming porches & flowerboxes
        rx = 34 if bkey == "residence_s" else 46
        wh = 32 if bkey == "residence_s" else 42
        draw_iso_box(draw, cx, by, rx, rx // 2, wh, pal["wall"], pal["wall"], pal["wall_shade"], timber_frame=tf, log_beams=lb, stone_courses=sc)
        draw_pitched_roof(draw, cx, by - wh, rx, rx // 2, 22, pal["roof"], pal["wall"], 5, style=faction)
        # Cozy stone chimney
        draw_iso_box(draw, cx - 14, by - wh - 10, 6, 3, 18, pal["stone"], pal["stone"], shade(pal["stone"], 0.78)[:3])
        if bkey == "residence_m":
            draw_iso_box(draw, cx + 13, by - wh + 8, 18, 9, 18, pal["wall"], pal["wall"], pal["wall_shade"], timber_frame=tf, log_beams=lb)
            draw_pitched_roof(draw, cx + 13, by - wh - 10, 18, 9, 13, pal["roof"], pal["wall"], 4, style=faction)
        draw_door_and_windows(draw, cx, by, rx, rx // 2, wh, pal["wood"], True, flowerbox=True)

    return img


def make_decoration(key: str, frame: int = 0) -> Image.Image:
    w, h = 116, 128
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, by = w // 2, h - 26
    draw.ellipse([cx - 34, by - 14, cx + 34, by + 14], fill=SHADOW)

    if key == "decor_fountain":
        draw.ellipse([cx - 32, by - 16, cx + 32, by + 14], fill=(202, 196, 184, 255), outline=OUTLINE)
        draw.ellipse([cx - 26, by - 12, cx + 26, by + 10], fill=(70, 178, 226, 255), outline=(44, 122, 164, 210))
        # Animated concentric water ripple
        rr = 10 + (frame % 4) * 4
        draw.ellipse([cx - rr, by - rr // 2, cx + rr, by + rr // 2], outline=(218, 248, 255, 190), width=2)
        draw.rectangle([cx - 5, by - 38, cx + 5, by - 2], fill=(220, 214, 202, 255), outline=OUTLINE)
        draw.ellipse([cx - 14, by - 34, cx + 14, by - 24], fill=(208, 202, 190, 255), outline=OUTLINE)
        jet_h = (12, 17, 20, 15)[frame % 4]
        draw.ellipse([cx - 12 - (frame % 2) * 2, by - 40 - jet_h, cx + 12 + (frame % 2) * 2, by - 30], fill=(176, 236, 255, 215))
        draw.ellipse([cx - 6, by - 46 - jet_h, cx + 6, by - 36 - jet_h // 2], fill=(242, 252, 255, 240))
    elif key == "decor_lantern":
        draw_iso_box(draw, cx, by, 10, 5, 8, (168, 162, 152), (146, 140, 130), (118, 112, 104))
        draw.rectangle([cx - 3, by - 58, cx + 3, by - 6], fill=(52, 54, 62, 255), outline=OUTLINE)
        glow_r = (20, 26, 23)[frame % 3]
        draw.ellipse([cx - glow_r, by - 66 - glow_r // 2, cx + glow_r, by - 66 + glow_r // 2], fill=(255, 214, 96, 88))
        draw.ellipse([cx - 8, by - 72, cx + 8, by - 56], fill=(255, 238, 156, 255), outline=OUTLINE)
    elif key == "decor_flowers":
        sway = (-2, 0, 2)[frame % 3]
        draw.ellipse([cx - 34, by - 15, cx + 34, by + 15], fill=(82, 144, 54, 245), outline=(48, 92, 34, 210))
        colors = [(244, 92, 92), (254, 216, 74), (178, 122, 246), (254, 148, 186), (252, 248, 236)]
        for i, (ox, oy) in enumerate([(-20, -4), (-8, 5), (8, -6), (20, 2), (0, -9), (-14, 7), (14, 6), (0, 2)]):
            draw.ellipse([cx + ox + sway - 5, by + oy - 9, cx + ox + sway + 5, by + oy + 1], fill=(*colors[i % len(colors)], 255), outline=SOFT_OUTLINE)
    elif key.endswith("_small"):
        faction = key.split("_")[0]
        pal = FACTION_PALETTES[faction]
        draw_iso_box(draw, cx, by, 18, 9, 14, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
        draw_iso_box(draw, cx, by - 14, 11, 6, 30, pal["gold"], pal["stone"], shade(pal["stone"], 0.8)[:3])
        draw.ellipse([cx - 9, by - 56, cx + 9, by - 38], fill=(*pal["wall"], 255), outline=OUTLINE)
    elif key.endswith("_medium"):
        faction = key.split("_")[0]
        pal = FACTION_PALETTES[faction]
        draw_iso_box(draw, cx, by, 24, 12, 16, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
        draw.polygon([(cx, by - 84), (cx + 14, by - 16), (cx - 14, by - 16)], fill=(*pal["stone"], 255), outline=OUTLINE)
        draw.polygon([(cx, by - 84), (cx, by - 16), (cx - 14, by - 16)], fill=(*pal["wall"], 255), outline=OUTLINE)
        draw.ellipse([cx - 6, by - 88, cx + 6, by - 76], fill=(*pal["gold"], 255), outline=OUTLINE)
    elif key.endswith("_grand"):
        faction = key.split("_")[0]
        pal = FACTION_PALETTES[faction]
        draw_iso_box(draw, cx - 18, by + 4, 12, 6, 54, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
        draw_iso_box(draw, cx + 18, by - 4, 12, 6, 54, pal["stone"], pal["wall"], pal["wall_shade"], stone_courses=True)
        draw_iso_box(draw, cx, by - 48, 34, 17, 16, pal["gold"], pal["wall"], pal["wall_shade"], stone_courses=True)
        draw.ellipse([cx - 11, by - 76, cx + 11, by - 54], fill=(*pal["gold"], 255), outline=OUTLINE)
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

    for f in range(4):
        frames[f"decor_fountain_{f}"] = make_decoration("decor_fountain", f)
    for f in range(3):
        frames[f"decor_lantern_{f}"] = make_decoration("decor_lantern", f)
        frames[f"decor_flowers_{f}"] = make_decoration("decor_flowers", f)

    # 8-frame smooth rotating windmill sails!
    for f in range(8):
        sail = Image.new("RGBA", (104, 104), (0, 0, 0, 0))
        d = ImageDraw.Draw(sail)
        ang = f * (math.pi / 16.0)
        for arm in range(4):
            a = ang + arm * (math.pi / 2.0)
            x2 = int(52 + math.cos(a) * 42)
            y2 = int(52 + math.sin(a) * 42)
            px = int(-math.sin(a) * 9)
            py = int(math.cos(a) * 9)
            d.polygon([(52, 52), (x2, y2), (x2 + px, y2 + py), (52 + px // 2, 52 + py // 2)], fill=(242, 228, 196, 240), outline=OUTLINE)
            d.line([(52, 52), (x2, y2)], fill=(122, 78, 44, 255), width=3)
        d.ellipse([47, 47, 57, 57], fill=(96, 62, 36, 255), outline=OUTLINE)
        frames[f"anim_mill_sail_{f}"] = sail

    # 4-frame animated Sawmill reciprocating blade & sliding log!
    for f in range(4):
        saw = Image.new("RGBA", (64, 48), (0, 0, 0, 0))
        d = ImageDraw.Draw(saw)
        slide = (-4, 0, 4, 0)[f]
        d.rectangle([12 + slide, 24, 44 + slide, 34], fill=(158, 106, 58, 255), outline=OUTLINE)
        d.ellipse([40 + slide, 24, 48 + slide, 34], fill=(220, 184, 132, 255), outline=OUTLINE)
        blade_y = 10 + (0, 5, 9, 4)[f]
        d.rectangle([28, blade_y, 33, blade_y + 22], fill=(208, 216, 226, 255), outline=OUTLINE)
        frames[f"anim_saw_{f}"] = saw

    # 4-frame turning wooden Waterworks waterwheel!
    for f in range(4):
        wh = Image.new("RGBA", (56, 56), (0, 0, 0, 0))
        d = ImageDraw.Draw(wh)
        ang = f * (math.pi / 8.0)
        d.ellipse([10, 10, 46, 46], outline=(118, 78, 42, 255), width=5)
        for spoke in range(4):
            a = ang + spoke * (math.pi / 4.0)
            d.line([(28 - int(math.cos(a) * 18), 28 - int(math.sin(a) * 18)), (28 + int(math.cos(a) * 18), 28 + int(math.sin(a) * 18))], fill=(142, 96, 54, 255), width=3)
        d.ellipse([23, 23, 33, 33], fill=(92, 60, 34, 255), outline=OUTLINE)
        # Water splash drops beneath wheel
        d.ellipse([16 + (f % 2) * 6, 44, 24 + (f % 2) * 6, 50], fill=(186, 238, 255, 200))
        frames[f"anim_wheel_{f}"] = wh

    # 4-frame soft rising curling chimney smoke
    for f in range(4):
        sm = Image.new("RGBA", (64, 72), (0, 0, 0, 0))
        d = ImageDraw.Draw(sm)
        y_shift = f * 9
        alpha = 180 - f * 35
        r = 7 + f * 3
        d.ellipse([32 - r + f * 2, 50 - y_shift - r, 32 + r + f * 2, 50 - y_shift + r], fill=(242, 238, 232, alpha))
        d.ellipse([28 - r // 2, 58 - y_shift - r // 2, 28 + r // 2, 58 - y_shift + r // 2], fill=(248, 244, 238, max(35, alpha - 30)))
        sm = sm.filter(ImageFilter.GaussianBlur(radius=1.2))
        frames[f"anim_smoke_{f}"] = sm

    for f in range(3):
        gl = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
        d = ImageDraw.Draw(gl)
        r = 10 + f * 3
        d.ellipse([24 - r, 24 - r, 24 + r, 24 + r], fill=(255, 144, 38, 130 - f * 15))
        d.ellipse([24 - r // 2, 24 - r // 2, 24 + r // 2, 24 + r // 2], fill=(255, 230, 126, 220))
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
# 4. EXPRESSIVE 4-DIRECTION ROLE-COLORED SETTLERS, WARES & BUILD-HELP ATLAS
# ───────────────────────────────────────────────────────────────────────────

ROLE_OUTFITS = {
    "settler": ((214, 168, 104), (118, 78, 44)),     # warm wheat-linen tunic + leather vest
    "carry": ((218, 174, 112), (124, 82, 46)),
    "builder": ((196, 132, 74), (104, 68, 42)),      # warm carpenter ochre tunic + apron
    "woodcutter": ((86, 136, 72), (104, 68, 38)),    # forest green tunic
    "miner": ((118, 116, 124), (82, 62, 46)),        # slate miner jerkin
    "geologist": ((212, 164, 72), (114, 76, 42)),    # golden-tan explorer coat
    "farmer": ((222, 188, 92), (138, 94, 48)),       # sunny harvest tunic
    "pioneer": ((176, 86, 62), (108, 66, 40)),       # terracotta scout coat
    "swordsman": ((172, 180, 194), (154, 46, 46)),   # steel mail + crimson tabard
    "archer": ((68, 132, 72), (96, 64, 38)),         # ranger green tunic
}


def make_unit(role: str, frame: int, back_facing: bool = False) -> Image.Image:
    w, h = 58, 70
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, by = w // 2, h - 10
    step = (-4, 0, 4, 0)[frame % 4]
    bob = (-2, 0, -2, 0)[frame % 4]

    tunic, trim = ROLE_OUTFITS.get(role, ((208, 168, 112), (110, 74, 42)))

    # Soft contact shadow
    draw.ellipse([cx - 12, by - 5, cx + 12, by + 5], fill=SHADOW)

    # Striding legs + boots
    draw.line([(cx - 4, by - 14), (cx - 4 + step, by - 1)], fill=(82, 56, 38, 255), width=4)
    draw.line([(cx + 4, by - 14), (cx + 4 - step, by - 1)], fill=(82, 56, 38, 255), width=4)

    # Plump Settlers IV torso with shaded vest/cloak
    draw.ellipse([cx - 11, by - 33 + bob, cx + 11, by - 11 + bob], fill=(*tunic, 255), outline=OUTLINE)
    if back_facing:
        # Cozy backpack / cloak fold when walking away (NE/NW)
        draw.rounded_rectangle([cx - 8, by - 30 + bob, cx + 8, by - 16 + bob], radius=3, fill=(*trim, 255), outline=OUTLINE)
    else:
        # Leather belt + brass buckle on front
        draw.line([(cx - 10, by - 19 + bob), (cx + 10, by - 19 + bob)], fill=(88, 56, 32, 255), width=3)
        draw.rectangle([cx - 2, by - 21 + bob, cx + 2, by - 17 + bob], fill=(238, 198, 74, 255))

    # Warm expressive Settlers head (never washed out by global tint!)
    draw.ellipse([cx - 7, by - 46 + bob, cx + 7, by - 32 + bob], fill=(248, 208, 174, 255), outline=OUTLINE)
    if back_facing:
        # Hair / hood covering back of head
        draw.chord([cx - 7, by - 46 + bob, cx + 7, by - 32 + bob], 160, 20, fill=(104, 72, 46, 255), outline=OUTLINE)
    else:
        # Rosy cheeks & crisp dark eyes
        draw.point([(cx - 3, by - 40 + bob), (cx + 3, by - 40 + bob)], fill=(36, 26, 20, 255))
        draw.ellipse([cx - 5, by - 38 + bob, cx - 3, by - 36 + bob], fill=(236, 152, 138, 180))
        draw.ellipse([cx + 3, by - 38 + bob, cx + 5, by - 36 + bob], fill=(236, 152, 138, 180))
        # Cute hair tuft on top
        draw.arc([cx - 6, by - 47 + bob, cx + 6, by - 37 + bob], 195, 345, fill=(112, 76, 46, 255), width=3)

    # Role headgear & animated tools
    swing = -8 if (frame % 2 == 1) else 4
    if role == "swordsman":
        draw.arc([cx - 8, by - 49 + bob, cx + 8, by - 35 + bob], 180, 360, fill=(192, 198, 210, 255), width=5)
        draw.line([(cx, by - 50 + bob), (cx + 2, by - 44 + bob)], fill=(224, 62, 54, 255), width=3)
        if not back_facing:
            draw.ellipse([cx - 17, by - 31 + bob, cx - 4, by - 14 + bob], fill=(232, 192, 66, 255), outline=OUTLINE)
            draw.line([(cx + 9, by - 24 + bob), (cx + 19, by - 40 + swing)], fill=(228, 234, 244, 255), width=3)
    elif role == "archer":
        draw.polygon([(cx - 9, by - 42 + bob), (cx + 9, by - 42 + bob), (cx, by - 54 + bob)], fill=(72, 146, 66, 255), outline=OUTLINE)
        if not back_facing:
            draw.arc([cx + 4, by - 37 + bob, cx + 19, by - 16 + bob], -70, 70, fill=(146, 94, 46, 255), width=3)
    elif role == "builder":
        draw.line([(cx + 8, by - 24 + bob), (cx + 19, by - 35 + swing)], fill=(128, 84, 44, 255), width=3)
        draw.rectangle([cx + 15, by - 39 + swing, cx + 23, by - 32 + swing], fill=(134, 138, 148, 255), outline=OUTLINE)
    elif role == "woodcutter":
        draw.line([(cx + 8, by - 24 + bob), (cx + 21, by - 37 + swing)], fill=(128, 84, 44, 255), width=3)
        draw.polygon([(cx + 17, by - 41 + swing), (cx + 25, by - 37 + swing), (cx + 19, by - 31 + swing)], fill=(204, 210, 218, 255), outline=OUTLINE)
    elif role in ("miner", "geologist"):
        draw.ellipse([cx - 11, by - 48 + bob, cx + 11, by - 41 + bob], fill=(166, 122, 64, 255), outline=OUTLINE)
        draw.line([(cx + 8, by - 24 + bob), (cx + 19, by - 35 + swing)], fill=(128, 84, 44, 255), width=3)
        draw.arc([cx + 11, by - 41 + swing, cx + 25, by - 29 + swing], 200, 350, fill=(192, 198, 206, 255), width=3)
    elif role == "pioneer":
        draw.line([(cx + 9, by - 12 + bob), (cx + 13, by - 45 + swing // 2)], fill=(128, 84, 44, 255), width=3)
        draw.polygon([(cx + 13, by - 45 + swing // 2), (cx + 26, by - 40 + swing // 2), (cx + 13, by - 35 + swing // 2)], fill=(252, 210, 72, 255), outline=OUTLINE)
    elif role == "farmer":
        draw.ellipse([cx - 12, by - 48 + bob, cx + 12, by - 41 + bob], fill=(238, 200, 86, 255), outline=OUTLINE)
    elif role == "carry" and not back_facing:
        draw.line([(cx - 8, by - 26 + bob), (cx - 12, by - 34 + bob)], fill=(248, 208, 174, 255), width=3)
        draw.line([(cx + 8, by - 26 + bob), (cx + 12, by - 34 + bob)], fill=(248, 208, 174, 255), width=3)
    return img


def make_ware(key: str) -> Image.Image:
    w, h = 28, 28
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = 14, 15
    d.ellipse([cx - 10, cy + 3, cx + 10, cy + 10], fill=(20, 28, 16, 75))
    styles = {
        "wood": ((138, 88, 46), "log"),
        "planks": ((200, 150, 86), "plank"),
        "stone": ((168, 166, 160), "rock"),
        "coal": ((48, 50, 56), "rock"),
        "ironore": ((150, 98, 72), "rock"),
        "iron": ((178, 186, 198), "bar"),
        "gold": ((250, 206, 58), "bar"),
        "grain": ((238, 200, 78), "sheaf"),
        "flour": ((246, 240, 226), "sack"),
        "bread": ((216, 146, 64), "loaf"),
        "fish": ((118, 178, 220), "fish"),
        "meat": ((210, 92, 82), "loaf"),
        "water": ((76, 178, 230), "bucket"),
        "tools": ((158, 166, 176), "tool"),
        "weapons": ((214, 220, 230), "sword"),
    }
    col, shape = styles.get(key, ((200, 180, 140), "rock"))
    if shape == "log":
        d.rectangle([4, 9, 22, 18], fill=(*col, 255), outline=OUTLINE)
        d.ellipse([18, 9, 25, 18], fill=(216, 180, 130, 255), outline=OUTLINE)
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
        for role_key, role_name in (
            ("settler", "settler"),
            ("settler_carry", "carry"),
            ("swordsman", "swordsman"),
            ("archer", "archer"),
        ):
            frames[f"{role_key}_front_{f}"] = make_unit(role_name, f, back_facing=False)
            frames[f"{role_key}_back_{f}"] = make_unit(role_name, f, back_facing=True)

    for role in ("builder", "woodcutter", "miner", "farmer", "pioneer", "geologist", "swordsman", "archer"):
        for f in range(2):
            frames[f"{role}_work_{f}"] = make_unit(role, f, back_facing=False)
            frames[f"{role}_back_{f}"] = make_unit(role, f, back_facing=True)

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

def pack_and_save(name: str, sprites: Dict[str, Image.Image], max_width: int = 2048) -> Tuple[int, int]:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pad = 4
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
            "app": "S4WN v3.1 Painterly Isometric Sprite Pipeline",
            "version": "3.1",
            "image": webp_name,
            "format": "RGBA8888",
            "size": {"w": sheet_w, "h": sheet_h},
            "scale": "2",
        },
    }
    json_path.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    return len(sprites), webp_path.stat().st_size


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
        count, size_b = pack_and_save(name, sprites)
        total_bytes += size_b
        total_frames += count
        print(f"  ✓ {name}: {count} frames ({size_b / 1024:.1f} KB)")
    print(f"✅ Generated {len(atlases)} painterly isometric atlases ({total_frames} frames, {total_bytes / 1024:.1f} KB total) in {OUT_DIR}")


if __name__ == "__main__":
    main()
