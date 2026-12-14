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
CLIFF_H = 136
CENTER_X = 68
CENTER_Y = 36
HALF_W = 64
HALF_H = 32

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
    for iy in range(3):
        for ix in range(3):
            frames[f"mountain_{iy * 3 + ix}"] = render_cliff_variant(mtn_arr, mtn_arr, mtn_s, ix, iy, 3, snow_cap=False)

    snow_arr, snow_s = loaded["snow"]
    for iy in range(2):
        for ix in range(2):
            frames[f"snow_{iy * 2 + ix}"] = render_cliff_variant(snow_arr, mtn_arr, snow_s, ix, iy, 2, snow_cap=True)

    wat_arr, wat_s = loaded["water"]
    dw_arr, dw_s = loaded["deep_water"]
    for f in range(6):
        w_tile = render_diamond_variant(wat_arr, wat_s, 0, 0, 1, shift_u=f / 6.0, shift_v=f / 12.0)
        dw_tile = render_diamond_variant(dw_arr, dw_s, 0, 0, 1, shift_u=f / 6.0, shift_v=f / 12.0)
        frames[f"water_{f}"] = add_water_glints(w_tile, f)
        frames[f"deep_water_{f}"] = add_water_glints(dw_tile, f)

    sand_arr, sand_s = loaded["sand"]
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
    return frames


# ───────────────────────────────────────────────────────────────────────────
# 3. PAINTERLY 3-FACTION BUILDINGS, MONUMENTS & ATMOSPHERIC OVERLAYS
# ───────────────────────────────────────────────────────────────────────────

GRAND_BUILDINGS = {"castle", "fortress"}
MEDIUM_BUILDINGS = {
    "mill", "barracks", "storage", "farm", "smelter",
    "weaponsmith", "toolsmith", "residence_m", "sawmill", "bakery", "butcher", "tower",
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


def build_buildings_atlas() -> Dict[str, Image.Image]:
    frames: Dict[str, Image.Image] = {}
    b_dir = ART_DIR / "buildings"

    for st in range(4):
        frames[f"construct_{st}"] = fit_building_to_frame(b_dir / f"construct_{st}.webp", 228, 214)

    bkeys = [
        "castle", "woodcutter", "forester", "sawmill", "stonecutter", "mine",
        "fisherman", "waterworks", "farm", "mill", "bakery", "butcher",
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
            frames[f"{faction}_{bkey}"] = fit_building_to_frame(b_dir / f"{faction}_{bkey}.webp", fw, fh)

        for tier, (dw, dh) in (("small", (104, 116)), ("medium", (124, 136)), ("grand", (144, 156))):
            frames[f"{faction}_decor_{tier}"] = fit_building_to_frame(
                ART_DIR / "decor" / f"{faction}_monument.webp", dw, dh, anchor_y=0.80,
            )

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
# 4. PAINTERLY UNITS, COMMODITY WARES & BUILD-HELP BADGES
# ───────────────────────────────────────────────────────────────────────────

def make_articulated_unit_frame(
    cut: Image.Image,
    mode: str,
    frame_idx: int,
    carry_mode: bool = False,
) -> Image.Image:
    """
    Generate crisp Settlers IV animations preserving all painterly facial/armor detail:
    - Upper body (head/torso/arms) pivots cleanly around the hip joint without rubber-smearing
    - Boots below the waist hem (ny >= 0.68) alternate horizontal stride & foot lift
    - Walk (6 frames): alternating boot steps, torso forward lean, bounce & stride shadow
    - Idle (2 frames): gentle chest breathing swell & relaxed settle
    - Work/Combat (4 frames): coiled wind-up -> forward lunge -> impact squash -> recovery
    """
    fw, fh = 76, 92
    foot_cx, foot_cy = fw // 2, 81  # matches anchor (0.5, 0.88) -> 92 * 0.88 = 81
    canvas = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))

    cw, ch = cut.size
    side_pad, top_pad, bot_pad = 12, 8, 8
    pw = cw + side_pad * 2
    ph = ch + top_pad + bot_pad
    pad_im = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
    pad_im.paste(cut, (side_pad, top_pad))
    arr = np.asarray(pad_im, dtype=np.float32)

    yy, xx = np.mgrid[0:ph, 0:pw].astype(np.float32)
    cx = pw * 0.5
    hip_y = top_pad + ch * 0.63
    ny = (yy - top_pad) / max(1.0, float(ch))
    nx = (xx - cx) / max(1.0, float(cw) * 0.5)

    # Below-hem boot zone (strictly keeps belt/tunic/faces distortion-free)
    w_boot = np.clip((ny - 0.69) / 0.08, 0.0, 1.0)
    w_upper = 1.0 - np.clip((ny - 0.64) / 0.10, 0.0, 1.0)
    left_side = np.clip(0.5 - nx * 4.5, 0.0, 1.0)
    right_side = 1.0 - left_side

    theta_deg = 0.0
    bob_y = 0.0
    breath_sx = 1.0
    breath_sy = 1.0
    boot_dx = np.zeros_like(xx)
    boot_dy = np.zeros_like(yy)
    shadow_rx = 13.5

    if mode == "walk":
        phase = (frame_idx % 6) * (2.0 * math.pi / 6.0)
        stride = math.sin(phase)
        lift_l = max(0.0, math.cos(phase))
        lift_r = max(0.0, -math.cos(phase))
        bounce = abs(math.cos(phase))
        shadow_rx = 13.0 + abs(stride) * 2.6

        lean_base = 1.5 if carry_mode else 2.2
        theta_deg = lean_base + stride * (1.8 if carry_mode else 3.4)
        bob_y = -2.2 * bounce

        boot_dx = w_boot * (stride * 3.4 * left_side - stride * 3.4 * right_side)
        boot_dy = -w_boot * (lift_l * 2.8 * left_side + lift_r * 2.8 * right_side)
    elif mode == "idle":
        idx = frame_idx % 4
        if idx == 0:
            theta_deg = -0.6
            bob_y = 0.0
            breath_sx = 1.0
            breath_sy = 1.0
            shadow_rx = 13.5
        elif idx == 1:
            theta_deg = 0.8
            bob_y = -1.1
            breath_sx = 1.018
            breath_sy = 1.024
            shadow_rx = 13.5
        elif idx == 2:
            theta_deg = -4.6
            bob_y = -2.4
            breath_sx = 0.96
            breath_sy = 1.065
            shadow_rx = 12.2
            boot_dx = w_boot * (-1.0 * left_side + 1.0 * right_side)
        else:
            theta_deg = 5.4
            bob_y = 1.2
            breath_sx = 1.032
            breath_sy = 0.955
            shadow_rx = 14.4
            boot_dx = w_boot * (2.2 * left_side - 1.2 * right_side)
            boot_dy = -w_boot * (1.2 * left_side)
    elif mode == "work":
        idx = frame_idx % 4
        theta_deg = (-7.5, 6.5, 8.2, 1.4)[idx]
        bob_y = (-2.0, -0.5, 1.8, 0.4)[idx]
        breath_sy = (1.02, 1.0, 0.96, 1.0)[idx]
        breath_sx = (0.99, 1.0, 1.03, 1.0)[idx]
        shadow_rx = 14.0 + (1.8 if idx in (1, 2) else 0.0)
        if idx in (1, 2):
            boot_dx = w_boot * (1.2 * left_side - 1.2 * right_side)

    # Inverse transform around hip pivot for upper body, smoothly blended with boot stride
    rad = math.radians(theta_deg)
    cos_a = math.cos(rad)
    sin_a = math.sin(rad)

    ux = (xx - cx) / max(0.5, breath_sx)
    uy = (yy - bob_y - hip_y) / max(0.5, breath_sy)
    rot_x = cx + ux * cos_a + uy * sin_a
    rot_y = hip_y - ux * sin_a + uy * cos_a

    # Boots translate cleanly on ground plane without sharing torso rotation
    bx = xx - boot_dx
    by = yy - boot_dy

    src_x = w_upper * rot_x + (1.0 - w_upper) * bx
    src_y = w_upper * rot_y + (1.0 - w_upper) * by

    out_arr = np.empty_like(arr)
    for c in range(4):
        out_arr[:, :, c] = ndimage.map_coordinates(
            arr[:, :, c], [src_y, src_x], order=1, mode="constant", cval=0.0
        )
    warped = Image.fromarray(np.clip(out_arr, 0, 255).astype(np.uint8), "RGBA")

    # Soft ground contact shadow expanding slightly on mid-stride
    shad = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    ImageDraw.Draw(shad).ellipse(
        [foot_cx - shadow_rx, foot_cy - 5, foot_cx + shadow_rx, foot_cy + 5],
        fill=(16, 24, 14, 92),
    )
    shad = shad.filter(ImageFilter.GaussianBlur(radius=2.2))
    canvas.alpha_composite(shad)

    px = (fw - pw) // 2
    py = max(0, foot_cy - (ch + top_pad) + 3)
    canvas.alpha_composite(warped, (px, py))
    return canvas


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


