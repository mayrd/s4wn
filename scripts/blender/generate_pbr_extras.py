#!/usr/bin/env python3
"""
S4WN — Procedural Packed PBR ORM Maps & Radial-Feathered Building Apron Generator

100% original procedural art — zero original Settlers IV assets.
Generates:
  1. Packed glTF 2.0 ORM textures (R=Ambient Occlusion, G=Roughness, B=Metallic)
     under scripts/blender/textures/<mat>_orm.jpg for all 9 medieval building materials.
  2. Supersampled 512x512 RGBA radial-feathered cobblestone/earth foundation apron
     under assets/textures/terrain_apron.png so buildings blend organically into terrain.
"""

import math
import os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TEX_DIR = os.path.join(ROOT, "scripts", "blender", "textures")
OUT_APRON = os.path.join(ROOT, "assets", "textures", "terrain_apron.png")

# Material-specific PBR calibration: (ao_min, rough_min, rough_max, metal_base, metal_peak)
MATERIAL_PROFILES = {
    "mat_stone_masonry":   (0.58, 0.78, 0.94, 0.00, 0.00),
    "mat_half_timber":     (0.66, 0.72, 0.90, 0.00, 0.00),
    "mat_terracotta_roof": (0.56, 0.56, 0.78, 0.00, 0.00),
    "mat_thatch_roof":     (0.50, 0.86, 0.97, 0.00, 0.00),
    "mat_dark_slate_roof": (0.58, 0.46, 0.68, 0.02, 0.06),
    "mat_wood_planks":     (0.58, 0.70, 0.88, 0.00, 0.00),
    "mat_mayan_stone":     (0.56, 0.74, 0.92, 0.00, 0.00),
    "mat_trojan_marble":   (0.68, 0.42, 0.64, 0.01, 0.04),
    "mat_dark_basalt":     (0.52, 0.38, 0.68, 0.08, 0.18),
}


