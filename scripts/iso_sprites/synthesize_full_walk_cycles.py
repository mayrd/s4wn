#!/usr/bin/env python3
"""
S4WN v3 — 3D-Projected Painterly Articulated Full-Stride Walk Cycle Synthesizer

Replaces stiff/limping diffusion walk strips with full, biomechanically symmetric,
zero-skate 12-frame walking animations across all 9 settler/worker/soldier roles
and all 5 canonical isometric directions (S, SE, E, NE, N; mirrored at runtime
for SW, W, NW).

Architecture:
  1. Preserves each role's charming hand-painted 5-direction upper body (head,
     face, hat/helmet, beard, tunic/armor, backpack, tools/weapons) cleanly above
     the tunic/skirt hem while preserving side-extending props (scythe, staff,
     bow, cloak, foreground sword blade).
  2. Drives a true 3D 2-bone analytical Inverse Kinematics skeleton (Pelvis ->
     Hip -> Thigh -> Knee -> Shin -> Ankle -> Sculpted Boot) through a smooth
     12-frame Richard Williams periodic walk gait (Contact -> Down -> Passing ->
     High-Point, with exact Left/Right symmetry: R(phi) = L(phi + pi)).
  3. Projects all 3D bones through the 2:1 isometric camera (pitch 28 deg,
     yaw {0, 45, 90, 135, 180} deg) with exact Z-depth sorting, depth shading
     between near/far legs, dual foot-contact ground shadows, and 4x supersampled
     painterly rendering with warm-sepia ink outlines matching the upper body.
  4. Applies pelvis-coupled vertical bob, lateral weight shift, subtle shoulder
     counter-roll, head stabilization, and arm counter-swing to the painted
     upper body so the whole character moves as one cohesive living settler.

Usage:
  python3 scripts/iso_sprites/synthesize_full_walk_cycles.py
  python3 scripts/iso_sprites/synthesize_full_walk_cycles.py --roles settler woodcutter swordsman --qa-dir /tmp/walk_qa
"""

from __future__ import annotations

import argparse
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
WALK_FRAMES_DIR = ROOT / "art_src" / "painted" / "walk_frames"
WALK_SYNTH_DIR = ROOT / "art_src" / "painted" / "walk_frames_v2"

CANVAS_W = 92
CANVAS_H = 100
SS = 4  # 4x supersampling for crisp painterly edges & ink outlines
FOOT_CX = CANVAS_W // 2  # 46
GROUND_Y = 89.0          # matches Pixi anchor (0.5, 0.89)
FRAME_COUNT = 12

CANONICAL_DIRS: Tuple[str, ...] = ("s", "se", "e", "ne", "n")
DIR_YAW_DEG: Dict[str, float] = {
    "s": 0.0,
    "se": 45.0,
    "e": 90.0,
    "ne": 135.0,
    "n": 180.0,
}
CAM_PITCH_RAD = math.radians(22.0)

ALL_ROLES: Tuple[str, ...] = (
    "settler",
    "settler_carry",
    "woodcutter",
    "miner",
    "builder",
    "farmer",
    "geologist",
    "swordsman",
    "archer",
)


@dataclass(frozen=True)
class RoleWalkStyle:
    role: str
    hip_cut_y: int                   # Tunic/skirt hem line in 84x96 source coordinates
    stride_fwd: float                # Forward heel reach (in @2x px)
    stride_back: float               # Backward toe push-off (in @2x px)
    foot_lift: float                 # Peak swing foot clearance off ground (in @2x px)
    hip_half_width: float            # 3D half distance between left & right hip sockets
    thigh_r: float                   # Thigh cylinder radius (@2x px)
    shin_r: float                    # Shin cylinder radius (@2x px)
    boot_len: float                  # Boot foot length heel-to-toe (@2x px)
    boot_h: float                    # Boot vertical thickness (@2x px)
    bob_amp: float                   # Pelvis vertical bounce amplitude (@2x px)
    sway_amp: float                  # Lateral pelvis weight shift (@2x px)
    lean_base_deg: float             # Subtle forward walking lean (side/3-4 views)
    arm_swing_px: float              # Counter-swing warp amplitude on upper body arm zone
    trouser_rgb: Tuple[int, int, int]
    boot_rgb: Tuple[int, int, int]
    sole_rgb: Tuple[int, int, int]
    metallic_greaves: bool = False
    preserve_left_x: int = 0         # Preserve prop pixels with x <= preserve_left_x below hip_cut_y
    preserve_right_x: int = 84       # Preserve prop pixels with x >= preserve_right_x below hip_cut_y
    preserve_green_cloak: bool = False
    preserve_silver_blade: bool = False
    ref_frame_idx: int = 2           # Cleanest passing reference frame in art_src/painted/walk_frames


