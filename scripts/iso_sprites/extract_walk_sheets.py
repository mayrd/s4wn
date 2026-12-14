#!/usr/bin/env python3
"""
S4WN v3 — Stage 2: Smart Chroma Cutout & 4×2 Sprite-Sheet Cell Slicer

Extracts 8 isolated full-body poses from each hand-painted 4 cols × 2 rows
chroma-magenta (#FF00FF) raw sprite sheet, preserving protruding weapons/cloaks
via connected-component clustering and alpha-valley fallbacks.

Usage:
  python3 scripts/iso_sprites/extract_walk_sheets.py --raw-dir <dir> --cells-dir <dir> [--roles r1 r2]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np
from PIL import Image
from scipy import ndimage

from cutout_painted import cutout
from walk_pipeline_spec import CANONICAL_DIRS, ROLE_WALK_SPECS

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OVERRIDES = Path(__file__).resolve().parent / "walk_overrides.json"


def _find_best_valley(
    proj: np.ndarray,
    target: float,
    lo: int,
    hi: int,
    smooth_k: int = 5,
) -> int:
    lo_c = max(1, int(lo))
    hi_c = min(len(proj) - 1, int(hi))
    if hi_c <= lo_c:
        return max(1, min(len(proj) - 1, int(round(target))))

    kernel = np.ones(smooth_k, dtype=np.float32) / float(smooth_k)
    sm = np.convolve(proj.astype(np.float32), kernel, mode="same")
    span = max(1.0, float(hi_c - lo_c))

    best_idx = lo_c
    best_score = float("inf")
    max_val = max(1.0, float(sm[lo_c:hi_c].max()))
    for idx in range(lo_c, hi_c):
        density_pen = float(sm[idx]) / max_val
        dist_pen = 0.08 * abs(idx - target) / span
        score = density_pen + dist_pen
        if score < best_score:
            best_score = score
            best_idx = idx
    return best_idx


def _slice_row_valley(row_arr: np.ndarray) -> List[np.ndarray]:
    """Fallback 4-column slice using alpha-projection valleys."""
    _, w, _ = row_arr.shape
    mask = row_arr[..., 3] > 24
    col_proj = mask.sum(axis=0)
    c1 = _find_best_valley(col_proj, w * 0.25, int(w * 0.14), int(w * 0.36))
    c2 = _find_best_valley(col_proj, w * 0.50, max(c1 + 20, int(w * 0.39)), int(w * 0.61))
    c3 = _find_best_valley(col_proj, w * 0.75, max(c2 + 20, int(w * 0.64)), int(w * 0.88))
    bounds = [0, c1, c2, c3, w]
    cells: List[np.ndarray] = []
    for i in range(4):
        sub = row_arr[:, bounds[i] : bounds[i + 1]]
        sub_mask = sub[..., 3] > 16
        ys, xs = np.nonzero(sub_mask)
        if len(xs) < 40:
            raise ValueError(f"Column {i} empty after valley slice (bounds={bounds})")
        pad = 2
        y0 = max(0, int(ys.min()) - pad)
        y1 = min(sub.shape[0], int(ys.max()) + 1 + pad)
        x0 = max(0, int(xs.min()) - pad)
        x1 = min(sub.shape[1], int(xs.max()) + 1 + pad)
        cells.append(sub[y0:y1, x0:x1].copy())
    return cells


def _extract_row_cells(row_arr: np.ndarray) -> List[np.ndarray]:
    """Extract 4 ordered poses from one horizontal row without clipping weapons or capes."""
    h, w, _ = row_arr.shape
    mask = row_arr[..., 3] > 24
    total_mass = int(mask.sum())
    if total_mass < 400:
        raise ValueError("Row has almost no foreground pixels")

    labels, n = ndimage.label(mask, structure=np.ones((3, 3), dtype=np.int32))
    if n < 4:
        return _slice_row_valley(row_arr)

    areas = ndimage.sum(mask, labels, index=np.arange(1, n + 1))
    major_thresh = max(180.0, 0.035 * total_mass)
    major_ids = [idx + 1 for idx, a in enumerate(areas) if a >= major_thresh]

    if len(major_ids) != 4:
        return _slice_row_valley(row_arr)

    # Sort the 4 major body clusters left -> right
    major_info: List[Tuple[int, float]] = []
    for cid in major_ids:
        _, xs = np.nonzero(labels == cid)
        major_info.append((cid, float(xs.mean())))
    major_info.sort(key=lambda item: item[1])
    ordered_major = [item[0] for item in major_info]
    cx_list = [item[1] for item in major_info]

    # Reject accidental two-blobs-in-one-half merges (expect well-spread centroids)
    if any(cx_list[i + 1] - cx_list[i] < w * 0.11 for i in range(3)):
        return _slice_row_valley(row_arr)

    # Assign minor detached parts (floating hat/weapon tips >= 20px) to nearest major body
    minor_owner: Dict[int, int] = {}
    for cid in range(1, n + 1):
        if cid in ordered_major:
            continue
        if areas[cid - 1] < 20:
            continue
        ys_m, xs_m = np.nonzero(labels == cid)
        mcx = float(xs_m.mean())
        best_slot = min(range(4), key=lambda s: abs(mcx - cx_list[s]))
        minor_owner[cid] = ordered_major[best_slot]

    cells: List[np.ndarray] = []
    for cid in ordered_major:
        keep = labels == cid
        for m_cid, owner in minor_owner.items():
            if owner == cid:
                keep |= labels == m_cid
        ys, xs = np.nonzero(keep)
        pad = 2
        y0 = max(0, int(ys.min()) - pad)
        y1 = min(h, int(ys.max()) + 1 + pad)
        x0 = max(0, int(xs.min()) - pad)
        x1 = min(w, int(xs.max()) + 1 + pad)
        sub = np.zeros((y1 - y0, x1 - x0, 4), dtype=np.uint8)
        sub_mask = keep[y0:y1, x0:x1]
        sub[sub_mask] = row_arr[y0:y1, x0:x1][sub_mask]
        cells.append(sub)

    return cells


def extract_sheet_to_cells(
    raw_path: Path,
    flip_x: bool = False,
    order: Optional[Sequence[int]] = None,
) -> List[Image.Image]:
    im = Image.open(raw_path).convert("RGB")
    clean = cutout(im, feather_px=5)
    arr = np.asarray(clean, dtype=np.uint8)
    h, _, _ = arr.shape

    mask = arr[..., 3] > 24
    row_proj = mask.sum(axis=1)
    split_y = _find_best_valley(row_proj, h * 0.50, int(h * 0.34), int(h * 0.66))

    top_cells = _extract_row_cells(arr[:split_y, :])
    bot_cells = _extract_row_cells(arr[split_y:, :])
    combined = top_cells + bot_cells
    if len(combined) != 8:
        raise ValueError(f"{raw_path.name}: expected 8 cells, got {len(combined)}")

    if order is not None and len(order) == 8:
        combined = [combined[idx] for idx in order]

    imgs: List[Image.Image] = []
    for cell in combined:
        cim = Image.fromarray(cell, "RGBA")
        if flip_x:
            cim = cim.transpose(Image.FLIP_LEFT_RIGHT)
        # Final clean alpha trim
        bbox = cim.getchannel("A").point(lambda v: 255 if v > 12 else 0).getbbox()
        if not bbox:
            raise ValueError(f"{raw_path.name}: empty trimmed cell")
        cim = cim.crop(bbox)
        if cim.width < 12 or cim.height < 16:
            raise ValueError(f"{raw_path.name}: tiny cell {cim.size}")
        imgs.append(cim)
    return imgs


def find_raw_sheet(raw_dir: Path, role: str, dir_key: str) -> Optional[Path]:
    for ext in (".png", ".webp", ".jpg", ".jpeg"):
        cand = raw_dir / f"{role}_{dir_key}{ext}"
        if cand.exists():
            return cand
    return None


def main() -> int:
    ap = argparse.ArgumentParser(description="Extract 4×2 painted walk sprite sheets into 8 RGBA cells.")
    ap.add_argument("--raw-dir", type=Path, required=True, help="Directory with {role}_{dir}.png raw sheets.")
    ap.add_argument("--cells-dir", type=Path, required=True, help="Output directory for trimmed 8-cell strips.")
    ap.add_argument("--roles", nargs="*", default=None, help="Optional role subset.")
    ap.add_argument("--dirs", nargs="*", default=None, help="Optional direction subset.")
    ap.add_argument("--overrides", type=Path, default=DEFAULT_OVERRIDES, help="Optional overrides JSON.")
    args = ap.parse_args()

    overrides: dict = {}
    if args.overrides and args.overrides.exists():
        overrides = json.loads(args.overrides.read_text(encoding="utf-8"))

    roles = args.roles or [s.role for s in ROLE_WALK_SPECS]
    dirs = args.dirs or list(CANONICAL_DIRS)

    extracted = 0
    for role in roles:
        for dkey in dirs:
            raw_path = find_raw_sheet(args.raw_dir, role, dkey)
            if not raw_path:
                continue
            ov = overrides.get(f"{role}_{dkey}", {})
            cells = extract_sheet_to_cells(
                raw_path,
                flip_x=bool(ov.get("flip_x", False)),
                order=ov.get("order"),
            )
            out_role_dir = args.cells_dir / role
            out_role_dir.mkdir(parents=True, exist_ok=True)
            for idx, cim in enumerate(cells):
                cim.save(out_role_dir / f"{dkey}_{idx}.png", format="PNG")
            extracted += 1
            sizes = ", ".join(f"{c.width}x{c.height}" for c in cells)
            print(f"  ✓ extracted {role}/{dkey} (8 cells): [{sizes}]")

    if extracted == 0:
        print(f"⚠️  No raw walk sheets found in {args.raw_dir}", file=sys.stderr)
        return 1
    print(f"✅ Stage 2 complete: extracted {extracted} sheets ({extracted * 8} cells) -> {args.cells_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
