#!/usr/bin/env python3
"""
S4WN v3 — Stage 2: Multi-Zone Anatomical Settler Sprite Animator

Consumes each role's validated `SettlerChoreographyPlan` from Stage 1
(`settler_choreography.py`) and synthesizes crisp, painterly @2x sprite sheets
with zero frame-popping:

  • 8-frame periodic walk cycle (`{role}_{front|back}_{0..7}`):
      Smooth heel-toe alternating boot stride + ground shadow + subtle knee flex +
      hip-pivoted torso sway + head stabilization so faces never jitter.
  • 4-frame crouch / pickup / put-down cycle (`{role}_crouch_{front|back}_{0..3}`):
      Boots stay firmly planted on the ground while knees flex and upper body
      hinges forward cleanly to reach/lift/set down wares.
  • 6-frame profession-specific work/combat cycle (`{role}_work_{0..5}`):
      Independent tool-arm shoulder swing layered cleanly over hip-pivoted torso
      coil, strike lunge, and braced boot stance.
  • 2-frame calm breathing rest (`{role}_idle_{front|back}_{0..1}`):
      Ultra-subtle breathing rise so idle transitions never snap.

Usage:
  python3 scripts/iso_sprites/animate_settlers.py --qa /path/to/qa_sheet.png
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

from settler_choreography import (
    CrouchKeyframe,
    SettlerChoreographyPlan,
    WorkKeyframe,
    build_settler_plans,
    export_plans_json,
    validate_plans,
)

ROOT = Path(__file__).resolve().parents[2]
UNIT_ART_DIR = ROOT / "art_src" / "painted" / "units"
WALK_FRAMES_DIR = ROOT / "art_src" / "painted" / "walk_frames"

FRAME_W = 76
FRAME_H = 92
FOOT_CX = FRAME_W // 2  # 38
FOOT_CY = 81            # matches Pixi anchor (0.5, 0.88) -> 92 * 0.88 = 80.96


def _fit_cutout(path: Path, max_w: int = 58, max_h: int = 68) -> Image.Image:
    im = Image.open(path).convert("RGBA")
    s = min(max_w / im.width, max_h / im.height)
    nw = max(1, int(round(im.width * s)))
    nh = max(1, int(round(im.height * s)))
    return im.resize((nw, nh), Image.LANCZOS)


def _smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-5, edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def split_player_tunic(cut: Image.Image) -> Tuple[Image.Image, Image.Image]:
    """
    Split a unified-style settler cutout (wearing a vivid royal cobalt-blue #1E6BFF tunic)
    into two pixel-aligned RGBA layers:
      1. base_cut:  Full character with the royal-blue tunic neutralized to soft grayscale
                    so zero blue fringe can bleed around edges during bilinear filtering.
      2. tunic_cut: Grayscale shaded cloth mask (white highlights -> dark-gray creases)
                    designed to be tinted at runtime with any player color (`tSp.tint = pCol`).
    """
    arr = np.asarray(cut.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]

    max_c = np.maximum(np.maximum(r, g), b)
    min_c = np.minimum(np.minimum(r, g), b)
    sat = (max_c - min_c) / np.maximum(max_c, 1.0)

    # Smooth cobalt-blue cloth mask (excludes neutral steel helmets/weapons and warm leather/skin)
    w_br = _smoothstep(16.0, 42.0, b - r)
    w_bg = _smoothstep(6.0, 26.0, b - g)
    w_sat = _smoothstep(0.24, 0.44, sat)
    w_raw = w_br * w_bg * w_sat * (a > 12.0).astype(np.float32)

    # Drop tiny isolated stray specks (< 12 px) so metallic highlights never tint
    core = w_raw > 0.20
    labels, n_comp = ndimage.label(core)
    if n_comp > 0:
        sizes = ndimage.sum(core, labels, index=np.arange(1, n_comp + 1))
        keep_ids = np.nonzero(sizes >= 12)[0] + 1
        keep_mask = np.isin(labels, keep_ids)
        # Allow a 1px soft halo around kept cloth regions for anti-aliased outlines
        keep_dilated = ndimage.binary_dilation(keep_mask, iterations=1)
        w_tunic = np.where(keep_dilated, w_raw, 0.0)
    else:
        w_tunic = np.zeros_like(w_raw)

    # Recover true cloth lighting luminance from royal-blue fabric channels
    # (blue carries primary fabric brightness; green carries warm sunlit specular lift)
    cloth_raw = (0.72 * b + 0.24 * g + 0.04 * r) / 255.0
    shade_v = np.clip((cloth_raw - 0.09) / 0.76, 0.30, 1.0)
    shade_255 = shade_v * 255.0

    # Tunic overlay: grayscale shaded fabric with smooth anti-aliased alpha
    tunic_a = np.clip(a * w_tunic, 0.0, 255.0)
    tunic_arr = np.dstack([shade_255, shade_255, shade_255, tunic_a]).astype(np.uint8)
    tunic_cut = Image.fromarray(tunic_arr, "RGBA")

    # Base layer: neutralize interior tunic pixels to warm-neutral gray so no blue leaks
    neutral_255 = np.clip(shade_v * 185.0, 28.0, 210.0)
    base_r = r * (1.0 - w_tunic) + neutral_255 * w_tunic
    base_g = g * (1.0 - w_tunic) + neutral_255 * w_tunic
    base_b = b * (1.0 - w_tunic) + neutral_255 * w_tunic
    base_arr = np.dstack([
        np.clip(base_r, 0.0, 255.0),
        np.clip(base_g, 0.0, 255.0),
        np.clip(base_b, 0.0, 255.0),
        a,
    ]).astype(np.uint8)
    base_cut = Image.fromarray(base_arr, "RGBA")

    return base_cut, tunic_cut


def _render_warped_frame(
    cut: Image.Image,
    plan: SettlerChoreographyPlan,
    *,
    torso_deg: float = 0.0,
    head_counter_deg: float = 0.0,
    upper_dx: float = 0.0,
    upper_dy: float = 0.0,
    knee_dip: float = 0.0,
    arm_swing_deg: float = 0.0,
    arm_dx: float = 0.0,
    arm_dy: float = 0.0,
    boot_l_dx: float = 0.0,
    boot_l_dy: float = 0.0,
    boot_r_dx: float = 0.0,
    boot_r_dy: float = 0.0,
    breath_sx: float = 1.0,
    breath_sy: float = 1.0,
    shadow_rx: float = 13.5,
    shadow_dx: float = 0.0,
    draw_shadow: bool = True,
) -> Image.Image:
    """Apply smooth 4-zone anatomical inverse warp preserving crisp painterly detail."""
    cw, ch = cut.size
    side_pad, top_pad, bot_pad = 14, 12, 10
    pw = cw + side_pad * 2
    ph = ch + top_pad + bot_pad

    pad_im = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
    pad_im.paste(cut, (side_pad, top_pad))
    arr = np.asarray(pad_im, dtype=np.float32)

    yy, xx = np.mgrid[0:ph, 0:pw].astype(np.float32)
    cx = pw * 0.5
    ny = (yy - top_pad) / max(1.0, float(ch))
    nx = (xx - cx) / max(1.0, float(cw) * 0.5)

    rig = plan.rig
    hip_y = top_pad + ch * rig.hip_ny
    shoulder_y = top_pad + ch * rig.shoulder_ny
    shoulder_x = cx + rig.shoulder_nx * (cw * 0.5)

    # Smooth C1 anatomical zone weights (zero hard seam edges)
    w_boot = _smoothstep(rig.boot_ny - 0.04, rig.boot_ny + 0.06, ny)
    w_upper = 1.0 - _smoothstep(rig.hip_ny - 0.02, rig.knee_ny + 0.06, ny)
    w_head = 1.0 - _smoothstep(rig.head_end_ny - 0.05, rig.head_end_ny + 0.07, ny)
    w_above_knee = 1.0 - _smoothstep(rig.knee_ny - 0.05, rig.knee_ny + 0.08, ny)

    left_side = _smoothstep(0.18, -0.18, nx)
    right_side = 1.0 - left_side

    # Tool-arm shoulder mask (strictly below head/chin so faces never distort)
    if rig.tool_side != 0 and (abs(arm_swing_deg) > 0.05 or abs(arm_dx) > 0.05 or abs(arm_dy) > 0.05):
        side_mask = _smoothstep(0.14, 0.44, nx * rig.tool_side)
        arm_band = _smoothstep(rig.head_end_ny + 0.02, rig.shoulder_ny + 0.05, ny) * (
            1.0 - _smoothstep(rig.hip_ny + 0.02, rig.knee_ny, ny)
        )
        w_arm = np.clip(side_mask * arm_band, 0.0, 1.0)
    else:
        w_arm = np.zeros_like(xx)

    # 1. Upper body: hip-pivoted torso rotation + gentle head stabilization + knee-dip lowering
    clamped_head_counter = max(-2.0, min(2.0, head_counter_deg))
    eff_deg = torso_deg + w_head * clamped_head_counter
    rad = np.deg2rad(eff_deg)
    cos_a = np.cos(rad)
    sin_a = np.sin(rad)

    ux = (xx - upper_dx - cx) / max(0.5, breath_sx)
    uy = (yy - upper_dy - knee_dip * w_above_knee - hip_y) / max(0.5, breath_sy)
    rot_x = cx + ux * cos_a + uy * sin_a
    rot_y = hip_y - ux * sin_a + uy * cos_a

    # 2. Tool-arm secondary swing around shoulder pivot
    if abs(arm_swing_deg) > 0.05 or abs(arm_dx) > 0.05 or abs(arm_dy) > 0.05:
        arad = math.radians(arm_swing_deg)
        acos_a = math.cos(arad)
        asin_a = math.sin(arad)
        ax = rot_x - arm_dx - shoulder_x
        ay = rot_y - arm_dy - shoulder_y
        arm_rx = shoulder_x + ax * acos_a + ay * asin_a
        arm_ry = shoulder_y - ax * asin_a + ay * acos_a
        rot_x = (1.0 - w_arm) * rot_x + w_arm * arm_rx
        rot_y = (1.0 - w_arm) * rot_y + w_arm * arm_ry

    # 3. Boots: independent left/right ground-plane stride & heel lift (boots stay grounded on crouch)
    boot_dx = w_boot * (boot_l_dx * left_side + boot_r_dx * right_side)
    boot_dy = w_boot * (boot_l_dy * left_side + boot_r_dy * right_side)
    bx = xx - boot_dx
    by = yy - boot_dy - knee_dip * w_above_knee * 0.35

    src_x = w_upper * rot_x + (1.0 - w_upper) * bx
    src_y = w_upper * rot_y + (1.0 - w_upper) * by

    out_arr = np.empty_like(arr)
    for c in range(4):
        out_arr[:, :, c] = ndimage.map_coordinates(
            arr[:, :, c], [src_y, src_x], order=1, mode="constant", cval=0.0
        )
    warped = Image.fromarray(np.clip(out_arr, 0, 255).astype(np.uint8), "RGBA")

    canvas = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
    if draw_shadow:
        shad = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
        scx = FOOT_CX + shadow_dx
        ImageDraw.Draw(shad).ellipse(
            [scx - shadow_rx, FOOT_CY - 4.8, scx + shadow_rx, FOOT_CY + 4.8],
            fill=(16, 24, 14, 92),
        )
        shad = shad.filter(ImageFilter.GaussianBlur(radius=2.1))
        canvas.alpha_composite(shad)

    px = (FRAME_W - pw) // 2
    py = FOOT_CY - (ch + top_pad) + 3
    sx0 = max(0, -px)
    sy0 = max(0, -py)
    dx0 = max(0, px)
    dy0 = max(0, py)
    cw_blit = min(pw - sx0, FRAME_W - dx0)
    ch_blit = min(ph - sy0, FRAME_H - dy0)
    if cw_blit > 0 and ch_blit > 0:
        canvas.alpha_composite(warped, (dx0, dy0), (sx0, sy0, sx0 + cw_blit, sy0 + ch_blit))
    return canvas


def render_walk_frame(
    cut: Image.Image,
    plan: SettlerChoreographyPlan,
    idx: int,
    *,
    draw_shadow: bool = True,
) -> Image.Image:
    w = plan.walk
    phase = (idx % w.frames) * (2.0 * math.pi / w.frames)
    stride = math.sin(phase)
    lift_l = max(0.0, math.cos(phase)) ** 1.2
    lift_r = max(0.0, -math.cos(phase)) ** 1.2
    # Smooth double-frequency vertical gait bob (lowest on contact, highest on passing)
    bob_wave = 0.5 - 0.5 * math.cos(2.0 * phase)
    torso_deg = w.torso_base_deg + stride * w.torso_sway_deg
    head_counter = -stride * w.torso_sway_deg * w.head_stabilize

    return _render_warped_frame(
        cut,
        plan,
        torso_deg=torso_deg,
        head_counter_deg=head_counter,
        upper_dx=stride * 0.45,
        upper_dy=-w.bob_px * bob_wave,
        arm_swing_deg=-stride * w.arm_counter_deg,
        boot_l_dx=stride * w.stride_px,
        boot_l_dy=-lift_l * w.lift_px,
        boot_r_dx=-stride * w.stride_px,
        boot_r_dy=-lift_r * w.lift_px,
        breath_sx=1.0 - (bob_wave - 0.5) * 0.014,
        breath_sy=1.0 + (bob_wave - 0.5) * 0.018,
        shadow_rx=13.2 + abs(stride) * 1.9,
        shadow_dx=stride * 0.35,
        draw_shadow=draw_shadow,
    )


def render_idle_frame(
    cut: Image.Image,
    plan: SettlerChoreographyPlan,
    idx: int,
    *,
    draw_shadow: bool = True,
) -> Image.Image:
    """2 ultra-calm breathing rest frames — smooth base for runtime idle vignettes."""
    if idx % 2 == 0:
        return _render_warped_frame(
            cut,
            plan,
            torso_deg=-0.3,
            upper_dy=0.0,
            breath_sx=1.0,
            breath_sy=1.0,
            shadow_rx=13.5,
            draw_shadow=draw_shadow,
        )
    return _render_warped_frame(
        cut,
        plan,
        torso_deg=0.4,
        upper_dy=-0.7,
        breath_sx=1.012,
        breath_sy=1.016,
        shadow_rx=13.5,
        draw_shadow=draw_shadow,
    )


def render_crouch_frame(
    cut: Image.Image,
    plan: SettlerChoreographyPlan,
    kf: CrouchKeyframe,
    back_facing: bool = False,
    *,
    draw_shadow: bool = True,
) -> Image.Image:
    sign = -0.65 if back_facing else 1.0
    return _render_warped_frame(
        cut,
        plan,
        torso_deg=kf.torso_deg * sign,
        head_counter_deg=-kf.torso_deg * 0.28 * sign,
        upper_dx=kf.reach_x_px * 0.55,
        knee_dip=kf.knee_dip_px,
        arm_swing_deg=kf.torso_deg * 0.35 * sign,
        arm_dx=kf.reach_x_px * 0.45,
        arm_dy=kf.reach_y_px * 0.55,
        boot_l_dx=-0.5 * (kf.knee_dip_px / 7.0),
        boot_r_dx=0.6 * (kf.knee_dip_px / 7.0),
        breath_sx=kf.squash_x,
        breath_sy=kf.squash_y,
        shadow_rx=kf.shadow_rx,
        shadow_dx=kf.reach_x_px * 0.25,
        draw_shadow=draw_shadow,
    )


def render_work_frame(
    cut: Image.Image,
    plan: SettlerChoreographyPlan,
    kf: WorkKeyframe,
    *,
    draw_shadow: bool = True,
) -> Image.Image:
    return _render_warped_frame(
        cut,
        plan,
        torso_deg=kf.torso_deg,
        head_counter_deg=-kf.torso_deg * 0.25,
        upper_dx=kf.upper_dx_px,
        knee_dip=kf.knee_dip_px,
        arm_swing_deg=kf.arm_swing_deg,
        arm_dx=kf.arm_shift_x_px,
        arm_dy=kf.arm_shift_y_px,
        boot_l_dx=-kf.stance_spread_px * 0.5,
        boot_r_dx=kf.stance_spread_px * 0.5,
        breath_sx=kf.breath_sx,
        breath_sy=kf.breath_sy,
        shadow_rx=kf.shadow_rx,
        shadow_dx=kf.upper_dx_px * 0.3,
        draw_shadow=draw_shadow,
    )


def build_non_walk_unit_frames_with_tunics(
    art_dir: Path = UNIT_ART_DIR,
) -> Tuple[Dict[str, Image.Image], Dict[str, Image.Image], Dict[str, SettlerChoreographyPlan]]:
    """
    Render idle (2f), crouch (4f), and profession work (6f) frames for `units_atlas`
    alongside pixel-aligned grayscale shaded tunic overlays (`{key}_tunic`) for `units_tunic_atlas`.
    """
    plans = build_settler_plans()
    validate_plans(plans)
    export_plans_json(plans)

    base_frames: Dict[str, Image.Image] = {}
    tunic_frames: Dict[str, Image.Image] = {}

    for role, plan in plans.items():
        split_cache: Dict[str, Tuple[Image.Image, Image.Image]] = {}
        for dir_key in ("front", "back"):
            raw_cut = _fit_cutout(art_dir / f"{role}_{dir_key}.webp", 68, 68)
            base_cut, tunic_cut = split_player_tunic(raw_cut)
            split_cache[dir_key] = (base_cut, tunic_cut)

            for f in range(2):
                k = f"{role}_idle_{dir_key}_{f}"
                base_frames[k] = render_idle_frame(base_cut, plan, f, draw_shadow=True)
                tunic_frames[f"{k}_tunic"] = render_idle_frame(tunic_cut, plan, f, draw_shadow=False)
            for f, kf in enumerate(plan.crouch):
                k = f"{role}_crouch_{dir_key}_{f}"
                base_frames[k] = render_crouch_frame(
                    base_cut, plan, kf, back_facing=(dir_key == "back"), draw_shadow=True
                )
                tunic_frames[f"{k}_tunic"] = render_crouch_frame(
                    tunic_cut, plan, kf, back_facing=(dir_key == "back"), draw_shadow=False
                )

        if plan.has_work_cycle:
            base_front, tunic_front = split_cache["front"]
            for f, kf in enumerate(plan.work):
                k = f"{role}_work_{f}"
                base_frames[k] = render_work_frame(base_front, plan, kf, draw_shadow=True)
                tunic_frames[f"{k}_tunic"] = render_work_frame(tunic_front, plan, kf, draw_shadow=False)

    return base_frames, tunic_frames, plans


def build_non_walk_unit_frames(
    art_dir: Path = UNIT_ART_DIR,
) -> Tuple[Dict[str, Image.Image], Dict[str, SettlerChoreographyPlan]]:
    base_frames, _tunic_frames, plans = build_non_walk_unit_frames_with_tunics(art_dir)
    return base_frames, plans


def build_all_unit_frames(
    art_dir: Path = UNIT_ART_DIR,
) -> Tuple[Dict[str, Image.Image], Dict[str, SettlerChoreographyPlan]]:
    """Run Stage 1 (plan + validate) -> Stage 2 (animate all roles) and return non-walk + walk base frames."""
    base_frames, _tunic_frames, plans = build_non_walk_unit_frames_with_tunics(art_dir)
    return base_frames, plans


def build_walk_atlas_frames_with_tunics(
    walk_dir: Path | None = None,
) -> Tuple[Dict[str, Image.Image], Dict[str, Image.Image]]:
    """Load all 540 full-stride 8-direction walk frames + matching 540 player-colorable tunic overlays."""
    from synthesize_full_walk_cycles import (
        ALL_ROLES,
        CANONICAL_DIRS,
        FRAME_COUNT,
        WALK_SYNTH_DIR,
    )

    src_dir = walk_dir if walk_dir is not None else WALK_SYNTH_DIR
    frames: Dict[str, Image.Image] = {}
    tunic_frames: Dict[str, Image.Image] = {}
    for role in ALL_ROLES:
        for dir_key in CANONICAL_DIRS:
            for f in range(FRAME_COUNT):
                fpath = src_dir / role / f"{dir_key}_{f}.webp"
                tpath = src_dir / role / f"{dir_key}_{f}_tunic.webp"
                if not fpath.exists() or not tpath.exists():
                    raise FileNotFoundError(
                        f"Missing synthesized walk/tunic frame: {fpath} / {tpath} "
                        "(run synthesize_full_walk_cycles.py first)"
                    )
                k = f"{role}_walk_{dir_key}_{f}"
                frames[k] = Image.open(fpath).convert("RGBA")
                tunic_frames[f"{k}_tunic"] = Image.open(tpath).convert("RGBA")
    return frames, tunic_frames


def build_walk_atlas_frames(walk_dir: Path | None = None) -> Dict[str, Image.Image]:
    frames, _tunic_frames = build_walk_atlas_frames_with_tunics(walk_dir)
    return frames


def build_all_unit_frames(art_dir: Path = UNIT_ART_DIR) -> Tuple[Dict[str, Image.Image], Dict[str, SettlerChoreographyPlan]]:
    """Run Stage 1 (plan + validate) -> Stage 2 (non-walk + 12-frame 8-dir walk frames) and return all unit sprite frames."""
    frames, plans = build_non_walk_unit_frames(art_dir)
    from synthesize_full_walk_cycles import WALK_SYNTH_DIR

    if WALK_SYNTH_DIR.exists():
        frames.update(build_walk_atlas_frames(WALK_SYNTH_DIR))
    else:
        for role, plan in plans.items():
            for dir_key in ("front", "back"):
                cut = _fit_cutout(art_dir / f"{role}_{dir_key}.webp", 58, 68)
                for f in range(plan.walk.frames):
                    frames[f"{role}_{dir_key}_{f}"] = render_walk_frame(cut, plan, f)
    return frames, plans


def render_qa_sheet(
    frames: Dict[str, Image.Image],
    plans: Dict[str, SettlerChoreographyPlan],
    out_path: Path,
) -> None:
    """Render a side-by-side contact sheet of every role's walk (8f), crouch (4f), and work (6f) strips."""
    cols = 18  # 8 walk + 4 crouch + 6 work
    rows = len(plans)
    pad_x, pad_y = 6, 20
    label_w = 128
    w = label_w + cols * (FRAME_W + pad_x) + 16
    h = 28 + rows * (FRAME_H + pad_y) + 12

    sheet = Image.new("RGBA", (w, h), (30, 38, 34, 255))
    d = ImageDraw.Draw(sheet)

    # Column section headers
    d.text((label_w + 8, 6), "WALK CYCLE (8 smooth periodic frames)", fill=(160, 235, 175, 255))
    d.text((label_w + 8 * (FRAME_W + pad_x) + 8, 6), "CROUCH / PICKUP (4f)", fill=(255, 224, 130, 255))
    d.text((label_w + 12 * (FRAME_W + pad_x) + 8, 6), "JOB / WORK CHOREOGRAPHY (6f)", fill=(165, 215, 255, 255))

    for r_idx, (role, plan) in enumerate(plans.items()):
        ry = 28 + r_idx * (FRAME_H + pad_y)
        d.line([(0, ry - 4), (w, ry - 4)], fill=(52, 64, 58, 255), width=1)
        d.text((10, ry + 26), role, fill=(245, 245, 245, 255))
        d.text((10, ry + 42), f"idles:{len(plan.idle_pool)}", fill=(175, 195, 180, 255))

        strip_keys: List[Tuple[int, str, str]] = []
        for f in range(8):
            wkey = f"{role}_walk_se_{f}" if f"{role}_walk_se_{f}" in frames else f"{role}_front_{f}"
            strip_keys.append((f, wkey, f"w{f}"))
        for f in range(4):
            strip_keys.append((8 + f, f"{role}_crouch_front_{f}", f"c{f}"))
        if plan.has_work_cycle:
            for f in range(6):
                lbl = f"a{f}*" if plan.work[f].strike_apex else f"a{f}"
                strip_keys.append((12 + f, f"{role}_work_{f}", lbl))

        for c_idx, key, tag in strip_keys:
            cx = label_w + c_idx * (FRAME_W + pad_x)
            # Ground baseline guide so any foot-slip is immediately visible
            d.line([(cx + 8, ry + FOOT_CY), (cx + FRAME_W - 8, ry + FOOT_CY)], fill=(70, 96, 78, 255), width=1)
            if key in frames:
                sheet.alpha_composite(frames[key], (cx, ry))
            d.text((cx + 4, ry + FRAME_H + 1), tag, fill=(185, 198, 188, 255))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    print(f"🖼️  Saved settler pipeline QA sheet -> {out_path} ({w}×{h})")


def main() -> None:
    ap = argparse.ArgumentParser(description="Build & inspect per-settler animation frames.")
    ap.add_argument("--qa", type=Path, default=None, help="Optional QA contact sheet output path.")
    args = ap.parse_args()

    frames, plans = build_all_unit_frames()
    print(f"✅ Animated {len(frames)} frames across {len(plans)} settler roles.")
    if args.qa:
        render_qa_sheet(frames, plans, args.qa)


if __name__ == "__main__":
    main()