ROLE_STYLES: Dict[str, RoleWalkStyle] = {
    "settler": RoleWalkStyle(
        role="settler",
        hip_cut_y=66,
        stride_fwd=12.4,
        stride_back=11.4,
        foot_lift=6.8,
        hip_half_width=4.4,
        thigh_r=4.1,
        shin_r=3.4,
        boot_len=8.4,
        boot_h=4.1,
        bob_amp=1.8,
        sway_amp=2.1,
        lean_base_deg=3.0,
        arm_swing_px=4.6,
        trouser_rgb=(110, 72, 48),
        boot_rgb=(92, 54, 34),
        sole_rgb=(42, 26, 18),
    ),
    "settler_carry": RoleWalkStyle(
        role="settler_carry",
        hip_cut_y=66,
        stride_fwd=11.2,
        stride_back=10.4,
        foot_lift=5.8,
        hip_half_width=4.6,
        thigh_r=4.1,
        shin_r=3.4,
        boot_len=8.4,
        boot_h=4.1,
        bob_amp=1.5,
        sway_amp=2.4,
        lean_base_deg=1.8,
        arm_swing_px=0.8,  # Hands stay steady cradling carried crate
        trouser_rgb=(108, 70, 48),
        boot_rgb=(92, 54, 34),
        sole_rgb=(42, 26, 18),
    ),
    "woodcutter": RoleWalkStyle(
        role="woodcutter",
        hip_cut_y=66,
        stride_fwd=12.6,
        stride_back=11.6,
        foot_lift=6.8,
        hip_half_width=4.6,
        thigh_r=4.3,
        shin_r=3.5,
        boot_len=8.6,
        boot_h=4.2,
        bob_amp=1.9,
        sway_amp=2.2,
        lean_base_deg=3.2,
        arm_swing_px=3.0,
        trouser_rgb=(96, 63, 44),
        boot_rgb=(84, 50, 34),
        sole_rgb=(38, 23, 16),
    ),
    "miner": RoleWalkStyle(
        role="miner",
        hip_cut_y=66,
        stride_fwd=11.8,
        stride_back=10.8,
        foot_lift=6.2,
        hip_half_width=4.7,
        thigh_r=4.3,
        shin_r=3.5,
        boot_len=8.6,
        boot_h=4.3,
        bob_amp=1.7,
        sway_amp=2.3,
        lean_base_deg=3.4,
        arm_swing_px=2.8,
        trouser_rgb=(94, 64, 46),
        boot_rgb=(78, 49, 35),
        sole_rgb=(36, 22, 16),
    ),
    "builder": RoleWalkStyle(
        role="builder",
        hip_cut_y=66,
        stride_fwd=12.0,
        stride_back=11.0,
        foot_lift=6.4,
        hip_half_width=4.7,
        thigh_r=4.2,
        shin_r=3.4,
        boot_len=8.4,
        boot_h=4.2,
        bob_amp=1.8,
        sway_amp=2.2,
        lean_base_deg=3.0,
        arm_swing_px=3.4,
        trouser_rgb=(104, 68, 44),
        boot_rgb=(88, 52, 34),
        sole_rgb=(40, 24, 16),
        preserve_right_x=56,  # Builder mallet tip in S view
    ),
    "farmer": RoleWalkStyle(
        role="farmer",
        hip_cut_y=66,
        stride_fwd=12.2,
        stride_back=11.2,
        foot_lift=6.6,
        hip_half_width=4.5,
        thigh_r=4.1,
        shin_r=3.4,
        boot_len=8.4,
        boot_h=4.1,
        bob_amp=1.8,
        sway_amp=2.1,
        lean_base_deg=3.0,
        arm_swing_px=3.2,
        trouser_rgb=(112, 74, 52),
        boot_rgb=(88, 56, 38),
        sole_rgb=(42, 26, 18),
        preserve_right_x=53,  # Wooden scythe handle on right side
    ),
    "geologist": RoleWalkStyle(
        role="geologist",
        hip_cut_y=66,
        stride_fwd=12.2,
        stride_back=11.2,
        foot_lift=6.8,
        hip_half_width=4.5,
        thigh_r=4.1,
        shin_r=3.4,
        boot_len=8.6,
        boot_h=4.2,
        bob_amp=1.8,
        sway_amp=2.1,
        lean_base_deg=3.5,
        arm_swing_px=2.8,
        trouser_rgb=(86, 64, 54),
        boot_rgb=(82, 52, 36),
        sole_rgb=(36, 22, 16),
        preserve_left_x=29,   # Cloak edge on left
        preserve_right_x=55,  # Walking staff on right in NE/N
    ),
    "swordsman": RoleWalkStyle(
        role="swordsman",
        hip_cut_y=66,
        stride_fwd=12.8,
        stride_back=11.8,
        foot_lift=7.0,
        hip_half_width=4.8,
        thigh_r=4.4,
        shin_r=3.6,
        boot_len=8.8,
        boot_h=4.3,
        bob_amp=1.9,
        sway_amp=2.0,
        lean_base_deg=3.5,
        arm_swing_px=2.6,
        trouser_rgb=(118, 114, 116),  # Steel greaves / chainmail legs
        boot_rgb=(88, 52, 36),
        sole_rgb=(36, 22, 16),
        metallic_greaves=True,
        preserve_right_x=56,          # Sword blade pointing right in NE
        preserve_silver_blade=True,   # Foreground silver blade in S/SE/E
    ),
    "archer": RoleWalkStyle(
        role="archer",
        hip_cut_y=66,
        stride_fwd=12.8,
        stride_back=11.8,
        foot_lift=7.2,
        hip_half_width=4.3,
        thigh_r=4.0,
        shin_r=3.3,
        boot_len=8.4,
        boot_h=4.1,
        bob_amp=1.9,
        sway_amp=2.0,
        lean_base_deg=3.5,
        arm_swing_px=3.4,
        trouser_rgb=(104, 68, 46),
        boot_rgb=(86, 52, 34),
        sole_rgb=(38, 22, 16),
        preserve_left_x=30,
        preserve_right_x=55,
        preserve_green_cloak=True,
    ),
}


# ── Color & Painterly Shading Utilities ──────────────────────────────


def _clamp_rgb(r: float, g: float, b: float) -> Tuple[int, int, int]:
    return (
        max(0, min(255, int(round(r)))),
        max(0, min(255, int(round(g)))),
        max(0, min(255, int(round(b)))),
    )


def _shade_rgb(rgb: Tuple[int, int, int], factor: float, warm_bias: float = 0.0) -> Tuple[int, int, int]:
    return _clamp_rgb(
        rgb[0] * factor + warm_bias * 14.0,
        rgb[1] * factor + warm_bias * 6.0,
        rgb[2] * factor - warm_bias * 6.0,
    )


# ── Upper-Body Extraction & Foreground Prop Separation ───────────────