def build_units_atlas() -> Dict[str, Image.Image]:
    frames: Dict[str, Image.Image] = {}
    u_dir = ART_DIR / "units"

    all_roles = (
        "settler",
        "settler_carry",
        "builder",
        "woodcutter",
        "miner",
        "farmer",
        "geologist",
        "swordsman",
        "archer",
    )
    action_roles = {
        "builder",
        "woodcutter",
        "miner",
        "farmer",
        "geologist",
        "swordsman",
        "archer",
    }

    for role in all_roles:
        carry = role == "settler_carry"
        for dir_key in ("front", "back"):
            cut = _fit_cutout(u_dir / f"{role}_{dir_key}.webp", 60, 68)
            for f in range(6):
                frames[f"{role}_{dir_key}_{f}"] = make_articulated_unit_frame(cut, "walk", f, carry_mode=carry)
            for f in range(4):
                frames[f"{role}_idle_{dir_key}_{f}"] = make_articulated_unit_frame(cut, "idle", f, carry_mode=carry)

        if role in action_roles:
            cut_front = _fit_cutout(u_dir / f"{role}_front.webp", 60, 68)
            for f in range(4):
                frames[f"{role}_work_{f}"] = make_articulated_unit_frame(cut_front, "work", f)

    for wkey in (
        "wood", "planks", "stone", "coal", "ironore", "iron", "gold",
        "grain", "flour", "bread", "fish", "meat", "water", "tools", "weapons",
    ):
        frames[f"ware_{wkey}"] = make_painted_ware(wkey)

    for hkey in ("help_small", "help_medium", "help_large", "help_mine", "help_flag", "ping_beacon"):
        frames[hkey] = make_build_help_badge(hkey)

    return frames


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
    atlases = [
        ("terrain_atlas", build_terrain_atlas()),
        ("nature_atlas", build_nature_atlas()),
        ("buildings_atlas", build_buildings_atlas()),
        ("units_atlas", build_units_atlas()),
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
