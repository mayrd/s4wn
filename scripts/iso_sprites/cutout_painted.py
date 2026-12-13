#!/usr/bin/env python3
"""
S4WN v3.3 — Painted sprite cutout tool.

Turns AI-painted isometric renders on a flat chroma background (magenta #FF00FF)
into clean RGBA cutouts:

1. Estimate the key colour from the image border.
2. Flood-fill the background region from the borders (so magenta-ish pixels *inside*
   the subject, e.g. pink flowers, are never removed).
3. Compute soft alpha in a feathered band around the subject from the chroma
   distance, un-mix the key colour from semi-transparent pixels and despill the
   remaining fringe.
4. Trim to the alpha bounding box and save as a lossless-ish WebP (max 512 px).

Usage:
  python3 scripts/iso_sprites/cutout_painted.py <raw.jpg> <out.webp> [--max 512]
  python3 scripts/iso_sprites/cutout_painted.py --batch <raw_dir> <out_dir> [--prefix b_]

In batch mode files named ``<prefix><key>_<digits>.jpg`` become ``<out_dir>/<key>.webp``.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage


def _key_colour(rgb: np.ndarray) -> np.ndarray:
    border = np.concatenate([rgb[0, :], rgb[-1, :], rgb[:, 0], rgb[:, -1]], axis=0)
    return np.median(border, axis=0)


def cutout(img: Image.Image, feather_px: int = 6) -> Image.Image:
    rgb = np.asarray(img.convert("RGB")).astype(np.float32)
    h, w, _ = rgb.shape
    key = _key_colour(rgb)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]

    # "Magenta-ness": how much red+blue dominate green, normalised by the key's value.
    key_m = max(1.0, min(key[0], key[2]) - key[1])
    m = (np.minimum(r, b) - g) / key_m
    # Distance to the key colour (0 = exactly key).
    dist = np.sqrt(((rgb - key) ** 2).sum(axis=2)) / 255.0

    # Core background: strongly key-like pixels connected to the border.
    core = (m > 0.55) & (dist < 0.55)
    labels, n = ndimage.label(core)
    border_labels = np.unique(np.concatenate([labels[0, :], labels[-1, :], labels[:, 0], labels[:, -1]]))
    # Enclosed key-coloured holes (between walls, windmill sails, fences) are background too
    # when they are big enough to not be a stray pink detail.
    sizes = ndimage.sum(core, labels, index=np.arange(1, n + 1))
    big = np.nonzero(sizes >= 120)[0] + 1
    keep = np.union1d(border_labels[border_labels > 0], big)
    bg = np.isin(labels, keep)

    # Feather band: pixels within feather_px of the background region.
    bg_img = Image.fromarray((bg * 255).astype(np.uint8), "L")
    band = np.asarray(bg_img.filter(ImageFilter.MaxFilter(feather_px * 2 + 1))) > 0
    band &= ~bg

    alpha = np.ones((h, w), dtype=np.float32)
    alpha[bg] = 0.0
    # In the band, alpha follows magenta-ness: m>=0.85 -> 0, m<=0.12 -> 1.
    soft = 1.0 - np.clip((m - 0.12) / (0.85 - 0.12), 0.0, 1.0)
    # Translucent key-tinted pixels anywhere (chimney smoke, haze, gaps in sails/fences)
    # are treated like the feather band.
    band |= (m > 0.12) & ~bg
    alpha[band] = soft[band]

    # Un-mix key colour from semi-transparent pixels: C = a*F + (1-a)*K.
    a3 = alpha[..., None]
    safe = np.maximum(a3, 0.08)
    fg = (rgb - (1.0 - a3) * key) / safe
    fg = np.clip(fg, 0, 255)
    out_rgb = np.where(band[..., None], fg, rgb)

    # Despill residual magenta tint in the band and in faint smoke/shadow areas.
    rr, gg, bb = out_rgb[..., 0], out_rgb[..., 1], out_rgb[..., 2]
    spill = np.maximum(0.0, np.minimum(rr, bb) - gg)
    k = np.where(bg, 0.0, 1.0)
    rr = rr - spill * k
    bb = bb - spill * k
    out_rgb = np.stack([rr, gg, bb], axis=2)

    # Drop near-invisible speckles.
    alpha[alpha < 0.04] = 0.0
    rgba = np.dstack([np.clip(out_rgb, 0, 255), alpha * 255.0]).astype(np.uint8)
    out = Image.fromarray(rgba, "RGBA")

    # Remove isolated islands: keep components touching the main subject by eroding tiny specks.
    a_img = out.getchannel("A")
    a_clean = a_img.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    a_final = Image.fromarray(np.minimum(np.asarray(a_img), np.asarray(a_clean.filter(ImageFilter.MaxFilter(3)))), "L")
    out.putalpha(a_final)

    bbox = out.getchannel("A").point(lambda v: 255 if v > 10 else 0).getbbox()
    if bbox:
        out = out.crop(bbox)
    return out


def process(src: Path, dst: Path, max_side: int) -> None:
    im = Image.open(src)
    cut = cutout(im)
    scale = min(1.0, max_side / max(cut.size))
    if scale < 1.0:
        cut = cut.resize((max(1, round(cut.width * scale)), max(1, round(cut.height * scale))), Image.LANCZOS)
    dst.parent.mkdir(parents=True, exist_ok=True)
    cut.save(dst, format="WEBP", quality=92, method=4)
    print(f"  ✓ {src.name} -> {dst} {cut.size}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("--batch", action="store_true")
    ap.add_argument("--prefix", default="b_")
    ap.add_argument("--max", type=int, default=512)
    args = ap.parse_args()
    if not args.batch:
        process(Path(args.src), Path(args.dst), args.max)
        return 0
    pat = re.compile(rf"^{re.escape(args.prefix)}(.+?)_\d+\.(jpg|jpeg|png)$")
    src_dir, out_dir = Path(args.src), Path(args.dst)
    latest: dict[str, Path] = {}
    for p in sorted(src_dir.iterdir()):
        mt = pat.match(p.name)
        if not mt:
            continue
        key = mt.group(1)
        if key not in latest or p.stat().st_mtime > latest[key].stat().st_mtime:
            latest[key] = p
    for key, p in sorted(latest.items()):
        process(p, out_dir / f"{key}.webp", args.max)
    return 0


if __name__ == "__main__":
    sys.exit(main())