def _extract_upper_layers(
    src_path: Path,
    style: RoleWalkStyle,
    direction: str,
) -> Tuple[Image.Image, Image.Image]:
    """
    Separate the 84x96 reference sprite into:
      - `upper_im`: Hand-painted head, torso, tunic, arms, backpack & side tools
        with the central static legs cleanly removed below `hip_cut_y`.
      - `fg_prop_im`: Optional foreground blade/prop pixels below `hip_cut_y`
        (e.g. swordsman's lowered steel sword blade crossing in front of thighs)
        composited ON TOP of the animated legs.
    """
    im = Image.open(src_path).convert("RGBA")
    arr = np.asarray(im, dtype=np.uint8).copy()
    h, w, _ = arr.shape
    alpha = arr[..., 3].astype(np.float32)

    yy, xx = np.mgrid[0:h, 0:w]
    cut_y = style.hip_cut_y

    # Default: erase everything below `cut_y` with a gentle 2.5px feather at the tunic hem
    keep_mask = np.clip((cut_y + 1.5 - yy) / 2.5, 0.0, 1.0)

    # Preserve side-extending tools (scythe, walking staff, mallet, cloak tails, bow)
    if style.preserve_left_x > 0:
        keep_mask = np.maximum(keep_mask, (xx <= style.preserve_left_x).astype(np.float32))
    if style.preserve_right_x < w:
        keep_mask = np.maximum(keep_mask, (xx >= style.preserve_right_x).astype(np.float32))

    if style.preserve_green_cloak:
        r = arr[..., 0].astype(np.int16)
        g = arr[..., 1].astype(np.int16)
        b = arr[..., 2].astype(np.int16)
        # Archer's forest-green cape hem sits behind/beside legs
        is_green_cape = (g > r + 5) & (g > b + 12) & (yy <= 78) & (alpha > 40)
        keep_mask = np.maximum(keep_mask, is_green_cape.astype(np.float32))

    # Extract foreground silver sword blade for swordsman in S/SE/E
    fg_arr = np.zeros_like(arr)
    if style.preserve_silver_blade and direction in ("s", "se", "e"):
        r = arr[..., 0].astype(np.float32)
        g = arr[..., 1].astype(np.float32)
        b = arr[..., 2].astype(np.float32)
        mx = np.maximum(np.maximum(r, g), b)
        mn = np.minimum(np.minimum(r, g), b)
        sat = (mx - mn) / np.maximum(mx, 1.0)
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        # Bright metallic steel pixels below hip_cut_y belonging to the lowered sword blade
        x_cond = (xx <= 42) if direction == "s" else (xx >= 22) & (xx <= 62)
        blade_core = (yy >= cut_y - 1) & (yy <= 76) & x_cond & (sat < 0.22) & (lum > 118) & (alpha > 80)
        # Include 1px dark outline right around the blade so it stays razor crisp
        blade_dil = ndimage.binary_dilation(blade_core, iterations=1) & (yy >= cut_y - 1) & (yy <= 77) & (alpha > 60)
        # Only take outline pixels that are dark (ink) or silvery, never trouser/skin pixels
        is_ink_or_steel = (lum < 68) | ((sat < 0.24) & (lum > 105))
        blade_mask = blade_core | (blade_dil & is_ink_or_steel)
        fg_arr[blade_mask] = arr[blade_mask]
        # Don't leave a duplicate behind the legs
        keep_mask[blade_mask & (yy > cut_y)] = 0.0

    # Keep upper tunic hem cleanly rounded at the center (prevents flat horizontal ruler cut)
    hem_curve = 1.8 * np.cos(((xx - w * 0.5) / 14.0) * math.pi * 0.5)
    hem_curve = np.clip(hem_curve, -1.0, 1.8)
    curved_cut = cut_y + hem_curve
    curved_keep = np.clip((curved_cut + 1.2 - yy) / 2.2, 0.0, 1.0)
    # Apply curved hem inside central body corridor
    in_corridor = (xx > style.preserve_left_x) & (xx < style.preserve_right_x)
    if style.preserve_green_cloak:
        r = arr[..., 0].astype(np.int16)
        g = arr[..., 1].astype(np.int16)
        b = arr[..., 2].astype(np.int16)
        in_corridor = in_corridor & ~((g > r + 5) & (g > b + 12) & (yy <= 78))
    keep_mask = np.where(in_corridor, curved_keep, keep_mask)

    arr[..., 3] = np.clip(np.round(alpha * keep_mask), 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA"), Image.fromarray(fg_arr, "RGBA")


# ── 3D Walk Kinematics & 2-Bone Analytical IK ────────────────────────


def _project_3d(
    x_lat: float,
    y_up: float,
    z_fwd: float,
    yaw_rad: float,
) -> Tuple[float, float, float]:
    """
    Project 3D character point (x_lat=right, y_up=up from ground, z_fwd=forward)
    to 2:1 isometric screen coordinates (sx, sy, v_depth).
    Larger v_depth = closer to camera (drawn later / brighter).
    """
    sin_y = math.sin(yaw_rad)
    cos_y = math.cos(yaw_rad)
    u_right = z_fwd * sin_y - x_lat * cos_y
    v_depth = z_fwd * cos_y + x_lat * sin_y

    # Subtle 3D perspective width/height boost on near limbs in S/N views
    persp = 1.0 + 0.0042 * v_depth
    sx = FOOT_CX + u_right * persp
    sy = GROUND_Y - y_up * math.cos(CAM_PITCH_RAD) + v_depth * math.sin(CAM_PITCH_RAD)
    return sx, sy, v_depth


def _leg_foot_trajectory(
    t: float,
    style: RoleWalkStyle,
) -> Tuple[float, float, float]:
    """
    Evaluate one leg's 3D ankle/foot trajectory for normalized phase t in [0, 1):
      - t in [0.00, 0.50]: STANCE PHASE (linear z_fwd glide -> zero foot skating!)
      - t in [0.50, 1.00]: SWING PHASE (high lifted knee pass -> extended heel strike!)
    Returns (z_fwd, y_foot_lift, foot_pitch_rad).
      foot_pitch_rad > 0 -> toe pitched UP (heel strike)
      foot_pitch_rad < 0 -> toe pitched DOWN (push-off / trailing swing)
    """
    t = t % 1.0
    z_front = style.stride_fwd
    z_back = -style.stride_back

    if t < 0.5:
        u = t / 0.5  # 0.0 = Contact, 0.5 = Mid-Stance, 1.0 = Toe-Off
        # Linear glide across the ground keeps planted boot locked to terrain
        z_fwd = z_front + (z_back - z_front) * u
        if u < 0.14:
            # Heel strike settling flat onto sole
            k = u / 0.14
            y_lift = 0.0
            pitch = math.radians(22.0 * (1.0 - k))
        elif u < 0.78:
            # Flat planted sole carrying body weight
            y_lift = 0.0
            pitch = 0.0
        else:
            # Heel rolling up onto toe for vigorous push-off
            k = (u - 0.78) / 0.22
            y_lift = 1.8 * (k * k)
            pitch = math.radians(-28.0 * k)
    else:
        u = (t - 0.5) / 0.5  # 0.0 = Toe-Off, 0.5 = Passing, 1.0 = Next Contact
        # Smooth S-curve with gentle forward extension overshoot at u=0.86
        base_s = 0.5 - 0.5 * math.cos(math.pi * u)
        overshoot = 1.4 * math.sin(math.pi * u) * max(0.0, u - 0.5) * 2.0
        z_fwd = z_back + (z_front - z_back) * base_s + overshoot

        # Asymmetric lift arch peaking cleanly near Passing (u ~ 0.44)
        lift_curve = math.sin(math.pi * (u ** 0.82))
        y_lift = style.foot_lift * (lift_curve ** 1.15)

        if u < 0.55:
            # Trailing toe-down during lift & pass
            k = u / 0.55
            pitch = math.radians(-28.0 + 16.0 * k)
        else:
            # Swing foot dorsiflexes toe-up preparing for crisp heel strike
            k = (u - 0.55) / 0.45
            pitch = math.radians(-12.0 + 34.0 * k)

    return z_fwd, y_lift, pitch


def _solve_2bone_ik_leg(
    hip: Tuple[float, float, float],
    ankle: Tuple[float, float, float],
    l_thigh: float,
    l_shin: float,
) -> Tuple[float, float, float]:
    """
    Analytical 2-bone IK in the sagittal (Y_up, Z_fwd) plane, solving for a
    biomechanically forward-bending knee (+Z_fwd bend direction).
    """
    hx, hy, hz = hip
    ax, ay, az = ankle
    dy = ay - hy
    dz = az - hz
    dist_yz = math.hypot(dy, dz)
    max_reach = l_thigh + l_shin - 0.25
    min_reach = abs(l_thigh - l_shin) + 0.5
    d = max(min_reach, min(max_reach, dist_yz))

    # Law of cosines for interior hip angle
    cos_a = (l_thigh * l_thigh + d * d - l_shin * l_shin) / (2.0 * l_thigh * d)
    cos_a = max(-1.0, min(1.0, cos_a))
    sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))

    # Unit vector from hip -> ankle in (y_up, z_fwd)
    uy = dy / max(1e-5, dist_yz)
    uz = dz / max(1e-5, dist_yz)
    # Forward-pointing perpendicular to (uy, uz): since leg points downward (uy < 0),
    # perpendicular (+uz, -uy) points toward +Z_fwd (knee always bends forward!).
    py = uz
    pz = -uy

    ky = hy + l_thigh * (uy * cos_a + py * sin_a)
    kz = hz + l_thigh * (uz * cos_a + pz * sin_a)
    kx = hx + (ax - hx) * 0.52
    return (kx, ky, kz)