def generate_orm_maps():
    os.makedirs(TEX_DIR, exist_ok=True)
    generated = 0
    for mat_key, (ao_min, r_min, r_max, m_base, m_peak) in MATERIAL_PROFILES.items():
        albedo_path = os.path.join(TEX_DIR, f"{mat_key}.jpg")
        normal_path = os.path.join(TEX_DIR, f"{mat_key}_normal.jpg")
        if not os.path.exists(albedo_path):
            print(f"  [skip] missing {albedo_path}")
            continue

        # Work at 256x256 for crisp shading with minimal GLB footprint (~7 KB each)
        size = (256, 256)
        alb = np.asarray(Image.open(albedo_path).convert("RGB").resize(size, Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
        luma = 0.299 * alb[..., 0] + 0.587 * alb[..., 1] + 0.114 * alb[..., 2]

        # Normalize luminance locally for cavity/crevice detection
        lo, hi = np.percentile(luma, 5), np.percentile(luma, 95)
        norm_luma = np.clip((luma - lo) / max(hi - lo, 1e-4), 0.0, 1.0)

        # Incorporate normal-map slope energy so grooves/mortar lines have deeper AO & higher roughness
        if os.path.exists(normal_path):
            nrm = np.asarray(Image.open(normal_path).convert("RGB").resize(size, Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
            nx = nrm[..., 0] * 2.0 - 1.0
            ny = nrm[..., 1] * 2.0 - 1.0
            slope = np.clip(np.sqrt(nx * nx + ny * ny) * 1.4, 0.0, 1.0)
        else:
            slope = np.zeros_like(norm_luma)

        # R channel: Ambient Occlusion (bright on raised stone/tile faces, darker in joints)
        ao = np.clip(ao_min + (1.0 - ao_min) * (0.72 * norm_luma + 0.28 * (1.0 - slope)), 0.0, 1.0)

        # G channel: Roughness (crevices & mortar are rougher; raised worn faces slightly smoother)
        rough_t = np.clip((1.0 - norm_luma) * 0.65 + slope * 0.35, 0.0, 1.0)
        roughness = np.clip(r_min + (r_max - r_min) * rough_t, 0.04, 1.0)

        # B channel: Metallic (mostly dielectric 0; subtle mineral sparkle on obsidian/slate/marble)
        metallic = np.clip(m_base + (m_peak - m_base) * (norm_luma ** 2), 0.0, 1.0)

        orm = np.stack([ao, roughness, metallic], axis=-1)
        out_path = os.path.join(TEX_DIR, f"{mat_key}_orm.jpg")
        img = Image.fromarray(np.clip(orm * 255.0, 0, 255).astype(np.uint8), mode="RGB")
        img.save(out_path, "JPEG", quality=76, optimize=True)
        kb = os.path.getsize(out_path) / 1024.0
        print(f"  [ORM] {mat_key}_orm.jpg ({kb:.1f} KB)")
        generated += 1
    print(f"Generated {generated} packed ORM maps.")


def value_noise_2d(size: int, freq: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((freq, freq), dtype=np.float32)
    ys = np.linspace(0, freq, size, endpoint=False, dtype=np.float32)
    xs = np.linspace(0, freq, size, endpoint=False, dtype=np.float32)
    yi = np.floor(ys).astype(np.int32)
    xi = np.floor(xs).astype(np.int32)
    yf = ys - yi
    xf = xs - xi
    u = xf * xf * (3.0 - 2.0 * xf)
    v = yf * yf * (3.0 - 2.0 * yf)
    n00 = grid[np.ix_(yi % freq, xi % freq)]
    n10 = grid[np.ix_(yi % freq, (xi + 1) % freq)]
    n01 = grid[np.ix_((yi + 1) % freq, xi % freq)]
    n11 = grid[np.ix_((yi + 1) % freq, (xi + 1) % freq)]
    return (n00 * (1 - u[None, :]) + n10 * u[None, :]) * (1 - v[:, None]) + (
        n01 * (1 - u[None, :]) + n11 * u[None, :]
    ) * v[:, None]


def generate_building_apron():
    """
    Generate a 512x512 RGBA radial-feathered cobblestone & packed earth foundation apron.
    White-balanced neutral stone/earth so Babylon.js can tint it per biome (grass/snow/desert/swamp).
    """
    os.makedirs(os.path.dirname(OUT_APRON), exist_ok=True)
    S = 512
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    nx = (xx / (S - 1)) * 2.0 - 1.0
    ny = (yy / (S - 1)) * 2.0 - 1.0
    dist = np.sqrt(nx * nx + ny * ny)
    ang = np.arctan2(ny, nx)

    # Multi-octave organic FBM for soil grit & irregular feathered rim
    n_macro = value_noise_2d(S, 6, 401) * 0.55 + value_noise_2d(S, 14, 409) * 0.30 + value_noise_2d(S, 32, 419) * 0.15
    n_fine = value_noise_2d(S, 48, 431) * 0.6 + value_noise_2d(S, 96, 439) * 0.4

    # Concentric flagstone / cobblestone Voronoi-like pattern in the inner yard
    ring_r = dist * 8.5 + (n_macro - 0.5) * 0.55
    ring_idx = np.floor(ring_r)
    ring_f = ring_r - ring_idx
    seg_count = np.maximum(6.0, np.round(ring_idx * 5.2 + 6.0))
    ang_pos = ((ang + math.pi) / (2.0 * math.pi)) * seg_count + ring_idx * 0.37
    ang_f = ang_pos - np.floor(ang_pos)

    # Soft stone joint lines
    joint_r = np.minimum(ring_f, 1.0 - ring_f)
    joint_a = np.minimum(ang_f, 1.0 - ang_f)
    joint_mask = np.clip(np.minimum(joint_r * 8.0, joint_a * 6.5), 0.0, 1.0)
    stone_var = value_noise_2d(S, 18, 449)

    # Cobble zone (center r < 0.62) blending into packed earth & scattered gravel (0.55..0.88)
    cobble_weight = np.clip((0.68 - dist + (n_macro - 0.5) * 0.14) / 0.22, 0.0, 1.0)

    # Neutral warm stone & packed earth base colors (designed to receive biome tinting)
    stone_col = np.stack([
        0.54 + 0.16 * stone_var + 0.06 * n_fine,
        0.51 + 0.15 * stone_var + 0.05 * n_fine,
        0.46 + 0.13 * stone_var + 0.04 * n_fine,
    ], axis=-1)
    mortar_col = np.array([0.30, 0.27, 0.22], dtype=np.float32)
    cobble_rgb = mortar_col * (1.0 - joint_mask[..., None]) + stone_col * joint_mask[..., None]

    earth_rgb = np.stack([
        0.44 + 0.14 * n_macro + 0.08 * n_fine,
        0.39 + 0.12 * n_macro + 0.06 * n_fine,
        0.31 + 0.09 * n_macro + 0.05 * n_fine,
    ], axis=-1)

    rgb = earth_rgb * (1.0 - cobble_weight[..., None]) + cobble_rgb * cobble_weight[..., None]

    # Subtle ambient shadow right underneath the building center (r < 0.42)
    center_ao = 0.78 + 0.22 * np.clip((dist - 0.22) / 0.38, 0.0, 1.0)
    rgb *= center_ao[..., None]

    # Organic radial alpha feathering so edges melt seamlessly into meadow/snow/sand
    warped_dist = dist + (n_macro - 0.5) * 0.18 + (n_fine - 0.5) * 0.06
    alpha = np.clip((0.92 - warped_dist) / 0.34, 0.0, 1.0)
    alpha = alpha * alpha * (3.0 - 2.0 * alpha) * 0.88  # smooth cubic falloff, max 0.88 opacity

    rgba = np.concatenate([np.clip(rgb * 255.0, 0, 255), np.clip(alpha * 255.0, 0, 255)[..., None]], axis=-1).astype(np.uint8)
    img = Image.fromarray(rgba, mode="RGBA")
    img = img.filter(ImageFilter.GaussianBlur(radius=0.5))
    img.save(OUT_APRON, "PNG", optimize=True)
    kb = os.path.getsize(OUT_APRON) / 1024.0
    print(f"Generated feathered building apron: {OUT_APRON} ({kb:.1f} KB)")


if __name__ == "__main__":
    generate_orm_maps()
    generate_building_apron()
