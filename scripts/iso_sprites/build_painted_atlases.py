#!/usr/bin/env python3
"""
S4WN v3.2 — Painterly Isometric Sprite Atlas Pipeline

Builds the 4 @2x Retina WebP + PixiJS v8 JSON atlases under assets/sprites/
from the hand-painted art cutouts & seamless textures in art_src/painted/.

Enforces mobile WebP budget (<= 1420 KB per sheet; validator limit 1536 KB)
and sheet height <= 4096.
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path
from typing import Dict, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
ART_DIR = ROOT / "art_src" / "painted"
OUT_DIR = ROOT / "assets" / "sprites"

# Isometric @2x tile geometry (logical 64x32 -> @2x 128x64, padded 136x96)
FRAME_W = 136
FLAT_H = 96
SLOPE_H = 104
CLIFF_H = 136
CENTER_X = 68
CENTER_Y = 36
SLOPE_CENTER_Y = 60
HALF_W = 64
HALF_H = 32
STEP_PX = 20

MAX_SHEET_BYTES = 1420 * 1024
MAX_SHEET_HEIGHT = 4096

OUTLINE = (44, 31, 22, 220)
SOFT_SHADOW = (16, 24, 14, 92)


def clamp(v: float, lo: int = 0, hi: int = 255) -> int:
    return max(lo, min(hi, int(round(v))))


def diamond_pts(cx: int, cy: int, hw: int = HALF_W, hh: int = HALF_H):
    return [(cx, cy - hh), (cx + hw, cy), (cx, cy + hh), (cx - hw, cy)]


# ───────────────────────────────────────────────────────────────────────────
# 1. SEAMLESS PAINTERLY TERRAIN, CLIFF SKIRTS, BLENDS, ROADS & SOFT FOW
# ───────────────────────────────────────────────────────────────────────────

def make_seamless_texture(
    path: Path,
    blend_frac: float = 0.10,
    flatten_illumination: float = 0.65,
    flatten_sigma: float = 50.0,
) -> np.ndarray:
    """Load texture as float32 (S, S, 3), remove macro illumination blotches & wrap edges seamlessly."""
    raw = Image.open(path).convert("RGB")
    s = raw.width
    arr = np.asarray(raw).astype(np.float32)

    if flatten_illumination > 0:
        lowfreq = ndimage.gaussian_filter(arr, sigma=(flatten_sigma, flatten_sigma, 0.0), mode="wrap")
        mean_c = arr.mean(axis=(0, 1), keepdims=True)
        arr = np.clip(arr - flatten_illumination * (lowfreq - mean_c), 0.0, 255.0)

    # Periodic border crossfade: stretch slightly by m so [S..S+m) overlaps [0..m) smoothly
    m = max(8, int(round(s * blend_frac)))
    ext_img = Image.fromarray(arr.astype(np.uint8), "RGB").resize((s + m, s + m), Image.LANCZOS)
    ext = np.asarray(ext_img).astype(np.float32)

    # Horizontal wrap
    tx = np.linspace(0.0, 1.0, m, endpoint=False, dtype=np.float32)
    wx = (0.5 - 0.5 * np.cos(np.pi * tx))[None, :, None]
    out_x = ext[:, :s, :].copy()
    out_x[:, :m, :] = (1.0 - wx) * ext[:, s : s + m, :] + wx * ext[:, :m, :]

    # Vertical wrap
    ty = np.linspace(0.0, 1.0, m, endpoint=False, dtype=np.float32)
    wy = (0.5 - 0.5 * np.cos(np.pi * ty))[:, None, None]
    out = out_x[:s, :, :].copy()
    out[:m, :, :] = (1.0 - wy) * out_x[s : s + m, :, :] + wy * out_x[:m, :, :]
    return np.clip(out, 0.0, 255.0)


def pad_periodic(tex: np.ndarray, pad: int = 2) -> np.ndarray:
    return np.pad(tex, ((pad, pad), (pad, pad), (0, 0)), mode="wrap")


def sample_periodic_bilinear(tex_padded: np.ndarray, S: int, u_px: np.ndarray, v_px: np.ndarray, pad: int = 2) -> np.ndarray:
    """Fast exact periodic bilinear sample of RGB array padded by `pad`."""
    coords_y = np.mod(v_px, S) + pad
    coords_x = np.mod(u_px, S) + pad
    chans = [
        ndimage.map_coordinates(tex_padded[..., c], [coords_y, coords_x], order=1, mode="nearest")
        for c in range(3)
    ]
    return np.stack(chans, axis=-1)


def _iso_uv_grid(width: int, height: int) -> Tuple[np.ndarray, np.ndarray]:
    py, px = np.mgrid[0:height, 0:width].astype(np.float32)
    dx = px - CENTER_X
    dy = py - CENTER_Y
    u = 0.5 * (dx / float(HALF_W) + dy / float(HALF_H))
    v = 0.5 * (dy / float(HALF_H) - dx / float(HALF_W))
    return u, v


def render_diamond_variant(
    tex_padded: np.ndarray,
    S: int,
    ix: int,
    iy: int,
    K: int,
    shift_u: float = 0.0,
    shift_v: float = 0.0,
) -> Image.Image:
    u, v = _iso_uv_grid(FRAME_W, FLAT_H)
    u_px = ((ix + u + 0.5 + shift_u) / float(K)) * S
    v_px = ((iy + v + 0.5 + shift_v) / float(K)) * S
    rgb = sample_periodic_bilinear(tex_padded, S, u_px, v_px)

    exp_pts = diamond_pts(CENTER_X, CENTER_Y, HALF_W + 3, HALF_H + 2)
    mask = Image.new("L", (FRAME_W, FLAT_H), 0)
    ImageDraw.Draw(mask).polygon(exp_pts, fill=255)
    alpha = np.asarray(mask)
    rgba = np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), alpha])
    return Image.fromarray(rgba, "RGBA")


def render_cliff_variant(
    top_padded: np.ndarray,
    cliff_padded: np.ndarray,
    S: int,
    ix: int,
    iy: int,
    K: int,
    snow_cap: bool = False,
) -> Image.Image:
    """Generate a 136x136 tile with 62px sculpted rocky cliff skirt under the exact iso diamond."""
    u, v = _iso_uv_grid(FRAME_W, CLIFF_H)
    u_px = ((ix + u + 0.5) / float(K)) * S
    v_px = ((iy + v + 0.5) / float(K)) * S
    top_rgb = sample_periodic_bilinear(top_padded, S, u_px, v_px)

    skirt_h = 62
    py, px = np.mgrid[0:CLIFF_H, 0:FRAME_W].astype(np.float32)

    # Top slope of left and right cliff faces aligned with exact diamond bottom edges
    exact_hw, exact_hh = float(HALF_W), float(HALF_H)
    # Linear bottom edge Y of the isometric diamond as a function of px:
    left_side = px < CENTER_X
    edge_y = np.where(
        left_side,
        CENTER_Y + (px - (CENTER_X - exact_hw)) * (exact_hh / exact_hw),
        CENTER_Y + ((CENTER_X + exact_hw) - px) * (exact_hh / exact_hw),
    )
    depth = py - edge_y  # >0 is below bottom edges
    in_x = (px >= CENTER_X - exact_hw - 2) & (px <= CENTER_X + exact_hw + 2)
    in_skirt = in_x & (depth >= -2.0) & (depth <= skirt_h)

    wall_u = ix * 173.0 + px * 2.8
    wall_v = iy * 173.0 + np.maximum(0.0, depth) * 3.1
    wall_rgb = sample_periodic_bilinear(cliff_padded, S, wall_u, wall_v)

    if snow_cap:
        # Transition from snowy upper lip into dark alpine granite cliff
        granite_shade = np.clip(wall_rgb * 0.72, 0, 255)
        snow_blend = np.clip(1.0 - (depth - 4.0) / 16.0, 0.0, 1.0)[..., None]
        wall_rgb = snow_blend * top_rgb + (1.0 - snow_blend) * granite_shade

    # 3D directional lighting: lit left face (0.92x), shaded right face (0.60x) + rock strata
    face_shade = np.where(left_side, 0.92, 0.60)
    strata = 1.0 - 0.08 * np.sin(np.maximum(0.0, depth) * 0.42 + px * 0.05)
    ao = 0.96 - 0.14 * np.clip(depth / float(skirt_h), 0.0, 1.0)
    wall_shaded = np.clip(wall_rgb * (face_shade * strata * ao)[..., None], 0, 255)

    # Composite top diamond mask over cliff skirt
    exp_pts = diamond_pts(CENTER_X, CENTER_Y, HALF_W + 3, HALF_H + 2)
    top_mask_img = Image.new("L", (FRAME_W, CLIFF_H), 0)
    ImageDraw.Draw(top_mask_img).polygon(exp_pts, fill=255)
    top_mask = np.asarray(top_mask_img) > 0

    out_rgb = np.where(top_mask[..., None], top_rgb, np.where(in_skirt[..., None], wall_shaded, 0.0))
    out_a = np.where(top_mask | in_skirt, 255, 0).astype(np.uint8)
    rgba = np.dstack([np.clip(out_rgb, 0, 255).astype(np.uint8), out_a])
    return Image.fromarray(rgba, "RGBA")


# Must match src/iso/IsoTerrainHeight.ts exactly for pixel-accurate entity & pick heights.
SPLIT_LR_MASKS = frozenset((0, 1, 3, 4, 10, 11, 12, 14))
SLOPE_Z_SCALE = 0.65
_RAW_L_DIR = np.array([-0.55, 0.35, 0.76], dtype=np.float32)
SLOPE_L_DIR = _RAW_L_DIR / float(np.linalg.norm(_RAW_L_DIR))


def _tri_bary(
    px: np.ndarray,
    py: np.ndarray,
    p0: Tuple[float, float],
    p1: Tuple[float, float],
    p2: Tuple[float, float],
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    x0, y0 = p0
    x1, y1 = p1
    x2, y2 = p2
    denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
    w0 = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) / denom
    w1 = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) / denom
    w2 = 1.0 - w0 - w1
    return w0, w1, w2


def _tri_normal(
    v0: Tuple[float, float, float],
    v1: Tuple[float, float, float],
    v2: Tuple[float, float, float],
) -> np.ndarray:
    a = np.array([v1[0] - v0[0], v1[1] - v0[1], (v1[2] - v0[2]) * SLOPE_Z_SCALE], dtype=np.float32)
    b = np.array([v2[0] - v0[0], v2[1] - v0[1], (v2[2] - v0[2]) * SLOPE_Z_SCALE], dtype=np.float32)
    n = np.cross(a, b)
    if n[2] < 0.0:
        n = -n
    norm = float(np.linalg.norm(n))
    return n / max(norm, 1e-6)


def _point_to_seg_dist_t(
    px: np.ndarray,
    py: np.ndarray,
    p0: Tuple[float, float],
    p1: Tuple[float, float],
) -> Tuple[np.ndarray, np.ndarray]:
    vx = p1[0] - p0[0]
    vy = p1[1] - p0[1]
    len_sq = vx * vx + vy * vy
    t = np.clip(((px - p0[0]) * vx + (py - p0[1]) * vy) / max(len_sq, 1e-6), 0.0, 1.0)
    cx = p0[0] + t * vx
    cy = p0[1] + t * vy
    return np.hypot(px - cx, py - cy), t


def _apply_slope_lighting(
    rgb: np.ndarray,
    diffuse_ratio: np.ndarray,
    gentle: bool = False,
) -> np.ndarray:
    """Apply warm NW sunlight and cool slate SE shadow from 3D triangle normal ratio."""
    if gentle:
        bright = np.clip(1.0 + (diffuse_ratio - 1.0) * 0.22, 0.85, 1.09)
        warm = np.clip((diffuse_ratio - 1.0) * 0.45, 0.0, 1.0)[..., None]
        cool = np.clip((1.0 - diffuse_ratio) * 0.55, 0.0, 1.0)[..., None]
        tint = (
            1.0
            + warm * np.array([0.02, 0.00, -0.04], dtype=np.float32)
            + cool * np.array([-0.05, -0.02, 0.03], dtype=np.float32)
        )
    else:
        bright = np.clip(1.0 + (diffuse_ratio - 1.0) * 0.34, 0.76, 1.12)
        warm = np.clip((diffuse_ratio - 1.0) * 0.75, 0.0, 1.0)[..., None]
        cool = np.clip((1.0 - diffuse_ratio) * 0.90, 0.0, 1.0)[..., None]
        tint = (
            1.0
            + warm * np.array([0.04, 0.01, -0.06], dtype=np.float32)
            + cool * np.array([-0.09, -0.05, 0.05], dtype=np.float32)
        )
    return np.clip(rgb * bright[..., None] * tint, 0.0, 255.0)


def render_slope_variant(
    slope_mask: int,
    mode: str,
    rock_padded: np.ndarray,
    rock_s: int,
    base_padded: np.ndarray,
    base_s: int,
    base_k: int,
    snow_padded: np.ndarray | None = None,
    snow_s: int = 0,
    uv_shift: Tuple[float, float] = (0.0, 0.0),
) -> Image.Image:
    """Render a 136x104 3D-shaded sloped or 50% diagonal isometric terrain tile."""
    d_t = (slope_mask >> 0) & 1
    d_r = (slope_mask >> 1) & 1
    d_b = (slope_mask >> 2) & 1
    d_l = (slope_mask >> 3) & 1

    v3 = {
        "T": (-0.5, -0.5, float(d_t)),
        "R": (0.5, -0.5, float(d_r)),
        "B": (0.5, 0.5, float(d_b)),
        "L": (-0.5, 0.5, float(d_l)),
    }
    v2 = {
        "T": (float(CENTER_X), float(SLOPE_CENTER_Y - HALF_H - d_t * STEP_PX)),
        "R": (float(CENTER_X + HALF_W), float(SLOPE_CENTER_Y - d_r * STEP_PX)),
        "B": (float(CENTER_X), float(SLOPE_CENTER_Y + HALF_H - d_b * STEP_PX)),
        "L": (float(CENTER_X - HALF_W), float(SLOPE_CENTER_Y - d_l * STEP_PX)),
    }

    if slope_mask in SPLIT_LR_MASKS:
        t1 = ("L", "T", "R")
        t2 = ("L", "R", "B")
        diag = ("L", "R")
    else:
        t1 = ("T", "R", "B")
        t2 = ("T", "B", "L")
        diag = ("T", "B")

    n1 = _tri_normal(v3[t1[0]], v3[t1[1]], v3[t1[2]])
    n2 = _tri_normal(v3[t2[0]], v3[t2[1]], v3[t2[2]])
    d1 = float(np.dot(n1, SLOPE_L_DIR)) / float(SLOPE_L_DIR[2])
    d2 = float(np.dot(n2, SLOPE_L_DIR)) / float(SLOPE_L_DIR[2])

    py, px = np.mgrid[0:SLOPE_H, 0:FRAME_W].astype(np.float32)

    w10, w11, w12 = _tri_bary(px, py, v2[t1[0]], v2[t1[1]], v2[t1[2]])
    in1 = (w10 >= -1e-4) & (w11 >= -1e-4) & (w12 >= -1e-4)

    w20, w21, w22 = _tri_bary(px, py, v2[t2[0]], v2[t2[1]], v2[t2[2]])
    in2 = (w20 >= -1e-4) & (w21 >= -1e-4) & (w22 >= -1e-4)

    u = np.where(
        in1,
        w10 * v3[t1[0]][0] + w11 * v3[t1[1]][0] + w12 * v3[t1[2]][0],
        w20 * v3[t2[0]][0] + w21 * v3[t2[1]][0] + w22 * v3[t2[2]][0],
    )
    v = np.where(
        in1,
        w10 * v3[t1[0]][1] + w11 * v3[t1[1]][1] + w12 * v3[t1[2]][1],
        w20 * v3[t2[0]][1] + w21 * v3[t2[1]][1] + w22 * v3[t2[2]][1],
    )
    z = np.where(
        in1,
        w10 * v3[t1[0]][2] + w11 * v3[t1[1]][2] + w12 * v3[t1[2]][2],
        w20 * v3[t2[0]][2] + w21 * v3[t2[1]][2] + w22 * v3[t2[2]][2],
    )

    inside = in1 | in2
    diag_dist, _ = _point_to_seg_dist_t(px, py, v2[diag[0]], v2[diag[1]])
    diag_blend = np.clip(diag_dist / 10.0, 0.0, 1.0)
    diag_blend = diag_blend * diag_blend * (3.0 - 2.0 * diag_blend)
    base_d = np.where(in1, d1, d2)
    avg_d = 0.5 * (d1 + d2)
    # Blend interior facet seam softly so slopes read as sculpted painted ridges, not origami
    diff_ratio = np.where(diag_dist < 10.0, avg_d * (1.0 - diag_blend) + base_d * diag_blend, base_d)
    diff_ratio = 0.72 * diff_ratio + 0.28 * avg_d

    # Seam-free 2.2px outward overdraw clamped onto the nearest outer edge
    outer_edges = (("T", "R"), ("R", "B"), ("B", "L"), ("L", "T"))
    best_dist = np.full_like(px, 1e6)
    out_u = u.copy()
    out_v = v.copy()
    out_z = z.copy()
    out_d = diff_ratio.copy()
    for a_k, b_k in outer_edges:
        ed, et = _point_to_seg_dist_t(px, py, v2[a_k], v2[b_k])
        closer = ed < best_dist
        best_dist = np.where(closer, ed, best_dist)
        eu = v3[a_k][0] + et * (v3[b_k][0] - v3[a_k][0])
        ev = v3[a_k][1] + et * (v3[b_k][1] - v3[a_k][1])
        ez = v3[a_k][2] + et * (v3[b_k][2] - v3[a_k][2])
        ediff = d1 if (a_k in t1 and b_k in t1) else d2
        ediff = 0.72 * ediff + 0.28 * avg_d
        out_u = np.where(closer, eu, out_u)
        out_v = np.where(closer, ev, out_v)
        out_z = np.where(closer, ez, out_z)
        out_d = np.where(closer, ediff, out_d)

    u = np.where(inside, u, out_u)
    v = np.where(inside, v, out_v)
    z = np.where(inside, z, out_z)
    diff_ratio = np.where(inside, diff_ratio, out_d)

    alpha = np.where(inside | (best_dist <= 1.6), 255.0, np.clip((2.3 - best_dist) / 0.7, 0.0, 1.0) * 255.0)
    visible = alpha > 0.5

    su, sv = uv_shift
    u_s = u + 0.5 + su
    v_s = v + 0.5 + sv

    # Sample seamless alpine granite at period 1.0 so adjacent tile borders match pixel-for-pixel
    rock_rgb = sample_periodic_bilinear(
        rock_padded,
        rock_s,
        u_s * rock_s,
        v_s * rock_s,
    )
    # Warm earthy Settlers-IV alpine granite tone (separates vividly from meadow & snow)
    rock_warm = np.array([0.96, 0.91, 0.84], dtype=np.float32)
    rock_rgb = np.clip(rock_rgb * rock_warm, 0.0, 255.0)
    # Subtle contour strata bands reinforce ridge topology without harsh lines
    strata = 1.0 - 0.055 * np.sin((z * 2.0 + 0.12 * np.sin(u * 2.0 * math.pi)) * math.pi * 2.0)
    rock_rgb = np.clip(rock_rgb * strata[..., None], 0.0, 255.0)

    # Strictly 1-periodic organic wobble so adjacent tile borders match pixel-for-pixel
    wobble = (
        0.075 * np.sin(2.0 * math.pi * u) * np.cos(2.0 * math.pi * v)
        + 0.040 * np.sin(4.0 * math.pi * u + 2.0 * math.pi * v)
    )

    if mode == "mountain":
        out_rgb = _apply_slope_lighting(rock_rgb, diff_ratio, gentle=False)
    elif mode == "snow":
        assert snow_padded is not None
        snow_rgb = sample_periodic_bilinear(
            snow_padded,
            snow_s,
            (u_s / 2.0) * snow_s,
            (v_s / 2.0) * snow_s,
        )
        snow_t = np.clip((z + wobble * 0.90 - 0.18) / 0.42, 0.0, 1.0)
        snow_t = snow_t * snow_t * (3.0 - 2.0 * snow_t)
        rock_lit = _apply_slope_lighting(rock_rgb, diff_ratio, gentle=False)
        snow_lit = _apply_slope_lighting(snow_rgb, diff_ratio, gentle=True)
        out_rgb = rock_lit * (1.0 - snow_t[..., None]) + snow_lit * snow_t[..., None]
    elif mode in ("foothill_grass", "foothill_forest"):
        base_rgb = sample_periodic_bilinear(
            base_padded,
            base_s,
            (u_s / float(base_k)) * base_s,
            (v_s / float(base_k)) * base_s,
        )
        eff_z = z + wobble
        rock_t = np.clip((eff_z - 0.08) / 0.48, 0.0, 1.0)
        rock_t = rock_t * rock_t * (3.0 - 2.0 * rock_t)

        # Warm-gray gravelly alpine scree band along the diagonal meadow->rock seam
        scree_band = np.clip(1.0 - np.abs(eff_z - 0.28) / 0.21, 0.0, 1.0)
        scree_rgb = np.clip(rock_rgb * 0.76 + base_rgb * 0.24 + np.array([10.0, 7.0, 0.0], dtype=np.float32), 0.0, 255.0)
        blended_unlit = base_rgb * (1.0 - rock_t[..., None]) + rock_rgb * rock_t[..., None]
        blended_unlit = blended_unlit * (1.0 - 0.36 * scree_band[..., None]) + scree_rgb * (0.36 * scree_band[..., None])

        # Flat grass stays neutrally lit (1.0); rock faces pick up 3D NW sun / SE shadow
        eff_diff = 1.0 + (diff_ratio - 1.0) * (0.14 + 0.86 * rock_t)
        out_rgb = _apply_slope_lighting(blended_unlit, eff_diff, gentle=False)
    else:  # "grass" rolling hill
        base_rgb = sample_periodic_bilinear(
            base_padded,
            base_s,
            (u_s / float(base_k)) * base_s,
            (v_s / float(base_k)) * base_s,
        )
        out_rgb = _apply_slope_lighting(base_rgb, diff_ratio, gentle=True)

    out_rgb = np.where(visible[..., None], out_rgb, 0.0)
    rgba = np.dstack([np.clip(out_rgb, 0, 255).astype(np.uint8), np.clip(alpha, 0, 255).astype(np.uint8)])
    return Image.fromarray(rgba, "RGBA")


def make_textured_edge_blend(
    side: str,
    tex_padded: np.ndarray,
    S: int,
    width_px: int = 20,
    foam_frame: int = -1,
) -> Image.Image:
    """Organic wavy feathered biome/beach blend sampled from a real seamless texture."""
    pts = diamond_pts(CENTER_X, CENTER_Y, HALF_W + 3, HALF_H + 2)
    edges = {
        "n": (pts[0], pts[1]),
        "e": (pts[1], pts[2]),
        "s": (pts[2], pts[3]),
        "w": (pts[3], pts[0]),
    }
    p1, p2 = edges[side]
    mx = (p1[0] + p2[0]) * 0.5
    my = (p1[1] + p2[1]) * 0.5
    nx = CENTER_X - mx
    ny = CENTER_Y - my
    nlen = max(1.0, math.hypot(nx, ny))
    nx /= nlen
    ny /= nlen

    if foam_frame >= 0:
        img = Image.new("RGBA", (FRAME_W, FLAT_H), (0, 0, 0, 0))
        draw = ImageDraw.Draw(img)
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
            draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(242, 252, 255, foam_alpha))
            cx2 = bx + nx * (wave_push + 5.5 + scallop)
            cy2 = by + ny * (wave_push + 5.5 + scallop)
            draw.ellipse([cx2 - rx * 0.8, cy2 - ry * 0.8, cx2 + rx * 0.8, cy2 + ry * 0.8], fill=(168, 232, 248, 95))
        img = img.filter(ImageFilter.GaussianBlur(radius=1.2))
        a_ch = np.asarray(img.getchannel("A")).astype(np.float32)
        rgb = np.asarray(img)[..., :3].astype(np.float32)
    else:
        mask_img = Image.new("L", (FRAME_W, FLAT_H), 0)
        md = ImageDraw.Draw(mask_img)
        for i in range(11):
            t = i / 10.0
            bx = p1[0] + (p2[0] - p1[0]) * t
            by = p1[1] + (p2[1] - p1[1]) * t
            wobble = math.sin(t * math.pi * 2.5 + len(side)) * 2.5
            rad = width_px * (0.56 + 0.15 * math.sin(t * math.pi))
            cx = bx + nx * (rad * 0.34 + wobble * 0.4)
            cy = by + ny * (rad * 0.34 + wobble * 0.4)
            md.ellipse([cx - rad, cy - rad * 0.58, cx + rad, cy + rad * 0.58], fill=232)
        mask_img = mask_img.filter(ImageFilter.GaussianBlur(radius=3.8))
        a_ch = np.asarray(mask_img).astype(np.float32)
        u, v = _iso_uv_grid(FRAME_W, FLAT_H)
        rgb = sample_periodic_bilinear(tex_padded, S, (u + 0.5) * S * 0.5, (v + 0.5) * S * 0.5)

    clip_mask = Image.new("L", (FRAME_W, FLAT_H), 0)
    ImageDraw.Draw(clip_mask).polygon(pts, fill=255)
    clipped_a = np.where(np.asarray(clip_mask) > 0, a_ch, 0.0).astype(np.uint8)
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), clipped_a]), "RGBA")


R_STONE_UV = 0.16
R_DIRT_UV = 0.215


def _seg_dist(
    u: np.ndarray,
    v: np.ndarray,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
) -> np.ndarray:
    vx = x1 - x0
    vy = y1 - y0
    len_sq = vx * vx + vy * vy
    if len_sq <= 1e-8:
        return np.hypot(u - x0, v - y0)
    t = np.clip(((u - x0) * vx + (v - y0) * vy) / len_sq, 0.0, 1.0)
    px = x0 + t * vx
    py = y0 + t * vy
    return np.hypot(u - px, v - py)


def _shade_road_sdf(
    tex_padded: np.ndarray,
    S: int,
    u: np.ndarray,
    v: np.ndarray,
    dist: np.ndarray,
    stone: bool,
    seed: int,
    clip_alpha: np.ndarray,
) -> Image.Image:
    scale = 1.45 if stone else 1.10
    rgb = sample_periodic_bilinear(
        tex_padded,
        S,
        (u + 0.5) * S * scale,
        (v + 0.5) * S * scale,
    )

    # Edge-safe organic wobble that smoothly vanishes at tile borders (|u|=0.5 or |v|=0.5)
    interior = np.clip(1.0 - (2.0 * np.abs(u)) ** 4, 0.0, 1.0) * np.clip(1.0 - (2.0 * np.abs(v)) ** 4, 0.0, 1.0)
    wobble_amp = 0.014 if stone else 0.020
    wobble = (
        np.sin(u * 13.7 + v * 9.3 + seed * 1.1) * 0.65
        + np.cos(u * 21.1 - v * 17.5 + seed * 2.3) * 0.35
    ) * wobble_amp * interior
    eff_d = dist + wobble

    if stone:
        edge = np.clip((R_STONE_UV + 0.025 - eff_d) / 0.050, 0.0, 1.0)
        rim_t = np.clip((eff_d - (R_STONE_UV - 0.045)) / 0.070, 0.0, 1.0)
        rgb = rgb * (1.0 - 0.22 * rim_t)[..., None]
        a = edge * 245.0 * clip_alpha
    else:
        edge = np.clip((R_DIRT_UV + 0.045 - eff_d) / 0.120, 0.0, 1.0) ** 1.15
        a = edge * 215.0 * clip_alpha

    rgba = np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), np.clip(a, 0, 255).astype(np.uint8)])
    return Image.fromarray(rgba, "RGBA")


def make_textured_road_tile(tex_padded: np.ndarray, S: int, mask: int, stone: bool) -> Image.Image:
    u, v = _iso_uv_grid(FRAME_W, FLAT_H)

    if mask == 0:
        dist = np.hypot(u, v)
    elif mask == 3:  # N + E smooth C1 curve around (0.5, -0.5)
        dist = np.abs(np.hypot(u - 0.5, v + 0.5) - 0.5)
    elif mask == 6:  # E + S smooth C1 curve around (0.5, 0.5)
        dist = np.abs(np.hypot(u - 0.5, v - 0.5) - 0.5)
    elif mask == 12:  # S + W smooth C1 curve around (-0.5, 0.5)
        dist = np.abs(np.hypot(u + 0.5, v - 0.5) - 0.5)
    elif mask == 9:  # W + N smooth C1 curve around (-0.5, -0.5)
        dist = np.abs(np.hypot(u + 0.5, v + 0.5) - 0.5)
    else:
        dist = np.full_like(u, 10.0)
        rays = (
            (1, 0.0, -0.56),
            (2, 0.56, 0.0),
            (4, 0.0, 0.56),
            (8, -0.56, 0.0),
        )
        for bit, ex, ey in rays:
            if mask & bit:
                dist = np.minimum(dist, _seg_dist(u, v, 0.0, 0.0, ex, ey))

    clip_alpha = np.clip((0.525 - np.maximum(np.abs(u), np.abs(v))) / 0.03, 0.0, 1.0)
    return _shade_road_sdf(tex_padded, S, u, v, dist, stone, seed=mask, clip_alpha=clip_alpha)


def make_textured_road_diag(tex_padded: np.ndarray, S: int, diag: str, stone: bool) -> Image.Image:
    u, v = _iso_uv_grid(FRAME_W, FLAT_H)
    dirs = {
        "ne": (1.0, -1.0, 21),
        "se": (1.0, 1.0, 22),
        "sw": (-1.0, 1.0, 23),
        "nw": (-1.0, -1.0, 24),
    }
    dx, dy, seed = dirs[diag]
    dist = _seg_dist(u, v, 0.0, 0.0, 0.62 * dx, 0.62 * dy)
    r = R_STONE_UV if stone else R_DIRT_UV
    hub_cut = np.clip((np.hypot(u, v) - r * 0.72) / (r * 0.45), 0.0, 1.0)
    proj = u * dx + v * dy
    diag_clip = np.clip((1.04 - proj) / 0.06, 0.0, 1.0)
    clip_alpha = hub_cut * diag_clip
    return _shade_road_sdf(tex_padded, S, u, v, dist, stone, seed=seed, clip_alpha=clip_alpha)


def add_water_glints(img: Image.Image, anim_frame: int) -> Image.Image:
    """Add delicate sparkling sunlight glints onto painted water frames."""
    out = img.copy()
    exp_pts = diamond_pts(CENTER_X, CENTER_Y, HALF_W + 3, HALF_H + 2)
    mask = Image.new("L", (FRAME_W, FLAT_H), 0)
    ImageDraw.Draw(mask).polygon(exp_pts, fill=255)

    glints = Image.new("RGBA", (FRAME_W, FLAT_H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glints)
    for sp_i in range(5):
        phase = anim_frame * (math.pi / 3.0) + sp_i * 1.4
        alpha = int(125 + 75 * math.sin(phase))
        sx = 32 + ((sp_i * 27 + anim_frame * 15) % 72)
        sy = 20 + ((sp_i * 17 + anim_frame * 5) % 32)
        gd.ellipse([sx - 3, sy - 1, sx + 3, sy + 1], fill=(246, 252, 255, alpha))
    glints = glints.filter(ImageFilter.GaussianBlur(radius=0.7))

    # Clip glints to diamond
    clipped = Image.new("RGBA", (FRAME_W, FLAT_H), (0, 0, 0, 0))
    clipped.paste(glints, (0, 0), mask)
    return Image.alpha_composite(out, clipped)


def make_fog_unexplored() -> Image.Image:
    w, h = 240, 156
    cx, cy = w // 2, h // 2
    img = Image.new("RGBA", (w, h), (17, 30, 42, 0))
    d = ImageDraw.Draw(img)
    outer = diamond_pts(cx, cy, HALF_W + 10, HALF_H + 5)
    d.polygon(outer, fill=(17, 30, 42, 240))
    blurred = img.filter(ImageFilter.GaussianBlur(radius=22))

    core = Image.new("RGBA", (w, h), (17, 30, 42, 0))
    cd = ImageDraw.Draw(core)
    cd.polygon(diamond_pts(cx, cy, HALF_W - 14, HALF_H - 7), fill=(17, 30, 42, 255))
    core = core.filter(ImageFilter.GaussianBlur(radius=10))
    return Image.alpha_composite(blurred, core)


def make_fog_shroud() -> Image.Image:
    w, h = 176, 108
    cx, cy = w // 2, h // 2
    img = Image.new("RGBA", (w, h), (16, 29, 43, 0))
    d = ImageDraw.Draw(img)
    d.polygon(diamond_pts(cx, cy, HALF_W + 4, HALF_H + 2), fill=(16, 29, 43, 102))
    return img.filter(ImageFilter.GaussianBlur(radius=12))


def build_terrain_atlas() -> Dict[str, Image.Image]:
    frames: Dict[str, Image.Image] = {}
    t_dir = ART_DIR / "terrain"

    loaded: Dict[str, Tuple[np.ndarray, int]] = {}
    for name in (
        "grass", "forest", "mountain", "desert", "snow", "swamp",
        "water", "deep_water", "sand", "road_stone", "road_dirt",
    ):
        if name in ("water", "deep_water"):
            flatten, sigma = 0.94, 22.0
        elif name == "road_stone":
            flatten, sigma = 0.20, 50.0
        else:
            flatten, sigma = 0.68, 50.0
        arr = make_seamless_texture(t_dir / f"{name}.webp", flatten_illumination=flatten, flatten_sigma=sigma)
        loaded[name] = (pad_periodic(arr, 2), arr.shape[0])

    def emit_grid(prefix: str, key: str, K: int):
        pad_arr, S = loaded[key]
        for iy in range(K):
            for ix in range(K):
                frames[f"{prefix}_{iy * K + ix}"] = render_diamond_variant(pad_arr, S, ix, iy, K)

    emit_grid("grass", "grass", 4)     # grass_0..15
    emit_grid("forest", "forest", 3)   # forest_0..8
    emit_grid("desert", "desert", 2)   # desert_0..3
    emit_grid("swamp", "swamp", 2)     # swamp_0..3

    mtn_arr, mtn_s = loaded["mountain"]
    snow_arr, snow_s = loaded["snow"]
    grass_arr, grass_s = loaded["grass"]
    for_arr, for_s = loaded["forest"]

    mtn_warm = np.clip(mtn_arr * np.array([0.96, 0.91, 0.84], dtype=np.float32), 0.0, 255.0)
    # Match flat mountain_0..8 and snow_0..3 to K=1 seamless edges so slopes & peaks join with zero seam
    for iy in range(3):
        for ix in range(3):
            frames[f"mountain_{iy * 3 + ix}"] = render_diamond_variant(mtn_warm, mtn_s, 0, 0, 1)
    emit_grid("snow", "snow", 2)          # flat snow_0..3 (136x96)

    straight_flanks = (3, 6, 9, 12)
    for mask in range(1, 15):
        frames[f"mtn_slope_{mask}"] = render_slope_variant(
            mask, "mountain", mtn_arr, mtn_s, mtn_arr, mtn_s, 3,
        )
        frames[f"snow_slope_{mask}"] = render_slope_variant(
            mask, "snow", mtn_arr, mtn_s, snow_arr, snow_s, 2, snow_padded=snow_arr, snow_s=snow_s,
        )
        frames[f"foothill_grass_{mask}"] = render_slope_variant(
            mask, "foothill_grass", mtn_arr, mtn_s, grass_arr, grass_s, 4,
        )
        frames[f"foothill_forest_{mask}"] = render_slope_variant(
            mask, "foothill_forest", mtn_arr, mtn_s, for_arr, for_s, 3,
        )
        frames[f"grass_slope_{mask}"] = render_slope_variant(
            mask, "grass", mtn_arr, mtn_s, grass_arr, grass_s, 4,
        )
        if mask in straight_flanks:
            frames[f"mtn_slope_{mask}_b"] = render_slope_variant(
                mask, "mountain", mtn_arr, mtn_s, mtn_arr, mtn_s, 3,
            )
            frames[f"foothill_grass_{mask}_b"] = render_slope_variant(
                mask, "foothill_grass", mtn_arr, mtn_s, grass_arr, grass_s, 4,
            )

    wat_arr, wat_s = loaded["water"]
    dw_arr, dw_s = loaded["deep_water"]
    for f in range(6):
        w_tile = render_diamond_variant(wat_arr, wat_s, 0, 0, 1, shift_u=f / 6.0, shift_v=f / 12.0)
        dw_tile = render_diamond_variant(dw_arr, dw_s, 0, 0, 1, shift_u=f / 6.0, shift_v=f / 12.0)
        frames[f"water_{f}"] = add_water_glints(w_tile, f)
        frames[f"deep_water_{f}"] = add_water_glints(dw_tile, f)

    sand_arr, sand_s = loaded["sand"]
    frames["sand_0"] = render_diamond_variant(sand_arr, sand_s, 0, 0, 1)
    for_arr, for_s = loaded["forest"]
    for side in ("n", "e", "s", "w"):
        frames[f"shore_sand_{side}"] = make_textured_edge_blend(side, sand_arr, sand_s, width_px=21)
        frames[f"forest_edge_{side}"] = make_textured_edge_blend(side, for_arr, for_s, width_px=18)
        frames[f"scree_edge_{side}"] = make_textured_edge_blend(side, mtn_arr, mtn_s, width_px=17)
        frames[f"deep_edge_{side}"] = make_textured_edge_blend(side, wat_arr, wat_s, width_px=19)
        for ff in range(3):
            frames[f"shore_foam_{side}_{ff}"] = make_textured_edge_blend(side, sand_arr, sand_s, foam_frame=ff)

    rs_arr, rs_s = loaded["road_stone"]
    rd_arr, rd_s = loaded["road_dirt"]
    for mask in range(16):
        frames[f"road_stone_{mask}"] = make_textured_road_tile(rs_arr, rs_s, mask, stone=True)
        frames[f"road_dirt_{mask}"] = make_textured_road_tile(rd_arr, rd_s, mask, stone=False)
    for diag in ("ne", "se", "sw", "nw"):
        frames[f"road_stone_{diag}"] = make_textured_road_diag(rs_arr, rs_s, diag, stone=True)
        frames[f"road_dirt_{diag}"] = make_textured_road_diag(rd_arr, rd_s, diag, stone=False)
    frames["road_stone"] = frames["road_stone_0"]
    frames["road_dirt"] = frames["road_dirt_0"]

    frames["fog_unexplored"] = make_fog_unexplored()
    frames["fog_shroud"] = make_fog_shroud()
    return frames


# ───────────────────────────────────────────────────────────────────────────
# 2. PAINTERLY NATURE, SCATTER PROPS, WHEAT, WILDLIFE & SIGNPOSTS
# ───────────────────────────────────────────────────────────────────────────

def _fit_cutout(path: Path, max_w: int, max_h: int) -> Image.Image:
    im = Image.open(path).convert("RGBA")
    s = min(max_w / im.width, max_h / im.height)
    nw = max(1, int(round(im.width * s)))
    nh = max(1, int(round(im.height * s)))
    return im.resize((nw, nh), Image.LANCZOS)


def _shear_sway(src: Image.Image, top_dx: float) -> Image.Image:
    """Height-weighted horizontal breeze sway anchored strictly at the bottom trunk base."""
    if abs(top_dx) < 0.1:
        return src
    w, h = src.size
    arr = np.asarray(src)
    out = np.zeros_like(arr)
    for y in range(h):
        # 0 at bottom (y=h-1), 1 at top (y=0), smoothly squared near base so roots never slide
        t = ((h - 1 - y) / max(1.0, h - 1.0)) ** 1.35
        dx = top_dx * t
        x_src = np.arange(w, dtype=np.float32) - dx
        for c in range(4):
            out[y, :, c] = ndimage.map_coordinates(arr[y, :, c], [x_src], order=1, mode="constant", cval=0.0)
    return Image.fromarray(out, "RGBA")


def make_painted_tree(kind: str, sway_frame: int) -> Image.Image:
    fw, fh = 168, 196
    cx, base_y = fw // 2, 170  # matches 196 * 0.87 = 170.5
    canvas = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))

    # Soft ground contact shadow under trunk
    shad = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    ImageDraw.Draw(shad).ellipse([cx - 34, base_y - 12, cx + 34, base_y + 13], fill=(14, 24, 12, 85))
    shad = shad.filter(ImageFilter.GaussianBlur(radius=4.5))
    canvas.alpha_composite(shad)

    max_w = 152 if kind in ("oak", "palm") else 118
    cut = _fit_cutout(ART_DIR / "nature" / f"{kind}.webp", max_w, 162)
    sway_dx = (-3.0, -1.0, 2.0, 0.0)[sway_frame % 4]
    padded_cut = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    px = (fw - cut.width) // 2
    py = max(2, base_y - cut.height + 6)
    padded_cut.paste(cut, (px, py))
    swayed = _shear_sway(padded_cut, sway_dx)
    return Image.alpha_composite(canvas, swayed)


def make_painted_prop(
    name: str,
    fw: int,
    fh: int,
    anchor_y_ratio: float,
    sway_dx: float = 0.0,
    shadow_rx: int = 24,
) -> Image.Image:
    cx = fw // 2
    by = int(round(fh * anchor_y_ratio))
    canvas = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    shad = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    ImageDraw.Draw(shad).ellipse([cx - shadow_rx, by - shadow_rx // 2, cx + shadow_rx, by + shadow_rx // 2], fill=(16, 26, 14, 78))
    shad = shad.filter(ImageFilter.GaussianBlur(radius=3.5))
    canvas.alpha_composite(shad)

    cut = _fit_cutout(ART_DIR / "nature" / f"{name}.webp", fw - 10, fh - 10)
    layer = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    py = max(2, min(fh - cut.height - 2, by - cut.height + max(6, cut.height // 5)))
    layer.paste(cut, ((fw - cut.width) // 2, py))
    if abs(sway_dx) > 0.1:
        layer = _shear_sway(layer, sway_dx)
    return Image.alpha_composite(canvas, layer)


def make_painted_wildlife(kind: str, frame: int) -> Image.Image:
    fw, fh = 64, 64
    canvas = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    cut = _fit_cutout(ART_DIR / "nature" / f"{kind}.webp", 48, 48)

    if kind in ("deer", "sheep"):
        shad = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
        ImageDraw.Draw(shad).ellipse([18, 44, 46, 56], fill=(16, 24, 14, 75))
        shad = shad.filter(ImageFilter.GaussianBlur(radius=2.5))
        canvas.alpha_composite(shad)
        bob = 0 if frame == 0 else -2
        tilt = 0.0 if frame == 0 else 2.5
        anim = cut.rotate(tilt, resample=Image.BICUBIC, expand=True)
        canvas.alpha_composite(anim, ((fw - anim.width) // 2, max(2, 52 - anim.height + bob)))
    elif kind == "bird":
        vy = 1.0 if frame == 0 else 0.78
        wing = cut.resize((cut.width, max(8, int(round(cut.height * vy)))), Image.LANCZOS)
        dy = 0 if frame == 0 else 3
        canvas.alpha_composite(wing, ((fw - wing.width) // 2, (fh - wing.height) // 2 + dy))
    elif kind == "butterfly":
        hx = 1.0 if frame == 0 else 0.62
        wing = cut.resize((max(6, int(round(cut.width * hx))), cut.height), Image.LANCZOS)
        canvas.alpha_composite(wing, ((fw - wing.width) // 2, (fh - wing.height) // 2))
    return canvas


def make_wheat_stages() -> Dict[str, Image.Image]:
    """Derive 4 progressive isometric wheat field growth stages from painted n_wheat."""
    src = Image.open(ART_DIR / "nature" / "wheat.webp").convert("RGBA")
    # Crop inner rectangle centered on wheat patch, stretch onto 136x96 diamond
    diamond_mask = Image.new("L", (FRAME_W, FLAT_H), 0)
    ImageDraw.Draw(diamond_mask).polygon(diamond_pts(CENTER_X, CENTER_Y, HALF_W - 4, HALF_H - 2), fill=255)
    diamond_mask = diamond_mask.filter(ImageFilter.GaussianBlur(radius=1.5))

    base_fit = src.resize((FRAME_W - 6, FLAT_H - 12), Image.LANCZOS)
    full = Image.new("RGBA", (FRAME_W, FLAT_H), (0, 0, 0, 0))
    full.paste(base_fit, (3, 4))

    arr = np.asarray(full).astype(np.float32)
    mask_a = np.asarray(diamond_mask).astype(np.float32) / 255.0

    # Derive stages by tinting & adjusting stalk height: 0=young green shoots -> 3=lush golden ripe
    stages: Dict[str, Image.Image] = {}
    specs = [
        (0.42, (0.58, 0.96, 0.44), 0.78),  # Stage 0: fresh short green shoots
        (0.65, (0.72, 1.02, 0.48), 0.92),  # Stage 1: growing green stalks
        (0.84, (0.94, 1.02, 0.62), 0.98),  # Stage 2: ripening yellow-green wheat
        (1.00, (1.02, 1.00, 0.96), 1.00),  # Stage 3: lush golden ripe wheat
    ]
    for st, (kr, kg, kb), alpha_scale in specs:
        scaled_h = max(16, int(round(src.height * (0.45 + 0.55 * st))))
        fit_st = src.resize((FRAME_W - 8, max(28, int(round((FLAT_H - 14) * (0.60 + 0.40 * st))))), Image.LANCZOS)
        can = Image.new("RGBA", (FRAME_W, FLAT_H), (0, 0, 0, 0))
        can.paste(fit_st, (4, CENTER_Y + HALF_H - fit_st.height - 6))
        a = np.asarray(can).astype(np.float32)
        a[..., 0] = np.clip(a[..., 0] * kr, 0, 255)
        a[..., 1] = np.clip(a[..., 1] * kg, 0, 255)
        a[..., 2] = np.clip(a[..., 2] * kb, 0, 255)
        a[..., 3] = np.clip(a[..., 3] * mask_a * alpha_scale, 0, 255)
        stages[f"wheat_{len(stages)}"] = Image.fromarray(a.astype(np.uint8), "RGBA")
    return stages


def make_signpost(color: Tuple[int, int, int], empty: bool = False) -> Image.Image:
    w, h = 48, 60
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, by = 24, 50
    d.ellipse([cx - 10, by - 4, cx + 10, by + 4], fill=(16, 24, 14, 85))
    d.rectangle([cx - 2, by - 32, cx + 2, by], fill=(122, 82, 46, 255), outline=OUTLINE)
    if empty:
        d.line([(cx - 9, by - 29), (cx + 9, by - 15)], fill=(196, 68, 56, 255), width=3)
        d.line([(cx + 9, by - 29), (cx - 9, by - 15)], fill=(196, 68, 56, 255), width=3)
    else:
        d.rounded_rectangle([cx - 12, by - 38, cx + 12, by - 19], radius=3, fill=(238, 222, 186, 255), outline=OUTLINE)
        d.ellipse([cx - 6, by - 34, cx + 6, by - 23], fill=(*color, 255), outline=OUTLINE)
        d.ellipse([cx - 3, by - 32, cx + 1, by - 28], fill=(255, 250, 232, 180))
    return img


BORDER_STONE_COLORS: Dict[int, Tuple[float, float, float]] = {
    1: (0.90, 0.30, 0.27),  # Crimson (original painted pigment)
    2: (0.24, 0.59, 0.98),  # Azure
    3: (0.18, 0.78, 0.48),  # Emerald
    4: (0.96, 0.72, 0.22),  # Gold
}


def make_painted_border_stone(variant: int, player_id: int) -> Image.Image:
    """Create a crisp @2x Settlers-IV-style painted Grenzstein (44x52) with player-colored heraldic band."""
    fw, fh = 44, 52
    cx, by = fw // 2, 44  # anchor (0.5, 0.85) -> 52 * 0.85 = 44.2

    src = Image.open(ART_DIR / "nature" / f"border_stone_{variant}.webp").convert("RGBA")
    arr = np.asarray(src).astype(np.float32) / 255.0
    h_src, w_src = arr.shape[:2]
    r, g, b, a = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]

    # Softly neutralize any faint magenta/pink soil tint in bottom 14% grass fringe
    ys = np.linspace(0.0, 1.0, h_src, dtype=np.float32)[:, None]
    bottom_fringe = np.clip((ys - 0.84) / 0.10, 0.0, 1.0)
    pinkish = np.clip(((r - g) - 0.05) / 0.12, 0.0, 1.0) * bottom_fringe
    if np.any(pinkish > 0.01):
        neutral = (r * 0.35 + g * 0.45 + b * 0.20) * 0.85
        arr[..., 0] = r * (1.0 - pinkish) + neutral * pinkish
        arr[..., 2] = b * (1.0 - pinkish) + neutral * 0.88 * pinkish
        r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]

    # Recolor ONLY the saturated crimson-red heraldic band/shield/cap on upper 72% for players 2..4
    if player_id != 1 and player_id in BORDER_STONE_COLORS:
        max_c = np.maximum(np.maximum(r, g), b)
        min_c = np.minimum(np.minimum(r, g), b)
        sat = (max_c - min_c) / (max_c + 1e-5)
        red_excess = r - np.maximum(g, b)
        upper_mask = np.clip((0.76 - ys) / 0.14, 0.0, 1.0)
        w_red = (
            np.clip((red_excess - 0.06) / 0.14, 0.0, 1.0)
            * np.clip((sat - 0.24) / 0.18, 0.0, 1.0)
            * upper_mask
            * (a > 0.05).astype(np.float32)
        )
        tr, tg, tb = BORDER_STONE_COLORS[player_id]
        shade = np.clip(max_c / 0.82, 0.14, 1.18)
        spec = np.clip((min_c / (max_c + 1e-5) - 0.14) * 1.45, 0.0, 0.72)
        nr = np.clip(tr * shade * (1.0 - spec * 0.62) + spec * 0.62, 0.0, 1.0)
        ng = np.clip(tg * shade * (1.0 - spec * 0.62) + spec * 0.62, 0.0, 1.0)
        nb = np.clip(tb * shade * (1.0 - spec * 0.62) + spec * 0.62, 0.0, 1.0)
        arr[..., 0] = r * (1.0 - w_red) + nr * w_red
        arr[..., 1] = g * (1.0 - w_red) + ng * w_red
        arr[..., 2] = b * (1.0 - w_red) + nb * w_red

    recolored = Image.fromarray(np.clip(arr * 255.0, 0, 255).astype(np.uint8), "RGBA")
    s = min(32 / recolored.width, 38 / recolored.height)
    nw = max(1, int(round(recolored.width * s)))
    nh = max(1, int(round(recolored.height * s)))
    cut = recolored.resize((nw, nh), Image.LANCZOS)

    canvas = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    shad = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    ImageDraw.Draw(shad).ellipse([cx - 13, by - 5, cx + 13, by + 5], fill=(16, 24, 14, 92))
    shad = shad.filter(ImageFilter.GaussianBlur(radius=2.0))
    canvas.alpha_composite(shad)

    py = max(2, by - cut.height + 3)
    canvas.alpha_composite(cut, ((fw - cut.width) // 2, py))
    return canvas


def build_nature_atlas() -> Dict[str, Image.Image]:
    frames: Dict[str, Image.Image] = {}
    for kind in ("oak", "pine", "palm", "birch"):
        for f in range(4):
            frames[f"{kind}_{f}"] = make_painted_tree(kind, f)

    frames["rock_0"] = make_painted_prop("rock_0", 112, 100, 0.78, shadow_rx=34)
    frames["rock_1"] = make_painted_prop("rock_1", 112, 100, 0.78, shadow_rx=32)
    frames["meadow_bush"] = make_painted_prop("meadow_bush", 84, 84, 0.74, shadow_rx=26)
    frames["mossy_stones"] = make_painted_prop("mossy_stones", 76, 68, 0.74, shadow_rx=24)
    frames["fallen_log"] = make_painted_prop("fallen_log", 92, 72, 0.72, shadow_rx=28)
    frames["stump"] = make_painted_prop("stump", 68, 58, 0.74, shadow_rx=20)
    frames["sapling"] = make_painted_prop("sapling", 72, 86, 0.80, shadow_rx=14)

    for skind, r in (("tuft_flowers", 0.72), ("tuft_fern", 0.72), ("shore_reeds", 0.74)):
        for f in range(2):
            dx = -1.8 if f == 0 else 1.8
            frames[f"{skind}_{f}"] = make_painted_prop(skind, 80, 76, r, sway_dx=dx, shadow_rx=20)

    for wkind in ("deer", "sheep", "bird", "butterfly"):
        for f in range(2):
            frames[f"{wkind}_{f}"] = make_painted_wildlife(wkind, f)

    frames.update(make_wheat_stages())

    frames["sign_coal"] = make_signpost((44, 48, 56))
    frames["sign_iron"] = make_signpost((172, 114, 72))
    frames["sign_gold"] = make_signpost((248, 206, 64))
    frames["sign_empty"] = make_signpost((180, 70, 70), empty=True)

    for player_id in (1, 2, 3, 4):
        for variant in range(3):
            frames[f"border_stone_p{player_id}_{variant}"] = make_painted_border_stone(variant, player_id)
    return frames


# ───────────────────────────────────────────────────────────────────────────
# 3. PAINTERLY 3-FACTION BUILDINGS, MONUMENTS & ATMOSPHERIC OVERLAYS
# ───────────────────────────────────────────────────────────────────────────

GRAND_BUILDINGS = {"castle", "fortress"}
MEDIUM_BUILDINGS = {
    "mill", "barracks", "storage", "farm", "smelter",
    "weaponsmith", "toolsmith", "residence_m", "sawmill", "bakery", "butcher", "ranch", "brewery", "tower",
}


def fit_building_to_frame(cut_path: Path, fw: int, fh: int, anchor_y: float = 0.78) -> Image.Image:
    im = Image.open(cut_path).convert("RGBA")
    s = min((fw - 8) / im.width, (fh - 12) / im.height)
    sw = max(1, int(round(im.width * s)))
    sh = max(1, int(round(im.height * s)))
    resized = im.resize((sw, sh), Image.LANCZOS)

    # Isometric ground center heuristic: ground patch center sits ~0.23*sw above image bottom
    base_cy = sh - 0.23 * sw
    paste_y = max(2, min(fh - sh - 2, int(round(fh * anchor_y - base_cy))))
    paste_x = (fw - sw) // 2

    canvas = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    canvas.paste(resized, (paste_x, paste_y))
    return canvas


def _neutralize_pink_soil_fringe(img: Image.Image, edge_only: bool = False) -> Image.Image:
    """Neutralize residual pinkish/magenta chroma spill on outer dirt/grass base fringes."""
    arr = np.asarray(img).astype(np.float32) / 255.0
    r, g, b, a = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]
    # Only touch the ground skirt area (lower 52% of frame) where chroma-key bounce lands on soil
    h_src = arr.shape[0]
    ys = np.linspace(0.0, 1.0, h_src, dtype=np.float32)[:, None]
    lower_mask = np.clip((ys - 0.48) / 0.14, 0.0, 1.0)
    if edge_only:
        dist = ndimage.distance_transform_edt(a > 0.15)
        edge_mask = np.clip((10.0 - dist) / 4.0, 0.0, 1.0)
        lower_mask = lower_mask * edge_mask
    pink_score = (np.minimum(r, b * 1.18) - g)
    # Match both bright magenta fringe and dusty rose/maroon soil bleed
    w_pink = np.clip((pink_score - 0.02) / 0.10, 0.0, 1.0) * lower_mask * (a > 0.02).astype(np.float32)
    if np.any(w_pink > 0.01):
        # Warm muted mossy-earth tone matching sunlit grass/dirt blend
        lum = 0.34 * r + 0.48 * g + 0.18 * b
        nr = np.clip(lum * 0.96, 0.0, 1.0)
        ng = np.clip(lum * 1.04, 0.0, 1.0)
        nb = np.clip(lum * 0.72, 0.0, 1.0)
        arr[..., 0] = r * (1.0 - w_pink) + nr * w_pink
        arr[..., 1] = g * (1.0 - w_pink) + ng * w_pink
        arr[..., 2] = b * (1.0 - w_pink) + nb * w_pink
    return Image.fromarray(np.clip(arr * 255.0, 0, 255).astype(np.uint8), "RGBA")


def _extract_portal_aperture_mask(gate_img: Image.Image) -> np.ndarray:
    """Measure the dark recessed archway interior directly from the fitted 264x256 portal_gate frame."""
    arr = np.asarray(gate_img).astype(np.float32)
    rgb, a = arr[..., :3], arr[..., 3]
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    dark = (a > 200) & (lum < 86)
    labels, n = ndimage.label(dark)
    best_lbl, best_sz = 0, 0
    for lbl in range(1, n + 1):
        ys, xs = np.where(labels == lbl)
        cy, cx = ys.mean(), xs.mean()
        if 96 < cx < 170 and 82 < cy < 172 and len(ys) > best_sz:
            best_sz = len(ys)
            best_lbl = lbl
    mask = labels == best_lbl
    mask = ndimage.binary_fill_holes(mask)
    # Trim cleanly along the slanted isometric cobblestone threshold plane (108,166)->(148,158)
    py, px = np.mgrid[0:gate_img.height, 0:gate_img.width].astype(np.float32)
    floor_y = 165.5 - (px - 108.0) * (7.5 / 40.0)
    mask &= (py <= floor_y)
    # Feather slightly so vortex energy blends organically inside the shadowed stone jambs
    soft = ndimage.gaussian_filter(mask.astype(np.float32), sigma=1.15)
    return np.clip(soft * 1.12, 0.0, 1.0)


def _make_brazier_flame_frame(f: int) -> Image.Image:
    """Hand-painted layered medieval brazier fire frame (40x56 @2x, anchor 0.5, 0.85)."""
    fw, fh = 40, 56
    cx, by = 20, 48
    img = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    phase = f * (math.pi * 0.5)
    sway1 = math.sin(phase) * 3.0
    sway2 = math.cos(phase + 0.8) * 2.2
    h_scale = 1.0 + 0.14 * math.sin(phase * 2.0 + 0.5)

    # Soft warm firelight aura
    aura = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    ad = ImageDraw.Draw(aura)
    ar = int(round(13 + 2.5 * math.sin(phase)))
    ad.ellipse([cx - ar, by - 14 - ar // 2, cx + ar, by + 4], fill=(255, 130, 32, 118))
    aura = aura.filter(ImageFilter.GaussianBlur(radius=3.8))
    img.alpha_composite(aura)

    # Outer orange flame body + curling side tongues
    body = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    bd = ImageDraw.Draw(body)
    top_y = by - int(round(27 * h_scale))
    bd.polygon(
        [
            (cx - 10, by - 3),
            (cx - 11 + sway2 * 0.5, by - 13),
            (cx - 5 + sway1 * 0.7, by - 21),
            (cx + sway1, top_y),
            (cx + 6 + sway2 * 0.6, by - 19),
            (cx + 11 + sway1 * 0.4, by - 12),
            (cx + 9, by - 3),
            (cx, by + 2),
        ],
        fill=(242, 98, 22, 232),
    )
    # Left & right flickering licks
    bd.polygon(
        [
            (cx - 8, by - 6),
            (cx - 13 + sway2, by - 17 - (f % 2) * 3),
            (cx - 6 + sway1 * 0.5, by - 14),
        ],
        fill=(255, 128, 30, 215),
    )
    bd.polygon(
        [
            (cx + 8, by - 7),
            (cx + 13 + sway1, by - 16 - ((f + 1) % 2) * 4),
            (cx + 5 + sway2 * 0.4, by - 13),
        ],
        fill=(255, 128, 30, 215),
    )
    body = body.filter(ImageFilter.GaussianBlur(radius=0.85))
    img.alpha_composite(body)

    # Golden-yellow mid flame
    mid = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    md = ImageDraw.Draw(mid)
    md.polygon(
        [
            (cx - 6, by - 3),
            (cx - 6 + sway2 * 0.4, by - 11),
            (cx + sway1 * 0.65, by - int(round(20 * h_scale))),
            (cx + 6 + sway1 * 0.3, by - 10),
            (cx + 5, by - 3),
            (cx, by + 1),
        ],
        fill=(255, 206, 62, 240),
    )
    mid = mid.filter(ImageFilter.GaussianBlur(radius=0.6))
    img.alpha_composite(mid)

    # White-cream hot core
    core = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    cd = ImageDraw.Draw(core)
    cd.ellipse([cx - 4 + int(sway2 * 0.2), by - 11, cx + 4 + int(sway2 * 0.2), by - 1], fill=(255, 250, 214, 245))
    core = core.filter(ImageFilter.GaussianBlur(radius=0.5))
    img.alpha_composite(core)

    # Rising glowing ember specks wrapping smoothly across frames 0..3
    ed = ImageDraw.Draw(img)
    for i in range(3):
        p = ((f * 0.25) + i * 0.33) % 1.0
        ex = cx + math.sin(phase + i * 2.1) * (4.0 + p * 4.5)
        ey = by - 16 - p * 26
        ea = int(round(230 * (1.0 - p)))
        er = 1.6 if p < 0.5 else 1.1
        ed.ellipse([ex - er, ey - er, ex + er, ey + er], fill=(255, 232, 130, ea))
    return img


def make_portal_gate_sprites(b_dir: Path) -> Dict[str, Image.Image]:
    """Generate painted Settlers-II-style Ancient Portal Gate & seamless animation frames."""
    sprites: Dict[str, Image.Image] = {}

    gate_raw = fit_building_to_frame(b_dir / "portal_gate.webp", 264, 256, anchor_y=0.78)
    gate = _neutralize_pink_soil_fringe(gate_raw)
    sprites["portal_gate"] = gate

    # 1. Exact aperture mask measured on the fitted 264x256 stone arch opening
    aperture_full = _extract_portal_aperture_mask(gate)

    # 2. Build 3-fold rotationally symmetric base vortex texture for seamless 8-frame loop (120 deg / 8 = 15 deg)
    vortex_src = Image.open(b_dir / "portal_vortex.webp").convert("RGBA")
    v_size = 160
    v_base = vortex_src.resize((v_size, v_size), Image.LANCZOS)
    v_accum = np.zeros((v_size, v_size, 2), dtype=np.float32)  # [lum, alpha]
    for k in range(3):
        rot = np.asarray(v_base.rotate(k * 120.0, resample=Image.BICUBIC)).astype(np.float32) / 255.0
        v_accum[..., 0] += rot[..., 0] * rot[..., 3]
        v_accum[..., 1] += rot[..., 3]
    v_alpha_raw = np.clip(v_accum[..., 1] / 2.25, 0.0, 1.0)
    # Increase spiral arm contrast so dark void peeks crisply between luminous energy ribbons
    v_alpha_sym = np.clip((v_alpha_raw - 0.14) / 0.72, 0.0, 1.0) ** 1.45
    v_lum_sym = np.where(v_accum[..., 1] > 1e-4, np.clip(v_accum[..., 0] / np.maximum(v_accum[..., 1], 1e-4), 0.0, 1.0), 0.9)
    sym_rgba = np.dstack([
        np.clip(0.55 + 0.45 * v_lum_sym, 0.0, 1.0),
        np.clip(0.55 + 0.45 * v_lum_sym, 0.0, 1.0),
        np.clip(0.62 + 0.38 * v_lum_sym, 0.0, 1.0),
        v_alpha_sym,
    ]) * 255.0
    sym_img = Image.fromarray(sym_rgba.astype(np.uint8), "RGBA")

    # Vortex crop box covering aperture + soft margin: x=100..158 (w=58), y=80..172 (h=92) -> center (129, 126)
    vx0, vy0, vx1, vy1 = 100, 80, 158, 172
    vw, vh = vx1 - vx0, vy1 - vy0
    ap_crop = aperture_full[vy0:vy1, vx0:vx1]
    yy, xx = np.mgrid[0:vh, 0:vw].astype(np.float32)
    vcx, vcy = vw * 0.5, vh * 0.5
    # Slight isometric tilt matching the 2:1 SW-facing arch opening
    dx_n = (xx - vcx) / (vw * 0.48)
    dy_n = ((yy - vcy) + (xx - vcx) * 0.16) / (vh * 0.48)
    r_ell = np.hypot(dx_n, dy_n)
    ang_g = np.arctan2(dy_n, dx_n)
    core_bloom = np.exp(-(r_ell ** 2) * 8.5)

    for f in range(8):
        angle = f * 15.0  # 8 * 15 = 120 deg -> exact wraparound on 3-fold vortex
        phase = 2.0 * math.pi * f / 8.0
        pulse = 1.0 + 0.05 * math.sin(phase)
        rot_f = sym_img.rotate(-angle, resample=Image.BICUBIC)
        # Warp square swirl smoothly onto elliptical vertical arch with mild breathing pulse
        sw_w = max(8, int(round(vw * 1.24 * pulse)))
        sw_h = max(8, int(round(vh * 1.12 * pulse)))
        scaled = rot_f.resize((sw_w, sw_h), Image.BICUBIC)
        layer = Image.new("RGBA", (vw, vh), (0, 0, 0, 0))
        layer.paste(scaled, ((vw - sw_w) // 2, (vh - sw_h) // 2))
        la = np.asarray(layer).astype(np.float32) / 255.0

        # Add crisp 3-arm rotating spiral wave highlight so every frame shows unmistakable swirl motion
        spiral_wave = 0.5 + 0.5 * np.sin(3.0 * ang_g + r_ell * 7.8 - phase)
        spiral_ribbons = (spiral_wave ** 2.4) * np.exp(-((r_ell - 0.52) ** 2) / 0.16)
        shimmer = 0.86 + 0.14 * math.cos(phase)
        out_a = np.clip((la[..., 3] * 0.88 + spiral_ribbons * 0.58 + core_bloom * 0.62 * shimmer) * ap_crop, 0.0, 1.0)
        # Deeper trough contrast with bright white spiral crests & starlight core
        lum = np.clip(0.62 + 0.30 * spiral_ribbons + 0.18 * la[..., 0] + core_bloom * 0.32, 0.0, 1.0)
        out_rgba = np.dstack([lum, lum, lum, out_a]) * 255.0
        sprites[f"portal_vortex_{f}"] = Image.fromarray(np.clip(out_rgba, 0, 255).astype(np.uint8), "RGBA")

    # 3. Pulsing arcane arch bounce glow + keystone & pediment medallion runes (4 seamless frames)
    # Crop box: x=92..196 (w=104), y=30..178 (h=148) -> center (144, 104)
    rx0, ry0, rx1, ry1 = 92, 30, 196, 178
    rw, rh = rx1 - rx0, ry1 - ry0
    outer_halo = ndimage.gaussian_filter(aperture_full, sigma=4.8)
    inner_trim = np.clip(aperture_full * 1.35, 0.0, 1.0)
    arch_rim = np.clip((outer_halo - inner_trim * 0.72) * 2.1, 0.0, 1.0)[ry0:ry1, rx0:rx1]

    ry_g, rx_g = np.mgrid[ry0:ry1, rx0:rx1].astype(np.float32)
    pediment_med = np.exp(-(((rx_g - 130.0) ** 2) / 52.0 + ((ry_g - 44.0) ** 2) / 68.0))
    keystone_glow = np.exp(-(((rx_g - 127.0) ** 2) / 48.0 + ((ry_g - 81.0) ** 2) / 48.0))
    side_sun_top = np.exp(-(((rx_g - 183.0) ** 2) / 36.0 + ((ry_g - 107.0) ** 2) / 46.0)) * 0.55
    side_sun_bot = np.exp(-(((rx_g - 183.0) ** 2) / 36.0 + ((ry_g - 163.0) ** 2) / 46.0)) * 0.55
    step_spill = np.exp(-(((rx_g - 126.0) ** 2) / 460.0 + ((ry_g - 166.0) ** 2) / 46.0)) * 0.65

    for f in range(4):
        ph = 2.0 * math.pi * f / 4.0
        p_arch = 0.72 + 0.28 * math.sin(ph)
        p_crest = 0.65 + 0.35 * math.sin(ph + 0.9)
        p_side = 0.55 + 0.45 * math.cos(ph + 0.4)
        glow_a = np.clip(
            arch_rim * 0.78 * p_arch
            + (pediment_med * 0.92 + keystone_glow * 0.95) * p_crest
            + (side_sun_top + side_sun_bot) * p_side
            + step_spill * p_arch,
            0.0,
            1.0,
        )
        rgba = np.dstack([
            np.full_like(glow_a, 245.0),
            np.full_like(glow_a, 248.0),
            np.full_like(glow_a, 255.0),
            glow_a * 255.0,
        ]).astype(np.uint8)
        sprites[f"portal_runes_{f}"] = Image.fromarray(rgba, "RGBA")

    # 4. Flickering stone brazier fire frames (4 seamless frames)
    for f in range(4):
        sprites[f"portal_flame_{f}"] = _make_brazier_flame_frame(f)

    return sprites


def build_buildings_atlas() -> Dict[str, Image.Image]:
    frames: Dict[str, Image.Image] = {}
    b_dir = ART_DIR / "buildings"

    frames.update(make_portal_gate_sprites(b_dir))

    for st in range(4):
        frames[f"construct_{st}"] = fit_building_to_frame(b_dir / f"construct_{st}.webp", 228, 214)

    bkeys = [
        "castle", "woodcutter", "forester", "sawmill", "stonecutter", "mine",
        "fisherman", "waterworks", "farm", "mill", "bakery", "butcher", "ranch", "brewery",
        "smelter", "toolsmith", "weaponsmith", "residence_s", "residence_m",
        "storage", "tower", "fortress", "barracks", "healer",
    ]
    for faction in ("romans", "vikings", "mayans"):
        for bkey in bkeys:
            if bkey in GRAND_BUILDINGS:
                fw, fh = 296, 276
            elif bkey in MEDIUM_BUILDINGS:
                fw, fh = 240, 228
            else:
                fw, fh = 212, 202
            frame = fit_building_to_frame(b_dir / f"{faction}_{bkey}.webp", fw, fh)
            if bkey == "ranch":
                frame = _neutralize_pink_soil_fringe(frame, edge_only=True)
            frames[f"{faction}_{bkey}"] = frame

        for tier, (dw, dh) in (("small", (104, 116)), ("medium", (124, 136)), ("grand", (144, 156))):
            frames[f"{faction}_decor_{tier}"] = fit_building_to_frame(
                ART_DIR / "decor" / f"{faction}_monument.webp", dw, dh, anchor_y=0.80,
            )

    # Faction-unique medicine production buildings
    frames["romans_vineyard"] = fit_building_to_frame(b_dir / "romans_vineyard.webp", 240, 228)
    frames["vikings_apiary"] = fit_building_to_frame(b_dir / "vikings_apiary.webp", 212, 202)
    frames["mayans_agave"] = fit_building_to_frame(b_dir / "mayans_agave.webp", 240, 228)

    # Animated fountain (136x144)
    fnt_base = fit_building_to_frame(ART_DIR / "decor" / "fountain.webp", 136, 144, anchor_y=0.80)
    for f in range(4):
        ov = Image.new("RGBA", (136, 144), (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        rr = 14 + f * 5
        od.ellipse([68 - rr, 100 - rr // 2, 68 + rr, 100 + rr // 2], outline=(218, 248, 255, 165), width=2)
        dy = (0, -3, -5, -2)[f]
        od.ellipse([61, 24 + dy, 75, 34 + dy], fill=(224, 248, 255, 135))
        od.ellipse([64, 17 + dy, 72, 23 + dy], fill=(246, 254, 255, 180))
        ov = ov.filter(ImageFilter.GaussianBlur(radius=0.8))
        frames[f"decor_fountain_{f}"] = Image.alpha_composite(fnt_base, ov)

    # Animated lantern (116x136)
    lnt_base = fit_building_to_frame(ART_DIR / "decor" / "lantern.webp", 116, 136, anchor_y=0.80)
    for f in range(3):
        ov = Image.new("RGBA", (116, 136), (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        r = (22, 28, 25)[f]
        od.ellipse([58 - r, 36 - r, 58 + r, 36 + r], fill=(255, 208, 92, 92))
        od.ellipse([58 - r // 2, 36 - r // 2, 58 + r // 2, 36 + r // 2], fill=(255, 238, 152, 135))
        ov = ov.filter(ImageFilter.GaussianBlur(radius=5.0))
        frames[f"decor_lantern_{f}"] = Image.alpha_composite(lnt_base, ov)

    # Animated flower garden (124x116)
    flw_base = fit_building_to_frame(ART_DIR / "decor" / "flowers.webp", 124, 116, anchor_y=0.80)
    for f in range(3):
        ov = _shear_sway(flw_base, (-1.2, 0.0, 1.2)[f])
        frames[f"decor_flowers_{f}"] = ov

    # Soft painterly chimney smoke (64x72)
    for f in range(4):
        sm = Image.new("RGBA", (64, 72), (0, 0, 0, 0))
        d = ImageDraw.Draw(sm)
        y_shift = f * 9
        alpha = 155 - f * 30
        r = 8 + f * 3
        d.ellipse([32 - r + f * 2, 50 - y_shift - r, 32 + r + f * 2, 50 - y_shift + r], fill=(246, 240, 232, alpha))
        d.ellipse([28 - r // 2, 58 - y_shift - r // 2, 28 + r // 2, 58 - y_shift + r // 2], fill=(250, 244, 238, max(30, alpha - 35)))
        frames[f"anim_smoke_{f}"] = sm.filter(ImageFilter.GaussianBlur(radius=3.5))

    # Soft hearth firelight glow (56x56)
    for f in range(3):
        gl = Image.new("RGBA", (56, 56), (0, 0, 0, 0))
        d = ImageDraw.Draw(gl)
        r = 12 + f * 3
        d.ellipse([28 - r, 28 - r, 28 + r, 28 + r], fill=(255, 146, 40, 140 - f * 15))
        d.ellipse([28 - r // 2, 28 - r // 2, 28 + r // 2, 28 + r // 2], fill=(255, 224, 118, 210))
        frames[f"anim_glow_{f}"] = gl.filter(ImageFilter.GaussianBlur(radius=4.5))

    # Waving faction banner (40x48, white cloth tinted by player color in renderer)
    for f in range(3):
        bn = Image.new("RGBA", (40, 48), (0, 0, 0, 0))
        d = ImageDraw.Draw(bn)
        d.rectangle([8, 6, 11, 44], fill=(134, 92, 52, 255), outline=(44, 31, 22, 180))
        wave = (-3, 2, -1)[f]
        d.polygon([(11, 8), (33, 13 + wave), (28, 20 + wave), (11, 23)], fill=(255, 255, 255, 245), outline=(52, 38, 28, 170))
        frames[f"anim_banner_{f}"] = bn

    # Warm lit cottage / workshop window halo (40x40)
    win = Image.new("RGBA", (40, 40), (0, 0, 0, 0))
    wd = ImageDraw.Draw(win)
    wd.ellipse([4, 6, 36, 34], fill=(255, 198, 72, 125))
    wd.ellipse([11, 12, 29, 28], fill=(255, 240, 175, 215))
    frames["anim_window_glow"] = win.filter(ImageFilter.GaussianBlur(radius=3.5))

    # Warm doorway threshold lantern spill when worker enters/exits (48x48)
    door = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
    dd = ImageDraw.Draw(door)
    dd.ellipse([8, 14, 40, 42], fill=(255, 206, 108, 135))
    dd.polygon([(18, 16), (30, 16), (38, 40), (10, 40)], fill=(255, 232, 160, 165))
    frames["anim_door_glow"] = door.filter(ImageFilter.GaussianBlur(radius=3.2))

    # Rising translucent warm steam / flour mist wisps (48x56)
    for f in range(3):
        st = Image.new("RGBA", (48, 56), (0, 0, 0, 0))
        sd = ImageDraw.Draw(st)
        dy = f * 8
        rx = 7 + f * 3
        al = 135 - f * 28
        sd.ellipse([24 - rx - f, 36 - dy - rx, 24 + rx - f, 36 - dy + rx], fill=(248, 250, 255, al))
        sd.ellipse([27 - rx // 2, 42 - dy - rx // 2, 27 + rx // 2, 42 - dy + rx // 2], fill=(255, 252, 246, max(25, al - 30)))
        frames[f"anim_steam_{f}"] = st.filter(ImageFilter.GaussianBlur(radius=3.0))

    # Rotating circular saw glint disk overlay for active Sawmills (44x44)
    for f in range(3):
        sg = Image.new("RGBA", (44, 44), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sg)
        ang0 = f * 40
        sd.arc([8, 8, 36, 36], ang0, ang0 + 65, fill=(245, 252, 255, 220), width=3)
        sd.arc([8, 8, 36, 36], ang0 + 180, ang0 + 245, fill=(224, 238, 250, 195), width=3)
        sd.ellipse([16, 16, 28, 28], fill=(240, 248, 255, 90))
        frames[f"anim_saw_glint_{f}"] = sg.filter(ImageFilter.GaussianBlur(radius=0.9))

    # Rotating sunlit wind-sail sweep overlay for active Windmills (96x96)
    for f in range(4):
        ms = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
        md = ImageDraw.Draw(ms)
        a_off = f * 22.5
        for arm in range(4):
            a_deg = arm * 90 + a_off
            rad1 = math.radians(a_deg - 10)
            rad2 = math.radians(a_deg + 10)
            pts = [
                (48 + math.cos(rad1) * 14, 48 + math.sin(rad1) * 14),
                (48 + math.cos(rad1) * 42, 48 + math.sin(rad1) * 42),
                (48 + math.cos(rad2) * 42, 48 + math.sin(rad2) * 42),
                (48 + math.cos(rad2) * 14, 48 + math.sin(rad2) * 14),
            ]
            md.polygon(pts, fill=(255, 248, 224, 98))
            md.arc([6, 6, 90, 90], int(a_deg - 16), int(a_deg + 6), fill=(255, 252, 236, 145), width=2)
        frames[f"anim_mill_sweep_{f}"] = ms.filter(ImageFilter.GaussianBlur(radius=1.2))

    return frames


# ───────────────────────────────────────────────────────────────────────────
# 4. PAINTERLY UNITS (STAGE 1/2 PIPELINE), COMMODITY WARES & BUILD-HELP BADGES
# ───────────────────────────────────────────────────────────────────────────

from animate_settlers import (  # noqa: E402
    build_non_walk_unit_frames_with_tunics,
    build_walk_atlas_frames_with_tunics,
)


def make_painted_ware(name: str) -> Image.Image:
    fw, fh = 36, 36
    canvas = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    shad = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    ImageDraw.Draw(shad).ellipse([7, 24, 29, 33], fill=(16, 24, 14, 78))
    shad = shad.filter(ImageFilter.GaussianBlur(radius=1.6))
    canvas.alpha_composite(shad)

    cut = _fit_cutout(ART_DIR / "wares" / f"{name}.webp", 30, 30)
    canvas.alpha_composite(cut, ((fw - cut.width) // 2, max(1, 31 - cut.height)))
    return canvas


def make_build_help_badge(kind: str) -> Image.Image:
    w, h = 48, 48
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if kind == "ping_beacon":
        d.ellipse([4, 4, 44, 44], fill=(255, 208, 62, 95), outline=(255, 224, 96, 240), width=3)
        d.ellipse([15, 15, 33, 33], fill=(255, 232, 112, 235), outline=OUTLINE)
        return img

    bg = (64, 198, 92, 225) if kind != "help_flag" else (242, 186, 54, 235)
    if kind == "help_mine":
        bg = (96, 166, 244, 230)
    d.ellipse([6, 6, 42, 42], fill=bg, outline=(255, 255, 255, 235), width=2)
    if kind == "help_small":
        d.polygon([(24, 15), (33, 24), (30, 24), (30, 33), (18, 33), (18, 24), (15, 24)], fill=(255, 255, 255, 245))
    elif kind in ("help_medium", "help_large"):
        sz = 11 if kind == "help_large" else 9
        d.polygon([(24, 24 - sz), (24 + sz, 24), (24 + sz - 2, 24), (24 + sz - 2, 24 + sz), (24 - sz + 2, 24 + sz), (24 - sz + 2, 24), (24 - sz, 24)], fill=(255, 255, 255, 245))
        if kind == "help_large":
            d.rectangle([22, 24, 26, 33], fill=bg)
    elif kind == "help_mine":
        d.line([(15, 33), (31, 17)], fill=(255, 255, 255, 245), width=3)
        d.arc([17, 12, 36, 31], 210, 350, fill=(255, 255, 255, 245), width=3)
    elif kind == "help_flag":
        d.line([(18, 14), (18, 35)], fill=(255, 255, 255, 245), width=3)
        d.polygon([(19, 14), (34, 19), (19, 24)], fill=(255, 255, 255, 245))
    return img


def build_units_atlases() -> Tuple[Dict[str, Image.Image], Dict[str, Image.Image]]:
    frames, tunic_frames, _plans = build_non_walk_unit_frames_with_tunics(ART_DIR / "units")

    for wkey in (
        "wood", "planks", "stone", "coal", "ironore", "iron", "gold",
        "grain", "flour", "bread", "fish", "livestock", "meat", "water", "beer",
        "wine", "honey", "mead", "agave", "tequila", "tools", "weapons",
    ):
        frames[f"ware_{wkey}"] = make_painted_ware(wkey)

    for hkey in ("help_small", "help_medium", "help_large", "help_mine", "help_flag", "ping_beacon"):
        frames[hkey] = make_build_help_badge(hkey)

    return frames, tunic_frames


def build_units_walk_atlases() -> Tuple[Dict[str, Image.Image], Dict[str, Image.Image]]:
    """Load the 540 full-stride 12-frame 8-direction walk frames + matching 540 player-colorable tunic overlays."""
    return build_walk_atlas_frames_with_tunics()


# ───────────────────────────────────────────────────────────────────────────
# 5. AUTO-BUDGET WEBP PACKER & PIXIJS JSON EXPORTER
# ───────────────────────────────────────────────────────────────────────────

def pack_and_save(name: str, sprites: Dict[str, Image.Image], max_width: int = 2048) -> Tuple[int, int, int]:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pad = 4
    ordered = sorted(sprites.items(), key=lambda kv: (-kv[1].height, -kv[1].width, kv[0]))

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
    if sheet_h > MAX_SHEET_HEIGHT:
        raise RuntimeError(f"{name} height {sheet_h} exceeds {MAX_SHEET_HEIGHT}")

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

    used_q = 86
    for q in (86, 82, 78, 74, 70):
        used_q = q
        atlas.save(webp_path, format="WEBP", quality=q, method=5)
        if webp_path.stat().st_size <= MAX_SHEET_BYTES:
            break

    manifest = {
        "frames": json_frames,
        "meta": {
            "app": "S4WN v3.2 Painterly Isometric Sprite Pipeline",
            "version": "3.2",
            "image": webp_name,
            "format": "RGBA8888",
            "size": {"w": sheet_w, "h": sheet_h},
            "scale": "2",
        },
    }
    json_path.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    return len(sprites), webp_path.stat().st_size, used_q


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser(description="Build painterly isometric sprite atlases.")
    ap.add_argument(
        "--units-only",
        action="store_true",
        help="Rebuild only unit base/walk/tunic atlases (skips terrain/nature/buildings).",
    )
    ap.add_argument(
        "--units-base-only",
        action="store_true",
        help="Rebuild only units_atlas and units_tunic_atlas (skips walk/terrain/nature/buildings).",
    )
    ap.add_argument(
        "--nature-only",
        action="store_true",
        help="Rebuild only nature_atlas (skips terrain/buildings/units).",
    )
    ap.add_argument(
        "--terrain-only",
        action="store_true",
        help="Rebuild only terrain_atlas (skips nature/buildings/units).",
    )
    ap.add_argument(
        "--buildings-only",
        action="store_true",
        help="Rebuild only buildings_atlas (skips terrain/nature/units).",
    )
    args = ap.parse_args()

    if args.nature_only:
        atlases = [
            ("nature_atlas", build_nature_atlas()),
        ]
    elif args.terrain_only:
        atlases = [
            ("terrain_atlas", build_terrain_atlas()),
        ]
    elif args.buildings_only:
        atlases = [
            ("buildings_atlas", build_buildings_atlas()),
        ]
    elif args.units_base_only:
        unit_frames, unit_tunic_frames = build_units_atlases()
        atlases = [
            ("units_atlas", unit_frames),
            ("units_tunic_atlas", unit_tunic_frames),
        ]
    elif args.units_only:
        unit_frames, unit_tunic_frames = build_units_atlases()
        walk_frames, walk_tunic_frames = build_units_walk_atlases()
        atlases = [
            ("units_atlas", unit_frames),
            ("units_tunic_atlas", unit_tunic_frames),
            ("units_walk_atlas", walk_frames),
            ("units_walk_tunic_atlas", walk_tunic_frames),
        ]
    else:
        unit_frames, unit_tunic_frames = build_units_atlases()
        walk_frames, walk_tunic_frames = build_units_walk_atlases()
        atlases = [
            ("terrain_atlas", build_terrain_atlas()),
            ("nature_atlas", build_nature_atlas()),
            ("buildings_atlas", build_buildings_atlas()),
            ("units_atlas", unit_frames),
            ("units_tunic_atlas", unit_tunic_frames),
            ("units_walk_atlas", walk_frames),
            ("units_walk_tunic_atlas", walk_tunic_frames),
        ]

    total_bytes = 0
    total_frames = 0
    for name, sprites in atlases:
        count, size_b, used_q = pack_and_save(name, sprites)
        total_bytes += size_b
        total_frames += count
        print(f"  ✓ {name}: {count} frames, q={used_q} ({size_b / 1024:.1f} KB)")
    print(
        f"✅ Generated {len(atlases)} painterly isometric atlases "
        f"({total_frames} frames, {total_bytes / 1024:.1f} KB total) in {OUT_DIR}"
    )


if __name__ == "__main__":
    main()