# ── 4x Supersampled Painterly Limb & Boot Drawing ────────────────────


def _draw_painterly_segment(
    canvas: Image.Image,
    p0: Tuple[float, float],
    p1: Tuple[float, float],
    r0: float,
    r1: float,
    base_rgb: Tuple[int, int, int],
    depth_shade: float,
    metallic: bool = False,
) -> None:
    """
    Draw a single smooth tapered limb segment (thigh or shin) at 4x resolution
    with warm-sepia ink outline, cylindrical top-left sunlight shading, and
    soft specular highlight matching hand-painted storybook art.
    """
    x0, y0 = p0[0] * SS, p0[1] * SS
    x1, y1 = p1[0] * SS, p1[1] * SS
    rad0, rad1 = r0 * SS, r1 * SS
    outline_px = 1.65 * SS

    dx, dy = x1 - x0, y1 - y0
    seg_len = math.hypot(dx, dy)
    if seg_len < 0.5:
        nx, ny = 1.0, 0.0
    else:
        nx, ny = -dy / seg_len, dx / seg_len

    # Ensure normal points generally toward upper-left sunlight (-0.7, -0.7)
    if nx * -0.7 + ny * -0.7 < 0:
        nx, ny = -nx, -ny

    draw = ImageDraw.Draw(canvas, "RGBA")

    def _capsule_poly(rx0: float, rx1: float, shift_n: float = 0.0) -> List[Tuple[float, float]]:
        ox0, oy0 = x0 + nx * shift_n, y0 + ny * shift_n
        ox1, oy1 = x1 + nx * shift_n, y1 + ny * shift_n
        return [
            (ox0 + nx * rx0, oy0 + ny * rx0),
            (ox1 + nx * rx1, oy1 + ny * rx1),
            (ox1 - nx * rx1, oy1 - ny * rx1),
            (ox0 - nx * rx0, oy0 - ny * rx0),
        ]

    ink_rgb = _shade_rgb((42, 26, 17), max(0.75, depth_shade))
    dark_rgb = _shade_rgb(base_rgb, 0.68 * depth_shade, warm_bias=-0.2)
    mid_rgb = _shade_rgb(base_rgb, 1.02 * depth_shade, warm_bias=0.1)
    lit_rgb = _shade_rgb(base_rgb, (1.42 if metallic else 1.24) * depth_shade, warm_bias=0.35)

    # 1. Warm-sepia ink silhouette outline
    or0, or1 = rad0 + outline_px, rad1 + outline_px
    draw.polygon(_capsule_poly(or0, or1), fill=(*ink_rgb, 255))
    draw.ellipse((x0 - or0, y0 - or0, x0 + or0, y0 + or0), fill=(*ink_rgb, 255))
    draw.ellipse((x1 - or1, y1 - or1, x1 + or1, y1 + or1), fill=(*ink_rgb, 255))

    # 2. Shadow-side base fill
    draw.polygon(_capsule_poly(rad0, rad1), fill=(*dark_rgb, 255))
    draw.ellipse((x0 - rad0, y0 - rad0, x0 + rad0, y0 + rad0), fill=(*dark_rgb, 255))
    draw.ellipse((x1 - rad1, y1 - rad1, x1 + rad1, y1 + rad1), fill=(*dark_rgb, 255))

    # 3. Midtone body shifted slightly toward sunlight
    mr0, mr1 = rad0 * 0.78, rad1 * 0.78
    draw.polygon(_capsule_poly(mr0, mr1, shift_n=rad0 * 0.16), fill=(*mid_rgb, 255))
    draw.ellipse(
        (x0 + nx * rad0 * 0.16 - mr0, y0 + ny * rad0 * 0.16 - mr0,
         x0 + nx * rad0 * 0.16 + mr0, y0 + ny * rad0 * 0.16 + mr0),
        fill=(*mid_rgb, 255),
    )

    # 4. Sunlit painterly highlight ridge
    hr0, hr1 = rad0 * 0.36, rad1 * 0.36
    draw.polygon(_capsule_poly(hr0, hr1, shift_n=rad0 * 0.44), fill=(*lit_rgb, 215 if metallic else 175))


