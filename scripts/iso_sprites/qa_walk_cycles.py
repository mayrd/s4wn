#!/usr/bin/env python3
"""
S4WN v3 — Stage 4: Automated Walk-Cycle Continuity QA Gate & Visual Previews

Measures objective frame-to-frame stability across registered `84×96` @2x walk strips
(`art_src/painted/walk_frames/{role}/{dir}_{0..7}.webp`):
  - Exact frame count == 8
  - Bounded character height coefficient of variation (height_cv <= 0.065)
  - Bounded upper-torso X jitter (torso_x_span <= 3.5px, torso_x_std <= 1.35px)
  - Grounded boot sole baseline error (foot_y_max_err <= 2.5px)
  - Genuine limb articulation (min_interframe_diff >= 0.020)
  - Clean periodic loop wrap (wrap_ratio <= 2.00)

Also emits annotated contact sheets (`walk_contact_{role}.png`) and animated WebP
previews (`walk_preview_{role}.webp`) for visual inspection.

Usage:
  python3 scripts/iso_sprites/qa_walk_cycles.py [--roles woodcutter swordsman] [--qa-dir <dir>] [--strict]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw

from walk_pipeline_spec import (
    CANONICAL_DIRS,
    ROLE_WALK_SPECS,
    SPECS_OUT,
    WALK_FOOT_CX,
    WALK_FOOT_CY,
    WALK_FRAME_H,
    WALK_FRAME_W,
    export_walk_specs,
)

ROOT = Path(__file__).resolve().parents[2]
WALK_FRAMES_DIR = ROOT / "art_src" / "painted" / "walk_frames"
DEFAULT_QA_DIR = ROOT / ".gemini_qa_tmp"


def _analyze_character_frame(arr: np.ndarray) -> Tuple[float, float, float]:
    """Extract pure foreground height, core torso CX, and lowest solid boot Y (excluding faint shadow)."""
    a = arr[..., 3]
    # Soft shadow has alpha <= 92; threshold > 112 isolates character ink & fill cleanly
    char_mask = a > 112
    ys, xs = np.nonzero(char_mask)
    if len(ys) == 0:
        return 0.0, float(WALK_FOOT_CX), float(WALK_FOOT_CY)
    height = float(ys.max() - ys.min() + 1)

    h, w = a.shape
    y0 = int(round(ys.min() + height * 0.18))
    y1 = max(y0 + 2, int(round(ys.min() + height * 0.56)))
    band = np.where((a[y0:y1, :] > 112), a[y0:y1, :].astype(np.float32), 0.0)
    col_w = band.sum(axis=0)
    tot = float(col_w.sum())
    if tot > 1.0:
        cum = np.cumsum(col_w) / tot
        core = np.nonzero((cum >= 0.16) & (cum <= 0.84))[0]
        if len(core) >= 2:
            cw = col_w[core]
            torso_cx = float((core.astype(np.float32) * cw).sum() / max(1.0, float(cw.sum())))
        else:
            torso_cx = float((np.arange(w, dtype=np.float32) * col_w).sum() / tot)
    else:
        torso_cx = float(xs.mean())

    row_mass = char_mask.sum(axis=1)
    max_m = max(1, int(row_mass.max()))
    solid = np.nonzero(row_mass >= max(3, int(round(max_m * 0.045))))[0]
    foot_y = float(solid.max()) if len(solid) > 0 else float(ys.max())
    return height, torso_cx, foot_y


def evaluate_strip(frames: List[Image.Image], phases: List[dict]) -> Dict[str, object]:
    if len(frames) != 8:
        return {"pass": False, "reason": f"frame_count={len(frames)} != 8"}

    arrs = [np.asarray(f.convert("RGBA"), dtype=np.uint8) for f in frames]
    metrics = [_analyze_character_frame(a) for a in arrs]
    heights = np.array([m[0] for m in metrics], dtype=np.float32)
    torso_xs = np.array([m[1] for m in metrics], dtype=np.float32)
    foot_ys = np.array([m[2] for m in metrics], dtype=np.float32)

    expected_foots = np.array([WALK_FOOT_CY + float(p["bob_px"]) for p in phases], dtype=np.float32)
    foot_err = float(np.max(np.abs(foot_ys - expected_foots)))
    height_cv = float(heights.std() / max(1.0, heights.mean()))
    torso_x_span = float(torso_xs.max() - torso_xs.min())
    torso_x_std = float(torso_xs.std())

    diffs: List[float] = []
    for i in range(8):
        a0 = arrs[i].astype(np.float32)
        a1 = arrs[(i + 1) % 8].astype(np.float32)
        union = (a0[..., 3] > 112) | (a1[..., 3] > 112)
        cnt = max(1, int(union.sum()))
        diff = float(np.abs(a0[union] - a1[union]).mean() / 255.0)
        diffs.append(diff)

    min_diff = min(diffs)
    interior_med = float(np.median(diffs[:-1]))
    wrap_ratio = float(diffs[-1] / max(1e-4, interior_med))

    reasons: List[str] = []
    if heights.min() < 36.0:
        reasons.append(f"tiny_char={heights.min():.1f}px")
    if height_cv > 0.065:
        reasons.append(f"height_cv={height_cv:.3f}>0.065")
    if torso_x_span > 3.5 or torso_x_std > 1.35:
        reasons.append(f"torso_x={torso_x_span:.2f}/{torso_x_std:.2f}")
    if foot_err > 2.5:
        reasons.append(f"foot_err={foot_err:.2f}>2.5")
    if min_diff < 0.020:
        reasons.append(f"min_diff={min_diff:.3f}<0.020")
    if wrap_ratio > 2.00:
        reasons.append(f"wrap_ratio={wrap_ratio:.2f}>2.00")

    return {
        "pass": len(reasons) == 0,
        "reasons": reasons,
        "height_mean": round(float(heights.mean()), 2),
        "height_cv": round(height_cv, 4),
        "torso_x_span": round(torso_x_span, 2),
        "torso_x_std": round(torso_x_std, 2),
        "foot_y_err": round(foot_err, 2),
        "min_diff": round(min_diff, 4),
        "wrap_ratio": round(wrap_ratio, 3),
    }


def render_role_qa_visuals(
    role: str,
    dir_frames: Dict[str, List[Image.Image]],
    dir_reports: Dict[str, dict],
    qa_dir: Path,
) -> None:
    qa_dir.mkdir(parents=True, exist_ok=True)
    dirs = [d for d in CANONICAL_DIRS if d in dir_frames]
    if not dirs:
        return

    # 1. Annotated contact sheet (dirs x 8 frames)
    pad_x, pad_y = 6, 24
    label_w = 188
    w = label_w + 8 * (WALK_FRAME_W + pad_x) + 16
    h = 34 + len(dirs) * (WALK_FRAME_H + pad_y) + 10
    sheet = Image.new("RGBA", (w, h), (26, 33, 30, 255))
    draw = ImageDraw.Draw(sheet)
    draw.text((12, 8), f"WALK QA CONTACT SHEET — {role.upper()} (84x96 @2x, 8f)", fill=(242, 236, 200, 255))

    for r_idx, dkey in enumerate(dirs):
        ry = 34 + r_idx * (WALK_FRAME_H + pad_y)
        rep = dir_reports[dkey]
        status_col = (115, 235, 145, 255) if rep["pass"] else (255, 110, 100, 255)
        badge = "PASS" if rep["pass"] else "FAIL"
        draw.line([(0, ry - 4), (w, ry - 4)], fill=(50, 62, 56, 255), width=1)
        draw.text((12, ry + 14), f"{dkey.upper():2s}  [{badge}]", fill=status_col)
        draw.text(
            (12, ry + 32),
            f"h_cv={rep['height_cv']:.3f}  dx={rep['torso_x_span']:.1f}px",
            fill=(195, 210, 202, 255),
        )
        draw.text(
            (12, ry + 48),
            f"fy={rep['foot_y_err']:.1f}px  wrap={rep['wrap_ratio']:.2f}",
            fill=(195, 210, 202, 255),
        )
        draw.text(
            (12, ry + 64),
            f"diff>={rep['min_diff']:.3f}",
            fill=(170, 188, 178, 255),
        )

        for f_idx, fim in enumerate(dir_frames[dkey]):
            cx = label_w + f_idx * (WALK_FRAME_W + pad_x)
            # Guide backdrop: green foot line + cyan torso centerline
            draw.rectangle([cx, ry, cx + WALK_FRAME_W - 1, ry + WALK_FRAME_H - 1], fill=(38, 48, 43, 255))
            draw.line([(cx + 8, ry + WALK_FOOT_CY), (cx + WALK_FRAME_W - 8, ry + WALK_FOOT_CY)], fill=(70, 130, 88, 255), width=1)
            draw.line([(cx + WALK_FOOT_CX, ry + 8), (cx + WALK_FOOT_CX, ry + WALK_FOOT_CY + 6)], fill=(65, 128, 145, 255), width=1)
            sheet.alpha_composite(fim, (cx, ry))
            draw.text((cx + 4, ry + WALK_FRAME_H + 2), f"f{f_idx}", fill=(190, 202, 195, 255))

    sheet.save(qa_dir / f"walk_contact_{role}.png", format="PNG")

    # 2. Animated side-by-side preview WebP (all 5 dirs cycling synchronously at ~150ms/f)
    pw = len(dirs) * (WALK_FRAME_W + 8) + 8
    ph = WALK_FRAME_H + 28
    anim_frames: List[Image.Image] = []
    for f_idx in range(8):
        card = Image.new("RGBA", (pw, ph), (32, 42, 36, 255))
        cd = ImageDraw.Draw(card)
        cd.text((8, 4), f"{role}  walk f{f_idx}", fill=(220, 240, 224, 255))
        for d_idx, dkey in enumerate(dirs):
            px = 4 + d_idx * (WALK_FRAME_W + 8)
            cd.line([(px + 8, 22 + WALK_FOOT_CY), (px + WALK_FRAME_W - 8, 22 + WALK_FOOT_CY)], fill=(70, 128, 86, 255))
            card.alpha_composite(dir_frames[dkey][f_idx], (px, 22))
            cd.text((px + WALK_FRAME_W // 2 - 6, ph - 12), dkey.upper(), fill=(185, 205, 192, 255))
        anim_frames.append(card)
    anim_frames[0].save(
        qa_dir / f"walk_preview_{role}.webp",
        format="WEBP",
        save_all=True,
        append_images=anim_frames[1:],
        duration=150,
        loop=0,
        quality=88,
    )


def main() -> int:
    ap = argparse.ArgumentParser(description="Validate walk frame strip continuity and export QA sheets.")
    ap.add_argument("--frames-dir", type=Path, default=WALK_FRAMES_DIR, help="Registered walk_frames directory.")
    ap.add_argument("--qa-dir", type=Path, default=None, help="Optional directory to write contact sheets & animated previews.")
    ap.add_argument("--roles", nargs="*", default=None, help="Optional role filter.")
    ap.add_argument("--dirs", nargs="*", default=None, help="Optional direction filter.")
    ap.add_argument("--strict", action="store_true", help="Exit 1 if any checked strip fails or is missing.")
    args = ap.parse_args()

    if not SPECS_OUT.exists():
        export_walk_specs()
    specs = json.loads(SPECS_OUT.read_text(encoding="utf-8"))
    phases = specs["phases"]

    roles = args.roles or [s.role for s in ROLE_WALK_SPECS]
    dirs = args.dirs or list(CANONICAL_DIRS)

    report: Dict[str, dict] = {}
    checked = 0
    failed = 0
    missing = 0

    for role in roles:
        role_dir = args.frames_dir / role
        dir_frames: Dict[str, List[Image.Image]] = {}
        dir_reports: Dict[str, dict] = {}
        for dkey in dirs:
            paths = [role_dir / f"{dkey}_{i}.webp" for i in range(8)]
            if not all(p.exists() for p in paths):
                missing += 1
                continue
            frames = [Image.open(p).convert("RGBA") for p in paths]
            rep = evaluate_strip(frames, phases)
            checked += 1
            if not rep["pass"]:
                failed += 1
            dir_frames[dkey] = frames
            dir_reports[dkey] = rep
            report[f"{role}_{dkey}"] = rep
            tag = "PASS" if rep["pass"] else f"FAIL ({', '.join(rep['reasons'])})"
            print(
                f"  • {role:14s} {dkey:2s}: {tag} "
                f"[h={rep.get('height_mean', 0):.1f}, cv={rep.get('height_cv', 0):.3f}, "
                f"dx={rep.get('torso_x_span', 0):.1f}, fy={rep.get('foot_y_err', 0):.1f}, "
                f"diff>={rep.get('min_diff', 0):.3f}, wrap={rep.get('wrap_ratio', 0):.2f}]"
            )

        if args.qa_dir and dir_frames:
            render_role_qa_visuals(role, dir_frames, dir_reports, args.qa_dir)

    if args.qa_dir and report:
        args.qa_dir.mkdir(parents=True, exist_ok=True)
        (args.qa_dir / "walk_qa_report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    print(f"\nQA Summary: {checked - failed}/{checked} strips passed ({failed} failed, {missing} missing).")
    if args.strict and (failed > 0 or missing > 0 or checked == 0):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
