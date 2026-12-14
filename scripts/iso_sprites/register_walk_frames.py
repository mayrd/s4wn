#!/usr/bin/env python3
"""
S4WN v3 — Stage 3: Biomechanical Registration & Frame Stabilization

Converts extracted 8-cell strips into atlas-ready 84×96 @2x WebP walk frames under
`art_src/painted/walk_frames/{role}/{dir}_{0..7}.webp` with zero positional/scale/exposure jitter:

  1. Median-Height Scale Lock (uniform per strip, canonical body height 68px)
  2. Upper-Torso COM X-Lock onto FOOT_CX = 42 (core IQR column centroid, immune to protruding weapons/cloaks)
  3. Ground-Plane Foot-Lock Y onto FOOT_CY + phase.bob_px (84 + bob)
  4. Gentle Luminance Harmonization anchored to art_src/painted/units/{role}_{front|back}.webp
  5. Phase-Reactive Elliptical Ground Contact Shadow underneath boots

Usage:
  python3 scripts/iso_sprites/register_walk_frames.py --cells-dir <dir> [--roles r1 r2]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from walk_pipeline_spec import (
    CANONICAL_DIRS,
    ROLE_WALK_SPECS,
    SPECS_OUT,
    TARGET_BODY_H,
    WALK_FOOT_CX,
    WALK_FOOT_CY,
    WALK_FRAME_H,
    WALK_FRAME_W,
    WALK_PHASES,
    export_walk_specs,
)

ROOT = Path(__file__).resolve().parents[2]
UNIT_ART_DIR = ROOT / "art_src" / "painted" / "units"
OUT_WALK_FRAMES_DIR = ROOT / "art_src" / "painted" / "walk_frames"


def _compute_ref_luma_stats(ref_path: Path) -> Tuple[float, float]:
    im = Image.open(ref_path).convert("RGBA")
    arr = np.asarray(im, dtype=np.float32)
    mask = arr[..., 3] > 110.0
    if int(mask.sum()) < 20:
        return 128.0, 40.0
    rgb = arr[mask, :3]
    luma = 0.299 * rgb[:, 0] + 0.587 * rgb[:, 1] + 0.114 * rgb[:, 2]
    return float(luma.mean()), max(8.0, float(luma.std()))


def _harmonize_luminance(im: Image.Image, ref_mean: float, ref_std: float, blend: float = 0.28) -> Image.Image:
    arr = np.asarray(im, dtype=np.float32)
    a = arr[..., 3]
    mask = a > 90.0
    if int(mask.sum()) < 20:
        return im
    rgb = arr[..., :3]
    luma = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    cur_luma = luma[mask]
    c_mean = float(cur_luma.mean())
    c_std = max(8.0, float(cur_luma.std()))
    gain = max(0.84, min(1.18, ref_std / c_std))
    target_luma = (luma - c_mean) * gain + ref_mean
    # Gentle luminance delta preserving chroma hue/saturation cleanly
    delta = (target_luma - luma) * blend
    out_rgb = np.where(mask[..., None], np.clip(rgb + delta[..., None], 0.0, 255.0), rgb)
    out = np.dstack([out_rgb, a]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def _measure_torso_cx(arr: np.ndarray) -> float:
    """Weighted core horizontal center of upper torso (immune to extended weapons/capes)."""
    h, w, _ = arr.shape
    a = arr[..., 3]
    y0 = int(round(h * 0.20))
    y1 = max(y0 + 2, int(round(h * 0.56)))
    band = a[y0:y1, :]
    col_weights = np.where(band > 80, band.astype(np.float32), 0.0).sum(axis=0)
    total = float(col_weights.sum())
    if total <= 1.0:
        # Fallback to overall centroid
        ys, xs = np.nonzero(a > 60)
        return float(xs.mean()) if len(xs) > 0 else w * 0.5

    # Interquartile core window trims thin protruding spear/sword tips horizontally
    cum = np.cumsum(col_weights) / total
    q_cols = np.nonzero((cum >= 0.16) & (cum <= 0.84))[0]
    if len(q_cols) < 2:
        xs = np.arange(w, dtype=np.float32)
        return float((xs * col_weights).sum() / total)
    core_w = col_weights[q_cols]
    return float((q_cols.astype(np.float32) * core_w).sum() / max(1.0, float(core_w.sum())))


def _measure_foot_y(arr: np.ndarray) -> int:
    """Find lowest solidly planted boot pixel row (ignoring 1px anti-alias dust)."""
    h, _, _ = arr.shape
    a = arr[..., 3]
    row_mass = (a > 85).sum(axis=1)
    max_mass = max(1, int(row_mass.max()))
    thresh = max(3, int(round(max_mass * 0.045)))
    solid_rows = np.nonzero(row_mass >= thresh)[0]
    if len(solid_rows) == 0:
        ys = np.nonzero(a > 30)[0]
        return int(ys.max()) if len(ys) > 0 else h - 1
    return int(solid_rows.max())


def _measure_opaque_height(im: Image.Image) -> Tuple[int, int]:
    arr = np.asarray(im, dtype=np.uint8)
    ys, xs = np.nonzero(arr[..., 3] > 35)
    if len(ys) == 0:
        return im.width, im.height
    return int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)


def register_strip(
    cells: List[Image.Image],
    ref_path: Path,
    phases: List[dict],
    target_h: int = TARGET_BODY_H,
) -> List[Image.Image]:
    if len(cells) != 8:
        raise ValueError(f"Expected 8 cells, got {len(cells)}")

    ref_mean, ref_std = _compute_ref_luma_stats(ref_path)
    dims = [_measure_opaque_height(c) for c in cells]
    med_h = float(np.median([d[1] for d in dims]))
    max_w = max(d[0] for d in dims)

    # Single uniform strip scale prevents per-frame pulsing; keep width safely inside 84px
    scale = min(float(target_h) / max(1.0, med_h), float(WALK_FRAME_W - 8) / max(1.0, float(max_w)))
    max_h = max(d[1] for d in dims)
    if max_h * scale > WALK_FOOT_CY - 2:
        scale = min(scale, float(WALK_FOOT_CY - 2) / max(1.0, float(max_h)))

    registered: List[Image.Image] = []
    for idx, cell in enumerate(cells):
        nw = max(1, int(round(cell.width * scale)))
        nh = max(1, int(round(cell.height * scale)))
        scaled = cell.resize((nw, nh), Image.LANCZOS)
        scaled = _harmonize_luminance(scaled, ref_mean, ref_std, blend=0.28)
        arr = np.asarray(scaled, dtype=np.uint8)

        torso_cx = _measure_torso_cx(arr)
        foot_y = _measure_foot_y(arr)

        phase = phases[idx]
        target_foot_y = WALK_FOOT_CY + float(phase["bob_px"])
        px = int(round(WALK_FOOT_CX - torso_cx))
        py = int(round(target_foot_y - foot_y))

        # Keep full sprite comfortably inside canvas bounds
        px = max(1, min(WALK_FRAME_W - nw - 1, px))
        if py < 1:
            py = 1
        elif py + nh > WALK_FRAME_H - 2:
            py = max(1, WALK_FRAME_H - 2 - nh)

        canvas = Image.new("RGBA", (WALK_FRAME_W, WALK_FRAME_H), (0, 0, 0, 0))
        shad = Image.new("RGBA", (WALK_FRAME_W, WALK_FRAME_H), (0, 0, 0, 0))
        srx = float(phase["shadow_rx"])
        ImageDraw.Draw(shad).ellipse(
            [WALK_FOOT_CX - srx, WALK_FOOT_CY - 4.8, WALK_FOOT_CX + srx, WALK_FOOT_CY + 4.8],
            fill=(16, 24, 14, 92),
        )
        shad = shad.filter(ImageFilter.GaussianBlur(radius=2.1))
        canvas.alpha_composite(shad)

        char_layer = Image.new("RGBA", (WALK_FRAME_W, WALK_FRAME_H), (0, 0, 0, 0))
        char_layer.alpha_composite(scaled, (px, py))
        canvas.alpha_composite(char_layer)
        registered.append(canvas)

    return registered


def main() -> int:
    ap = argparse.ArgumentParser(description="Register extracted 8-frame walk strips onto canonical 84×96 @2x grid.")
    ap.add_argument("--cells-dir", type=Path, required=True, help="Input directory from extract_walk_sheets.py.")
    ap.add_argument("--out-dir", type=Path, default=OUT_WALK_FRAMES_DIR, help="Output directory for walk frames.")
    ap.add_argument("--roles", nargs="*", default=None, help="Optional role subset.")
    ap.add_argument("--dirs", nargs="*", default=None, help="Optional direction subset.")
    args = ap.parse_args()

    if not SPECS_OUT.exists():
        export_walk_specs()
    specs = json.loads(SPECS_OUT.read_text(encoding="utf-8"))
    phases = specs["phases"]
    target_h = int(specs["canvas"]["target_body_h"])

    roles = args.roles or [s.role for s in ROLE_WALK_SPECS]
    dirs = args.dirs or list(CANONICAL_DIRS)

    done = 0
    for role in roles:
        role_cells = args.cells_dir / role
        if not role_cells.exists():
            continue
        out_role = args.out_dir / role
        out_role.mkdir(parents=True, exist_ok=True)
        for dkey in dirs:
            cell_paths = [role_cells / f"{dkey}_{i}.png" for i in range(8)]
            if not all(p.exists() for p in cell_paths):
                continue
            ref_path = UNIT_ART_DIR / (f"{role}_back.webp" if dkey in ("n", "ne") else f"{role}_front.webp")
            cells = [Image.open(p).convert("RGBA") for p in cell_paths]
            frames = register_strip(cells, ref_path, phases, target_h=target_h)
            for idx, fim in enumerate(frames):
                fim.save(out_role / f"{dkey}_{idx}.webp", format="WEBP", quality=92, method=5)
            done += 1
            print(f"  ✓ registered {role}/{dkey} -> {out_role / dkey}_0..7.webp")

    if done == 0:
        print(f"⚠️  No extracted 8-cell strips found in {args.cells_dir}", file=sys.stderr)
        return 1
    print(f"✅ Stage 3 complete: registered {done} strips ({done * 8} frames) -> {args.out_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