def _draw_painterly_boot(
    canvas: Image.Image,
    ankle_3d: Tuple[float, float, float],
    foot_pitch: float,
    yaw_rad: float,
    style: RoleWalkStyle,
    depth_shade: float,
) -> None:
    """
    Draw a sculpted medieval leather boot in 3D space (cuff + ankle + vamp +
    rounded toe box + dark sole & heel) projected cleanly at 4x supersampling.
    """
    ax, ay, az = ankle_3d
    # Boot local offsets along walking axis (z_fwd) and vertical (y_up)
    cp, sp = math.cos(foot_pitch), math.sin(foot_pitch)

    def _boot_pt(dz_local: float, dy_local: float, dx_local: float = 0.0) -> Tuple[float, float]:
        # Pitch around ankle: positive pitch lifts toe (+dz -> +dy)
        dz_rot = dz_local * cp - dy_local * sp
        dy_rot = dz_local * sp + dy_local * cp
        sx, sy, _ = _project_3d(ax + dx_local, max(-0.5, ay + dy_rot), az + dz_rot, yaw_rad)
        return (sx * SS, sy * SS)

    heel_len = style.boot_len * 0.30
    toe_len = style.boot_len * 0.70
    bh = style.boot_h

    # Key 3D boot landmarks
    p_cuff_b = _boot_pt(-heel_len * 0.85, bh * 0.95)
    p_cuff_f = _boot_pt(toe_len * 0.28, bh * 0.85)
    p_toe_top = _boot_pt(toe_len * 0.95, bh * 0.32)
    p_toe_bot = _boot_pt(toe_len * 1.02, -bh * 0.18)
    p_ball_bot = _boot_pt(toe_len * 0.32, -bh * 0.25)
    p_heel_bot = _boot_pt(-heel_len * 0.95, -bh * 0.22)
    p_heel_mid = _boot_pt(-heel_len * 1.02, bh * 0.28)

    # Expand sideways ONLY in X (for S/N views) so boots stay compact & never balloon vertically!
    cos_y = abs(math.cos(yaw_rad))
    side_expand_x = (2.5 * cos_y + 0.6) * SS

    pts_upper = [p_cuff_b, p_cuff_f, p_toe_top, p_toe_bot, p_ball_bot, p_heel_bot, p_heel_mid]
    xs = [p[0] for p in pts_upper]
    ys = [p[1] for p in pts_upper]
    cx_b = sum(xs) / len(xs)
    cy_b = sum(ys) / len(ys)

    def _expand(pts: List[Tuple[float, float]], pad_x: float, pad_y: float) -> List[Tuple[float, float]]:
        out = []
        for px, py in pts:
            vx, vy = px - cx_b, py - cy_b
            sx_dir = 1.0 if vx >= 0 else -1.0
            sy_dir = 1.0 if vy >= 0 else -1.0
            vl = max(1e-4, math.hypot(vx, vy))
            out.append((px + (vx / vl) * pad_x * 0.6 + sx_dir * pad_x * 0.4, py + (vy / vl) * pad_y + sy_dir * 0.0))
        return out

    ink_rgb = _shade_rgb((36, 21, 14), max(0.75, depth_shade))
    boot_dark = _shade_rgb(style.boot_rgb, 0.72 * depth_shade)
    boot_mid = _shade_rgb(style.boot_rgb, 1.04 * depth_shade, warm_bias=0.15)
    boot_lit = _shade_rgb(style.boot_rgb, 1.32 * depth_shade, warm_bias=0.35)
    cuff_rgb = _shade_rgb(style.boot_rgb, 0.88 * depth_shade, warm_bias=0.25)
    sole_col = _shade_rgb(style.sole_rgb, depth_shade)

    draw = ImageDraw.Draw(canvas, "RGBA")
    out_pad_x = side_expand_x + 1.55 * SS
    out_pad_y = 1.55 * SS

    # 1. Ink outline around full boot
    draw.polygon(_expand(pts_upper, out_pad_x, out_pad_y), fill=(*ink_rgb, 255))

    # 2. Boot shadow body
    draw.polygon(_expand(pts_upper, side_expand_x, 0.1 * SS), fill=(*boot_dark, 255))

    # 3. Boot midtone upper vamp
    vamp_pts = [p_cuff_b, p_cuff_f, p_toe_top, p_ball_bot, p_heel_mid]
    draw.polygon(_expand(vamp_pts, side_expand_x * 0.75, -0.2 * SS), fill=(*boot_mid, 255))

    # 4. Darker thick sole & heel block along bottom edge
    sole_pts = [
        (p_heel_bot[0], p_heel_bot[1] - 0.7 * SS),
        (p_ball_bot[0], p_ball_bot[1] - 0.6 * SS),
        (p_toe_bot[0], p_toe_bot[1] - 0.5 * SS),
        (p_toe_bot[0], p_toe_bot[1] + 0.4 * SS),
        (p_ball_bot[0], p_ball_bot[1] + 0.5 * SS),
        (p_heel_bot[0], p_heel_bot[1] + 0.6 * SS),
    ]
    draw.polygon(_expand(sole_pts, side_expand_x * 0.82, 0.05 * SS), fill=(*sole_col, 255))

    # 5. Rolled boot cuff highlight at ankle
    p_cuff_c = ((p_cuff_b[0] + p_cuff_f[0]) * 0.5, (p_cuff_b[1] + p_cuff_f[1]) * 0.5)
    cuff_rx = (style.shin_r + 0.95) * SS
    cuff_ry = 1.5 * SS
    draw.ellipse(
        (p_cuff_c[0] - cuff_rx, p_cuff_c[1] - cuff_ry,
         p_cuff_c[0] + cuff_rx, p_cuff_c[1] + cuff_ry),
        fill=(*cuff_rgb, 255),
        outline=(*ink_rgb, 220),
        width=max(1, int(round(0.85 * SS))),
    )

    # 6. Warm sunlit toe highlight dot
    p_hi = (
        p_toe_top[0] * 0.62 + p_cuff_f[0] * 0.38,
        p_toe_top[1] * 0.62 + p_cuff_f[1] * 0.38,
    )
    hi_rx = 1.6 * SS
    hi_ry = 0.9 * SS
    draw.ellipse((p_hi[0] - hi_rx, p_hi[1] - hi_ry, p_hi[0] + hi_rx, p_hi[1] + hi_ry), fill=(*boot_lit, 180))


def _draw_leg_assembly(
    canvas: Image.Image,
    hip_3d: Tuple[float, float, float],
    knee_3d: Tuple[float, float, float],
    ankle_3d: Tuple[float, float, float],
    foot_pitch: float,
    yaw_rad: float,
    style: RoleWalkStyle,
    depth_shade: float,
) -> None:
    """Draw one complete articulated leg (thigh + knee + shin + boot) in back-to-front order."""
    p_hip = _project_3d(*hip_3d, yaw_rad)
    p_knee = _project_3d(*knee_3d, yaw_rad)
    p_ankle = _project_3d(*ankle_3d, yaw_rad)

    # Order thigh vs shin by depth so foreshortened bent knees layer cleanly in S/N views!
    if p_knee[2] >= p_ankle[2]:
        _draw_painterly_boot(canvas, ankle_3d, foot_pitch, yaw_rad, style, depth_shade * 0.96)
        _draw_painterly_segment(
            canvas, (p_knee[0], p_knee[1]), (p_ankle[0], p_ankle[1]),
            style.shin_r * 1.05, style.shin_r * 0.88,
            style.trouser_rgb, depth_shade * 0.96, metallic=style.metallic_greaves,
        )
        _draw_painterly_segment(
            canvas, (p_hip[0], p_hip[1]), (p_knee[0], p_knee[1]),
            style.thigh_r * 1.06, style.thigh_r * 0.92,
            style.trouser_rgb, depth_shade * 1.02, metallic=style.metallic_greaves,
        )
    else:
        _draw_painterly_segment(
            canvas, (p_hip[0], p_hip[1]), (p_knee[0], p_knee[1]),
            style.thigh_r * 1.06, style.thigh_r * 0.92,
            style.trouser_rgb, depth_shade * 0.96, metallic=style.metallic_greaves,
        )
        _draw_painterly_segment(
            canvas, (p_knee[0], p_knee[1]), (p_ankle[0], p_ankle[1]),
            style.shin_r * 1.05, style.shin_r * 0.88,
            style.trouser_rgb, depth_shade * 1.02, metallic=style.metallic_greaves,
        )
        _draw_painterly_boot(canvas, ankle_3d, foot_pitch, yaw_rad, style, depth_shade * 1.04)


# ── Upper-Body Living Secondary Motion Warp ──────────────────────────


def _warp_upper_body(
    upper_im: Image.Image,
    *,
    dx: float,
    dy: float,
    torso_tilt_deg: float,
    arm_swing_px: float,
    arm_phase: float,
    tunic_sway_px: float,
    direction: str,
) -> Image.Image:
    """
    Place the 84x96 upper-body sprite onto the 92x100 frame with smooth, crisp
    living motion: pelvis bob/sway, subtle shoulder roll/lean, head counter-
    stabilization, counter-phase arm swing, and soft tunic hem drape.
    """
    src = np.asarray(upper_im, dtype=np.float32)
    sh, sw, _ = src.shape
    pad_x = (CANVAS_W - sw) * 0.5
    pad_y = GROUND_Y - 87.0

    yy_dst, xx_dst = np.mgrid[0:CANVAS_H, 0:CANVAS_W].astype(np.float32)
    x_rel = xx_dst - pad_x - dx
    y_rel = yy_dst - pad_y - dy

    pivot_x = sw * 0.5
    pivot_y = 62.0

    head_w = np.clip((37.0 - y_rel) / 7.0, 0.0, 1.0)
    torso_w = np.clip((pivot_y + 4.0 - y_rel) / 14.0, 0.0, 1.0)
    arm_y_w = np.clip((y_rel - 39.0) / 6.0, 0.0, 1.0) * np.clip((66.0 - y_rel) / 6.0, 0.0, 1.0)
    hem_w = np.clip((y_rel - 56.0) / 8.0, 0.0, 1.0) * np.clip((71.0 - y_rel) / 5.0, 0.0, 1.0)

    eff_deg = torso_tilt_deg * torso_w * (1.0 - 0.65 * head_w)
    ang = np.deg2rad(eff_deg)
    ca, sa = np.cos(ang), np.sin(ang)
    rx = x_rel - pivot_x
    ry = y_rel - pivot_y
    xs = pivot_x + rx * ca + ry * sa
    ys = pivot_y - rx * sa + ry * ca

    if direction in ("s", "n"):
        side_sign = np.clip((x_rel - pivot_x) / 10.0, -1.0, 1.0)
        outer_w = np.clip((np.abs(x_rel - pivot_x) - 6.0) / 6.0, 0.0, 1.0)
        ys = ys - (arm_swing_px * 0.65 * arm_phase) * side_sign * outer_w * arm_y_w
        xs = xs - (tunic_sway_px * 0.30) * hem_w
    else:
        arm_reach_w = np.clip((y_rel - 42.0) / 8.0, 0.0, 1.0) * np.clip((66.0 - y_rel) / 6.0, 0.0, 1.0)
        xs = xs - (arm_swing_px * 0.52 * arm_phase) * arm_reach_w
        xs = xs - (tunic_sway_px * 0.40) * hem_w

    out = np.zeros((CANVAS_H, CANVAS_W, 4), dtype=np.uint8)
    for ch in range(4):
        sampled = ndimage.map_coordinates(
            src[..., ch],
            [ys, xs],
            order=1,
            mode="constant",
            cval=0.0,
        )
        out[..., ch] = np.clip(np.round(sampled), 0, 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


# ── Single Frame Synthesis ───────────────────────────────────────────


def render_walk_frame(
    upper_im: Image.Image,
    fg_prop_im: Image.Image,
    style: RoleWalkStyle,
    direction: str,
    frame_idx: int,
) -> Image.Image:
    """Synthesize one complete 92x100 @2x walking frame for `(style, direction, frame_idx)`."""
    yaw_rad = math.radians(DIR_YAW_DEG[direction])
    t_l = frame_idx / float(FRAME_COUNT)
    t_r = (t_l + 0.5) % 1.0
    phi = 2.0 * math.pi * t_l

    # 1. Pelvis vertical bob (dips smoothly at Down f1/f7, crests at High-Point f4/f10)
    bob_y = -style.bob_amp * math.sin(2.0 * phi - 0.25)
    # Lateral pelvis weight shift onto stance leg (Left stance: -X, Right stance: +X)
    sway_x = -style.sway_amp * math.sin(phi)
    # Subtle pelvis yaw twist into leading leg
    pelvis_twist_z = 1.8 * math.cos(phi)

    # Calibrated to exact hip-to-ground distance so stance leg is tall & straight at Passing
    # and gently flexed (~16 deg) at Down — ZERO kneeling or squatting!
    hip_y_rest = 24.8
    hip_y = hip_y_rest + bob_y

    hip_l = (-style.hip_half_width + sway_x, hip_y, +pelvis_twist_z)
    hip_r = (+style.hip_half_width + sway_x, hip_y, -pelvis_twist_z)

    # 2. Evaluate 3D foot/ankle trajectories (Left & Right strictly symmetric!)
    zl, lift_l, pitch_l = _leg_foot_trajectory(t_l, style)
    zr, lift_r, pitch_r = _leg_foot_trajectory(t_r, style)

    ankle_base_y = style.boot_h * 0.52
    ankle_l = (-style.hip_half_width * 0.90 + sway_x * 0.22, ankle_base_y + lift_l, zl)
    ankle_r = (+style.hip_half_width * 0.90 + sway_x * 0.22, ankle_base_y + lift_r, zr)

    # 3. Solve 2-bone analytical IK with exact leg bone lengths matching hip_y_high (~26.6 - 2.1 = 24.5)
    l_thigh = 12.6
    l_shin = 12.2
    knee_l = _solve_2bone_ik_leg(hip_l, ankle_l, l_thigh, l_shin)
    knee_r = _solve_2bone_ik_leg(hip_r, ankle_r, l_thigh, l_shin)

    # 4. Compute supersampled 4x canvas for ground shadows + both articulated legs
    ss_canvas = Image.new("RGBA", (CANVAS_W * SS, CANVAS_H * SS), (0, 0, 0, 0))
    draw_ss = ImageDraw.Draw(ss_canvas, "RGBA")

    # 4a. Ground shadows: soft torso pool + crisp per-foot contact shadows
    torso_g = _project_3d(sway_x * 0.7, 0.0, 0.0, yaw_rad)
    trx, try_ = 12.5 * SS, 4.6 * SS
    draw_ss.ellipse(
        (torso_g[0] * SS - trx, torso_g[1] * SS - try_,
         torso_g[0] * SS + trx, torso_g[1] * SS + try_),
        fill=(18, 12, 8, 50),
    )

    for foot_x, foot_z, foot_lift in (
        (ankle_l[0], ankle_l[2], lift_l),
        (ankle_r[0], ankle_r[2], lift_r),
    ):
        g_pt = _project_3d(foot_x, 0.0, foot_z, yaw_rad)
        lift_frac = min(1.0, foot_lift / max(1.0, style.foot_lift))
        f_rx = (5.2 - 1.3 * lift_frac) * SS
        f_ry = (2.4 - 0.6 * lift_frac) * SS
        f_alpha = int(round(108 - 60 * lift_frac))
        draw_ss.ellipse(
            (g_pt[0] * SS - f_rx, g_pt[1] * SS - f_ry,
             g_pt[0] * SS + f_rx, g_pt[1] * SS + f_ry),
            fill=(16, 10, 6, f_alpha),
        )

    # 4b. Depth-sort Left vs Right leg by average 3D camera depth (far leg first & darker!)
    _, _, d_hl = _project_3d(*hip_l, yaw_rad)
    _, _, d_kl = _project_3d(*knee_l, yaw_rad)
    _, _, d_al = _project_3d(*ankle_l, yaw_rad)
    depth_l = (d_hl + d_kl + d_al) / 3.0

    _, _, d_hr = _project_3d(*hip_r, yaw_rad)
    _, _, d_kr = _project_3d(*knee_r, yaw_rad)
    _, _, d_ar = _project_3d(*ankle_r, yaw_rad)
    depth_r = (d_hr + d_kr + d_ar) / 3.0

    legs = [
        (depth_l, hip_l, knee_l, ankle_l, pitch_l),
        (depth_r, hip_r, knee_r, ankle_r, pitch_r),
    ]
    legs.sort(key=lambda item: item[0])

    depth_delta = abs(legs[1][0] - legs[0][0])
    far_shade = 0.76 if depth_delta > 1.8 else 0.90
    near_shade = 1.05

    for idx, (_d, h3, k3, a3, pitch) in enumerate(legs):
        shade = far_shade if idx == 0 else near_shade
        _draw_leg_assembly(ss_canvas, h3, k3, a3, pitch, yaw_rad, style, shade)

    # Soft tunic-hem ambient occlusion shadow right across upper thighs so legs tuck naturally under tunic
    pelvis_now = _project_3d(sway_x, hip_y, 0.0, yaw_rad)
    hem_y_ss = (pelvis_now[1] + 2.5) * SS
    hem_rx_ss = 10.5 * SS
    hem_ry_ss = 3.2 * SS
    hem_mask = Image.new("RGBA", ss_canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(hem_mask, "RGBA").ellipse(
        (pelvis_now[0] * SS - hem_rx_ss, hem_y_ss - hem_ry_ss,
         pelvis_now[0] * SS + hem_rx_ss, hem_y_ss + hem_ry_ss),
        fill=(24, 14, 8, 85),
    )
    # Apply hem shadow ONLY onto opaque leg pixels
    leg_arr = np.asarray(ss_canvas, dtype=np.float32)
    sh_arr = np.asarray(hem_mask, dtype=np.float32)
    sh_a = (sh_arr[..., 3:4] / 255.0) * (leg_arr[..., 3:4] / 255.0)
    leg_arr[..., :3] = leg_arr[..., :3] * (1.0 - sh_a) + sh_arr[..., :3] * sh_a
    ss_canvas = Image.fromarray(np.clip(np.round(leg_arr), 0, 255).astype(np.uint8), "RGBA")

    # Downsample 4x -> @2x with crisp Lanczos filtering
    legs_2x = ss_canvas.resize((CANVAS_W, CANVAS_H), Image.LANCZOS)

    # 5. Compute pelvis screen delta for upper body so tunic hem stays locked to hips!
    pelvis_rest = _project_3d(0.0, hip_y_rest, 0.0, yaw_rad)
    ub_dx = pelvis_now[0] - pelvis_rest[0]
    ub_dy = pelvis_now[1] - pelvis_rest[1]

    if direction == "s":
        torso_tilt = 3.8 * math.sin(phi)
        arm_phase = math.cos(phi)
        tunic_sway = 1.8 * math.sin(phi)
    elif direction == "n":
        torso_tilt = -3.8 * math.sin(phi)
        arm_phase = -math.cos(phi)
        tunic_sway = -1.8 * math.sin(phi)
    else:
        torso_tilt = style.lean_base_deg + 1.8 * math.cos(2.0 * phi)
        arm_phase = math.cos(phi)
        tunic_sway = 2.0 * math.cos(phi)

    upper_warped = _warp_upper_body(
        upper_im,
        dx=ub_dx,
        dy=ub_dy,
        torso_tilt_deg=torso_tilt,
        arm_swing_px=style.arm_swing_px,
        arm_phase=arm_phase,
        tunic_sway_px=tunic_sway,
        direction=direction,
    )

    frame = Image.new("RGBA", (CANVAS_W, CANVAS_H), (0, 0, 0, 0))
    frame.alpha_composite(legs_2x)
    frame.alpha_composite(upper_warped)

    if fg_prop_im.getbbox() is not None:
        fg_warped = _warp_upper_body(
            fg_prop_im,
            dx=ub_dx,
            dy=ub_dy,
            torso_tilt_deg=torso_tilt,
            arm_swing_px=style.arm_swing_px,
            arm_phase=arm_phase,
            tunic_sway_px=tunic_sway,
            direction=direction,
        )
        frame.alpha_composite(fg_warped)

    return frame


# ── Batch Synthesis & QA Contact Sheets ──────────────────────────────


def synthesize_role(
    role: str,
    out_dir: Path,
    qa_dir: Optional[Path] = None,
) -> Dict[str, List[Image.Image]]:
    style = ROLE_STYLES[role]
    role_out = out_dir / role
    role_out.mkdir(parents=True, exist_ok=True)

    by_dir: Dict[str, List[Image.Image]] = {}
    for d in CANONICAL_DIRS:
        ref_path = WALK_FRAMES_DIR / role / f"{d}_{style.ref_frame_idx}.webp"
        if not ref_path.exists():
            ref_path = WALK_FRAMES_DIR / role / f"{d}_0.webp"
        upper_im, fg_prop_im = _extract_upper_layers(ref_path, style, d)

        frames: List[Image.Image] = []
        for f_idx in range(FRAME_COUNT):
            fr = render_walk_frame(upper_im, fg_prop_im, style, d, f_idx)
            fr.save(role_out / f"{d}_{f_idx}.webp", "WEBP", lossless=True)
            frames.append(fr)
        by_dir[d] = frames

    if qa_dir is not None:
        qa_dir.mkdir(parents=True, exist_ok=True)
        _write_qa_artifacts(role, by_dir, qa_dir)

    return by_dir


def _write_qa_artifacts(
    role: str,
    by_dir: Dict[str, List[Image.Image]],
    qa_dir: Path,
) -> None:
    """Save a crisp 12-frame × 5-direction contact sheet + animated WebP loop for visual QA."""
    header_h = 34
    label_w = 56
    pad = 4
    cell_w = CANVAS_W + pad
    cell_h = CANVAS_H + pad + 14
    sheet_w = label_w + FRAME_COUNT * cell_w + 10
    sheet_h = header_h + len(CANONICAL_DIRS) * cell_h + 10

    sheet = Image.new("RGBA", (sheet_w, sheet_h), (26, 36, 30, 255))
    draw = ImageDraw.Draw(sheet)
    draw.text(
        (10, 10),
        f"FULL-STRIDE 3D-IK WALK QA — {role.upper()} ({CANVAS_W}x{CANVAS_H} @2x, {FRAME_COUNT}f)",
        fill=(235, 242, 225, 255),
    )

    for row_idx, d in enumerate(CANONICAL_DIRS):
        y0 = header_h + row_idx * cell_h
        draw.text((10, y0 + 40), d.upper(), fill=(140, 235, 165, 255))
        for f_idx, fr in enumerate(by_dir[d]):
            x0 = label_w + f_idx * cell_w
            draw.rectangle((x0, y0, x0 + CANVAS_W, y0 + CANVAS_H), fill=(38, 52, 42, 255), outline=(64, 84, 70, 255))
            # Ground line & centerline guides
            draw.line([(x0, y0 + int(GROUND_Y)), (x0 + CANVAS_W, y0 + int(GROUND_Y))], fill=(80, 165, 110, 150))
            draw.line([(x0 + FOOT_CX, y0), (x0 + FOOT_CX, y0 + CANVAS_H)], fill=(80, 155, 165, 90))
            sheet.alpha_composite(fr, (x0, y0))
            draw.text((x0 + 3, y0 + CANVAS_H + 1), f"f{f_idx}", fill=(190, 205, 195, 255))

    sheet.save(qa_dir / f"full_walk_contact_{role}.png")

    # Also save 2x zoomed animated WebP showing all 5 directions marching side by side
    anim_frames: List[Image.Image] = []
    scale = 2
    aw = len(CANONICAL_DIRS) * CANVAS_W * scale + 20
    ah = CANVAS_H * scale + 36
    for f_idx in range(FRAME_COUNT):
        af = Image.new("RGBA", (aw, ah), (68, 98, 52, 255))
        ad = ImageDraw.Draw(af)
        ad.text((10, 6), f"{role} — frame {f_idx:02d}/{FRAME_COUNT}", fill=(255, 255, 240, 255))
        for d_idx, d in enumerate(CANONICAL_DIRS):
            big = by_dir[d][f_idx].resize((CANVAS_W * scale, CANVAS_H * scale), Image.NEAREST)
            ox = 10 + d_idx * CANVAS_W * scale
            af.alpha_composite(big, (ox, 24))
            ad.text((ox + 6, 24), d.upper(), fill=(255, 245, 180, 230))
        anim_frames.append(af)

    anim_frames[0].save(
        qa_dir / f"full_walk_anim_{role}.webp",
        "WEBP",
        save_all=True,
        append_images=anim_frames[1:],
        duration=110,
        loop=0,
        lossless=False,
        quality=88,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Synthesize full-stride 12-frame 3D-IK walking animations.")
    parser.add_argument("--roles", nargs="*", default=list(ALL_ROLES), help="Roles to generate")
    parser.add_argument("--out-dir", type=Path, default=WALK_SYNTH_DIR, help="Output directory for walk frames")
    parser.add_argument("--qa-dir", type=Path, default=None, help="Optional QA contact sheet directory")
    args = parser.parse_args()

    for role in args.roles:
        if role not in ROLE_STYLES:
            raise SystemExit(f"Unknown role: {role}")
        synthesize_role(role, args.out_dir, args.qa_dir)
        print(f"✓ synthesized {role}: {len(CANONICAL_DIRS)} dirs × {FRAME_COUNT} frames -> {args.out_dir / role}")


if __name__ == "__main__":
    main()
