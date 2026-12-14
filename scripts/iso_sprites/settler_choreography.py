#!/usr/bin/env python3
"""
S4WN v3 — Stage 1: Per-Settler-Type Movement & Action Choreography Planner

Every settler and worker archetype has an explicit, inspectable motion plan that
defines:
  1. Calibrated anatomical rig landmarks (head, shoulder, hip, knee, boots, tool hand).
  2. Smooth turn & locomotion dynamics (continuous yaw rate, foreshorten squash, accel/decel).
  3. 8-frame strictly periodic walk gait (contact -> down -> passing -> up, zero wrap pop).
  4. 4-frame crouch / bend-down pickup & put-down sequence (planted boots, knee bend, hip hinge).
  5. 6-frame profession-specific work/combat choreography (anticipation -> coil -> strike -> follow-through -> recover).
  6. 2-frame calm breathing rest pose (ultra-subtle chest swell, zero snapping).
  7. Curated classic Settlers IV idle vignette repertoire per role.

Running this module validates every motion plan for continuity & bounded step deltas
and writes `scripts/iso_sprites/settler_plans.json` for Stage 2 (`animate_settlers.py`).
"""

from __future__ import annotations

import json
import math
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Dict, List, Tuple

PLANS_OUT = Path(__file__).resolve().parent / "settler_plans.json"


@dataclass(frozen=True)
class RigLandmarks:
    head_end_ny: float      # Bottom of head/neck (0..1)
    shoulder_ny: float      # Shoulder pivot Y (0..1)
    hip_ny: float           # Hip/waist pivot Y (0..1)
    knee_ny: float          # Knee flex / crouch compression Y (0..1)
    boot_ny: float          # Top of boot stride zone (0..1)
    tool_side: int          # -1 = tool on sprite-left, +1 = sprite-right, 0 = symmetric
    shoulder_nx: float      # Horizontal pivot for tool arm (-1..1)
    mouth_nx: float         # Normalized mouth X for bubblegum / whistling notes
    mouth_ny: float         # Normalized mouth Y for bubblegum / whistling notes


@dataclass(frozen=True)
class WalkPlan:
    frames: int                 # Always 8 for smooth periodic gait
    stride_px: float            # Max horizontal boot travel per step (atlas px)
    lift_px: float              # Max vertical heel lift (atlas px)
    torso_base_deg: float       # Forward lean (+) or laden back-balance (-)
    torso_sway_deg: float       # Gentle rhythmic torso rock
    bob_px: float               # Subtle single-source vertical stride bounce
    head_stabilize: float       # 0..1 counter-rotation keeping face steady
    arm_counter_deg: float      # Gentle counter-swing of shoulders/tool
    cycles_per_tile: float      # Stride frequency matched to tile speed


@dataclass(frozen=True)
class CrouchKeyframe:
    label: str
    torso_deg: float            # Forward bend angle around hips (+)
    knee_dip_px: float          # Lowering of upper body onto planted boots
    reach_y_px: float           # Extra downward arm/hand reach
    reach_x_px: float           # Subtle forward reach toward ground ware
    squash_x: float             # Gentle posture width factor
    squash_y: float             # Gentle posture height factor
    shadow_rx: float            # Ground contact shadow radius


@dataclass(frozen=True)
class WorkKeyframe:
    label: str
    torso_deg: float            # Hip-pivoted torso angle (negative = coil back, positive = forward)
    upper_dx_px: float          # Forward/back weight transfer
    knee_dip_px: float          # Knee bend / lunge drop
    arm_swing_deg: float        # Extra tool-arm rotation around shoulder pivot
    arm_shift_x_px: float       # Extra tool-arm horizontal follow-through
    arm_shift_y_px: float       # Extra tool-arm vertical lift/drop
    stance_spread_px: float     # Subtle bracing spread of boots
    breath_sx: float            # Subtle volume-preserving squash/stretch
    breath_sy: float
    shadow_rx: float
    strike_apex: bool = False


@dataclass(frozen=True)
class TurnDynamics:
    turn_rate_rad_s: float      # Continuous heading angular speed (rad/s)
    turn_squash_min: float      # Minimum horizontal foreshorten scale during cross-turn
    hysteresis_deg: float       # Quadrant hysteresis preventing diagonal flicker
    start_accel_s: float        # Smooth acceleration ramp into walk
    stop_decel_s: float         # Smooth deceleration into rest


@dataclass(frozen=True)
class SettlerChoreographyPlan:
    role: str
    title: str
    has_work_cycle: bool
    carry_mode: bool
    rig: RigLandmarks
    turn: TurnDynamics
    walk: WalkPlan
    crouch: List[CrouchKeyframe]
    work: List[WorkKeyframe]
    work_rate_hz: float
    idle_pool: List[str]


def _standard_crouch(
    max_lean_deg: float = 14.0,
    max_dip_px: float = 5.6,
    reach_x_sign: float = 1.0,
) -> List[CrouchKeyframe]:
    """4-frame smooth bend-down sequence (0=upright ready -> 3=full ground reach)."""
    lean = min(max_lean_deg, 15.0)
    dip = min(max_dip_px, 6.0)
    return [
        CrouchKeyframe("ready", 0.0, 0.0, 0.0, 0.0, 1.00, 1.00, 13.5),
        CrouchKeyframe("hinge", lean * 0.35, dip * 0.35, 0.9, 0.6 * reach_x_sign, 1.01, 0.99, 14.0),
        CrouchKeyframe("bend", lean * 0.75, dip * 0.75, 2.0, 1.3 * reach_x_sign, 1.02, 0.98, 14.6),
        CrouchKeyframe("reach", lean, dip, 2.8, 1.8 * reach_x_sign, 1.03, 0.97, 15.0),
    ]


def build_settler_plans() -> Dict[str, SettlerChoreographyPlan]:
    """Author detailed movement, turning, pickup/put-down, job, and idle plans for every settler type."""
    plans: List[SettlerChoreographyPlan] = [
        # 1. Free Settler / Village Carrier (unladen)
        SettlerChoreographyPlan(
            role="settler",
            title="Village Settler & Free Carrier",
            has_work_cycle=False,
            carry_mode=False,
            rig=RigLandmarks(
                head_end_ny=0.36,
                shoulder_ny=0.43,
                hip_ny=0.63,
                knee_ny=0.75,
                boot_ny=0.72,
                tool_side=0,
                shoulder_nx=0.25,
                mouth_nx=0.08,
                mouth_ny=0.25,
            ),
            turn=TurnDynamics(9.2, 0.78, 14.0, 0.16, 0.20),
            walk=WalkPlan(
                frames=8,
                stride_px=3.2,
                lift_px=2.3,
                torso_base_deg=1.6,
                torso_sway_deg=2.0,
                bob_px=1.35,
                head_stabilize=0.55,
                arm_counter_deg=2.2,
                cycles_per_tile=1.35,
            ),
            crouch=_standard_crouch(max_lean_deg=20.0, max_dip_px=6.8, reach_x_sign=1.0),
            work=[],
            work_rate_hz=2.2,
            idle_pool=[
                "chewing_gum",
                "reading_book",
                "rope_jumping",
                "whistling",
                "loitering",
                "look_around",
                "stretch",
                "wipe_brow",
            ],
        ),

        # 2. Laden Carrier (hauling wares between buildings & stockpiles)
        SettlerChoreographyPlan(
            role="settler_carry",
            title="Laden Logistics Carrier",
            has_work_cycle=False,
            carry_mode=True,
            rig=RigLandmarks(
                head_end_ny=0.35,
                shoulder_ny=0.43,
                hip_ny=0.63,
                knee_ny=0.75,
                boot_ny=0.72,
                tool_side=1,
                shoulder_nx=0.30,
                mouth_nx=0.06,
                mouth_ny=0.25,
            ),
            turn=TurnDynamics(7.8, 0.82, 16.0, 0.20, 0.24),
            walk=WalkPlan(
                frames=8,
                stride_px=2.7,
                lift_px=1.8,
                torso_base_deg=-2.0,
                torso_sway_deg=1.3,
                bob_px=1.05,
                head_stabilize=0.65,
                arm_counter_deg=1.0,
                cycles_per_tile=1.45,
            ),
            crouch=_standard_crouch(max_lean_deg=22.0, max_dip_px=7.4, reach_x_sign=1.0),
            work=[],
            work_rate_hz=2.0,
            idle_pool=[
                "loitering",
                "wipe_brow",
                "look_around",
                "whistling",
            ],
        ),

        # 3. Woodcutter / Forester / Butcher (axe craftsman)
        SettlerChoreographyPlan(
            role="woodcutter",
            title="Woodcutter, Forester & Butcher",
            has_work_cycle=True,
            carry_mode=False,
            rig=RigLandmarks(
                head_end_ny=0.34,
                shoulder_ny=0.42,
                hip_ny=0.62,
                knee_ny=0.75,
                boot_ny=0.72,
                tool_side=-1,
                shoulder_nx=-0.28,
                mouth_nx=0.04,
                mouth_ny=0.24,
            ),
            turn=TurnDynamics(8.6, 0.80, 14.0, 0.18, 0.22),
            walk=WalkPlan(
                frames=8,
                stride_px=3.1,
                lift_px=2.2,
                torso_base_deg=1.8,
                torso_sway_deg=1.9,
                bob_px=1.25,
                head_stabilize=0.55,
                arm_counter_deg=2.0,
                cycles_per_tile=1.35,
            ),
            crouch=_standard_crouch(max_lean_deg=19.0, max_dip_px=6.4, reach_x_sign=1.0),
            work=[
                WorkKeyframe("sight", -1.5, -0.4, 0.4, -3.0, -0.6, -0.4, 0.6, 1.00, 1.00, 14.0, False),
                WorkKeyframe("coil_back", -7.8, -1.6, 0.0, -14.0, -2.0, -2.6, 1.2, 0.98, 1.03, 14.2, False),
                WorkKeyframe("chop_arc", 4.6, 1.2, 1.4, 11.0, 2.2, 0.4, 1.8, 1.01, 0.99, 15.0, True),
                WorkKeyframe("bite_impact", 8.8, 2.0, 2.6, 15.5, 3.0, 2.2, 2.2, 1.03, 0.96, 15.6, True),
                WorkKeyframe("tug_free", 3.6, 0.8, 1.4, 5.5, 1.0, 0.8, 1.4, 1.01, 0.99, 14.6, False),
                WorkKeyframe("recover", -0.6, -0.2, 0.4, -1.5, -0.3, -0.2, 0.8, 1.00, 1.00, 14.0, False),
            ],
            work_rate_hz=2.5,
            idle_pool=[
                "whistling",
                "loitering",
                "wipe_brow",
                "inspect_gear",
                "stretch",
                "chewing_gum",
                "look_around",
            ],
        ),

        # 4. Miner / Stonecutter (heavy pickaxe striker)
        SettlerChoreographyPlan(
            role="miner",
            title="Miner & Stonecutter",
            has_work_cycle=True,
            carry_mode=False,
            rig=RigLandmarks(
                head_end_ny=0.35,
                shoulder_ny=0.43,
                hip_ny=0.63,
                knee_ny=0.75,
                boot_ny=0.72,
                tool_side=-1,
                shoulder_nx=-0.30,
                mouth_nx=0.05,
                mouth_ny=0.25,
            ),
            turn=TurnDynamics(8.2, 0.80, 15.0, 0.19, 0.22),
            walk=WalkPlan(
                frames=8,
                stride_px=2.9,
                lift_px=2.0,
                torso_base_deg=1.5,
                torso_sway_deg=1.7,
                bob_px=1.15,
                head_stabilize=0.60,
                arm_counter_deg=1.8,
                cycles_per_tile=1.38,
            ),
            crouch=_standard_crouch(max_lean_deg=20.0, max_dip_px=6.8, reach_x_sign=1.0),
            work=[
                WorkKeyframe("brace", -1.8, -0.4, 0.6, -4.0, -0.5, -0.8, 1.0, 1.00, 1.00, 14.2, False),
                WorkKeyframe("lift_high", -9.2, -1.8, -0.4, -17.0, -1.6, -3.4, 1.4, 0.97, 1.04, 14.0, False),
                WorkKeyframe("downswing", 3.8, 1.0, 1.5, 9.5, 1.8, 0.2, 2.0, 1.01, 0.99, 15.0, True),
                WorkKeyframe("crack_stone", 9.6, 2.2, 3.2, 16.5, 2.8, 2.8, 2.4, 1.04, 0.95, 15.8, True),
                WorkKeyframe("pry_loose", 5.2, 1.2, 2.0, 8.0, 1.4, 1.4, 1.8, 1.02, 0.98, 15.0, False),
                WorkKeyframe("reset", 0.2, 0.0, 0.8, -0.8, 0.0, -0.2, 1.0, 1.00, 1.00, 14.2, False),
            ],
            work_rate_hz=2.3,
            idle_pool=[
                "wipe_brow",
                "inspect_gear",
                "loitering",
                "stretch",
                "whistling",
                "chewing_gum",
                "look_around",
            ],
        ),

        # 5. Builder / Workshop Craftsman (Mallet, Sawmill Saw, Blacksmith, Smelter, Baker)
        SettlerChoreographyPlan(
            role="builder",
            title="Builder & Workshop Craftsman",
            has_work_cycle=True,
            carry_mode=False,
            rig=RigLandmarks(
                head_end_ny=0.35,
                shoulder_ny=0.43,
                hip_ny=0.63,
                knee_ny=0.76,
                boot_ny=0.73,
                tool_side=1,
                shoulder_nx=0.32,
                mouth_nx=0.05,
                mouth_ny=0.25,
            ),
            turn=TurnDynamics(9.0, 0.79, 14.0, 0.16, 0.20),
            walk=WalkPlan(
                frames=8,
                stride_px=3.1,
                lift_px=2.2,
                torso_base_deg=1.6,
                torso_sway_deg=1.8,
                bob_px=1.20,
                head_stabilize=0.58,
                arm_counter_deg=2.0,
                cycles_per_tile=1.40,
            ),
            crouch=_standard_crouch(max_lean_deg=20.0, max_dip_px=6.8, reach_x_sign=1.0),
            work=[
                WorkKeyframe("align", 1.2, 0.3, 0.5, -2.0, 0.0, -0.5, 0.8, 1.00, 1.00, 14.0, False),
                WorkKeyframe("lift_mallet", -5.8, -1.0, 0.0, -13.5, -1.0, -2.4, 1.0, 0.99, 1.02, 14.0, False),
                WorkKeyframe("tap_one", 6.2, 1.4, 1.8, 12.0, 2.0, 1.6, 1.4, 1.02, 0.97, 14.8, True),
                WorkKeyframe("recoil", -2.2, -0.4, 0.6, -7.0, -0.5, -1.2, 1.1, 0.99, 1.01, 14.2, False),
                WorkKeyframe("firm_strike", 7.4, 1.7, 2.2, 14.0, 2.4, 2.0, 1.6, 1.03, 0.96, 15.2, True),
                WorkKeyframe("inspect", 2.0, 0.5, 0.8, 2.5, 0.4, 0.3, 1.0, 1.00, 1.00, 14.2, False),
            ],
            work_rate_hz=2.8,
            idle_pool=[
                "reading_book",
                "inspect_gear",
                "whistling",
                "wipe_brow",
                "loitering",
                "stretch",
                "chewing_gum",
                "look_around",
            ],
        ),

        # 6. Farmer / Fisherman / Waterworks (wide scythe sweep & calm fishing rhythm)
        SettlerChoreographyPlan(
            role="farmer",
            title="Farmer, Fisherman & Water Carrier",
            has_work_cycle=True,
            carry_mode=False,
            rig=RigLandmarks(
                head_end_ny=0.35,
                shoulder_ny=0.43,
                hip_ny=0.62,
                knee_ny=0.75,
                boot_ny=0.72,
                tool_side=1,
                shoulder_nx=0.30,
                mouth_nx=0.05,
                mouth_ny=0.25,
            ),
            turn=TurnDynamics(8.8, 0.79, 14.0, 0.17, 0.21),
            walk=WalkPlan(
                frames=8,
                stride_px=3.0,
                lift_px=2.1,
                torso_base_deg=1.4,
                torso_sway_deg=2.0,
                bob_px=1.25,
                head_stabilize=0.55,
                arm_counter_deg=2.1,
                cycles_per_tile=1.32,
            ),
            crouch=_standard_crouch(max_lean_deg=21.0, max_dip_px=7.0, reach_x_sign=1.0),
            work=[
                WorkKeyframe("stance", -2.0, -0.6, 0.8, -5.0, -0.8, -0.4, 1.2, 1.00, 1.00, 14.2, False),
                WorkKeyframe("wind_right", -7.2, -1.8, 1.2, -13.0, -2.4, -1.0, 1.6, 0.99, 1.01, 14.6, False),
                WorkKeyframe("sweep_cut", 3.4, 0.8, 2.4, 6.0, 1.4, 1.2, 2.0, 1.02, 0.97, 15.2, True),
                WorkKeyframe("follow_left", 8.2, 2.2, 2.0, 14.5, 3.0, 0.8, 2.0, 1.02, 0.98, 15.2, True),
                WorkKeyframe("lift_blade", 2.8, 0.7, 1.0, 4.5, 0.8, -0.6, 1.4, 1.00, 1.00, 14.5, False),
                WorkKeyframe("step_reset", -1.2, -0.3, 0.6, -2.2, -0.4, -0.4, 1.0, 1.00, 1.00, 14.2, False),
            ],
            work_rate_hz=2.2,
            idle_pool=[
                "chewing_gum",
                "whistling",
                "loitering",
                "wipe_brow",
                "stretch",
                "reading_book",
                "look_around",
            ],
        ),

        # 7. Geologist (mountain climber & kneeling mineral tapper)
        SettlerChoreographyPlan(
            role="geologist",
            title="Mountain Geologist",
            has_work_cycle=True,
            carry_mode=False,
            rig=RigLandmarks(
                head_end_ny=0.35,
                shoulder_ny=0.43,
                hip_ny=0.63,
                knee_ny=0.76,
                boot_ny=0.73,
                tool_side=1,
                shoulder_nx=0.28,
                mouth_nx=0.05,
                mouth_ny=0.24,
            ),
            turn=TurnDynamics(9.0, 0.80, 14.0, 0.16, 0.20),
            walk=WalkPlan(
                frames=8,
                stride_px=3.0,
                lift_px=2.4,
                torso_base_deg=2.2,
                torso_sway_deg=1.6,
                bob_px=1.20,
                head_stabilize=0.62,
                arm_counter_deg=1.8,
                cycles_per_tile=1.40,
            ),
            crouch=_standard_crouch(max_lean_deg=22.0, max_dip_px=7.5, reach_x_sign=1.0),
            work=[
                WorkKeyframe("kneel_inspect", 7.0, 1.0, 4.4, -2.0, 0.4, 1.4, 1.4, 1.02, 0.97, 14.8, False),
                WorkKeyframe("raise_tap", 4.2, 0.4, 3.8, -11.5, -0.8, -1.4, 1.4, 1.01, 0.99, 14.6, False),
                WorkKeyframe("acoustic_tap", 11.2, 1.8, 5.2, 12.5, 2.2, 2.4, 1.6, 1.03, 0.95, 15.2, True),
                WorkKeyframe("listen", 7.6, 1.0, 4.6, 1.5, 0.4, 1.2, 1.4, 1.02, 0.97, 14.8, False),
                WorkKeyframe("verify_tap", 10.6, 1.6, 5.0, 11.0, 2.0, 2.2, 1.6, 1.03, 0.95, 15.2, True),
                WorkKeyframe("note_strata", 5.8, 0.6, 4.0, -1.0, 0.2, 1.0, 1.4, 1.01, 0.98, 14.6, False),
            ],
            work_rate_hz=2.4,
            idle_pool=[
                "reading_book",
                "inspect_gear",
                "look_around",
                "whistling",
                "loitering",
                "stretch",
            ],
        ),

        # 8. Swordsman / Squad Leader (disciplined armored soldier)
        SettlerChoreographyPlan(
            role="swordsman",
            title="Swordsman & Squad Leader",
            has_work_cycle=True,
            carry_mode=False,
            rig=RigLandmarks(
                head_end_ny=0.35,
                shoulder_ny=0.43,
                hip_ny=0.64,
                knee_ny=0.76,
                boot_ny=0.73,
                tool_side=-1,
                shoulder_nx=-0.32,
                mouth_nx=0.06,
                mouth_ny=0.25,
            ),
            turn=TurnDynamics(10.2, 0.80, 13.0, 0.14, 0.17),
            walk=WalkPlan(
                frames=8,
                stride_px=3.0,
                lift_px=2.1,
                torso_base_deg=1.4,
                torso_sway_deg=1.4,
                bob_px=1.05,
                head_stabilize=0.70,
                arm_counter_deg=1.5,
                cycles_per_tile=1.42,
            ),
            crouch=_standard_crouch(max_lean_deg=15.0, max_dip_px=5.0, reach_x_sign=1.0),
            work=[
                WorkKeyframe("shield_guard", -1.2, -0.4, 1.0, -3.0, -0.4, -0.4, 1.6, 1.01, 0.99, 15.0, False),
                WorkKeyframe("draw_blade", -7.6, -1.6, 0.6, -15.0, -2.0, -2.0, 1.8, 0.99, 1.02, 15.0, False),
                WorkKeyframe("cleave", 6.8, 1.8, 2.0, 14.5, 2.8, 0.8, 2.4, 1.03, 0.97, 15.8, True),
                WorkKeyframe("follow_brace", 8.0, 2.0, 2.4, 12.0, 2.2, 1.4, 2.4, 1.03, 0.96, 15.8, True),
                WorkKeyframe("parry_check", 1.0, 0.2, 1.4, -2.0, -0.4, -0.4, 1.8, 1.01, 0.99, 15.2, False),
                WorkKeyframe("ready_guard", -0.8, -0.2, 1.0, -2.2, -0.2, -0.2, 1.6, 1.00, 1.00, 15.0, False),
            ],
            work_rate_hz=3.6,
            idle_pool=[
                "inspect_gear",
                "look_around",
                "loitering",
                "stretch",
                "whistling",
            ],
        ),

        # 9. Archer / Bowman (agile scout: nock -> draw -> hold aim -> loose -> recover)
        SettlerChoreographyPlan(
            role="archer",
            title="Bowman & Ranger",
            has_work_cycle=True,
            carry_mode=False,
            rig=RigLandmarks(
                head_end_ny=0.35,
                shoulder_ny=0.43,
                hip_ny=0.63,
                knee_ny=0.76,
                boot_ny=0.73,
                tool_side=1,
                shoulder_nx=0.28,
                mouth_nx=0.06,
                mouth_ny=0.24,
            ),
            turn=TurnDynamics(10.5, 0.79, 13.0, 0.14, 0.17),
            walk=WalkPlan(
                frames=8,
                stride_px=3.2,
                lift_px=2.2,
                torso_base_deg=2.0,
                torso_sway_deg=1.5,
                bob_px=1.00,
                head_stabilize=0.70,
                arm_counter_deg=1.4,
                cycles_per_tile=1.40,
            ),
            crouch=_standard_crouch(max_lean_deg=16.0, max_dip_px=5.5, reach_x_sign=1.0),
            work=[
                WorkKeyframe("nock", -1.4, -0.3, 0.8, -2.5, -0.4, -0.2, 1.2, 1.00, 1.00, 14.4, False),
                WorkKeyframe("draw_back", -6.4, -1.4, 1.0, -10.5, -1.4, -0.8, 1.6, 0.99, 1.02, 14.6, False),
                WorkKeyframe("hold_aim", -7.8, -1.7, 1.2, -12.0, -1.8, -1.0, 1.8, 0.98, 1.02, 14.8, False),
                WorkKeyframe("loose_arrow", 3.6, 0.9, 1.6, 8.5, 1.8, 0.2, 1.8, 1.02, 0.98, 15.0, True),
                WorkKeyframe("follow", 1.8, 0.4, 1.2, 3.8, 0.8, 0.2, 1.4, 1.01, 0.99, 14.6, False),
                WorkKeyframe("quiver_reach", -0.6, -0.1, 0.8, -1.2, -0.2, -0.2, 1.2, 1.00, 1.00, 14.4, False),
            ],
            work_rate_hz=3.2,
            idle_pool=[
                "inspect_gear",
                "look_around",
                "whistling",
                "loitering",
                "chewing_gum",
                "stretch",
            ],
        ),
    ]

    return {p.role: p for p in plans}


def validate_plans(plans: Dict[str, SettlerChoreographyPlan]) -> None:
    """Assert smooth continuity & bounded step deltas across every settler plan."""
    for role, p in plans.items():
        if p.walk.frames != 8:
            raise ValueError(f"{role}: walk.frames must be 8, got {p.walk.frames}")
        if len(p.crouch) != 4:
            raise ValueError(f"{role}: crouch must have 4 keyframes, got {len(p.crouch)}")
        if p.has_work_cycle:
            if len(p.work) != 6:
                raise ValueError(f"{role}: work must have 6 keyframes, got {len(p.work)}")
            if not any(k.strike_apex for k in p.work):
                raise ValueError(f"{role}: work cycle must mark at least one strike_apex")
            # Ensure wrap from frame 5 -> frame 0 has no violent torso pop
            wrap_delta = abs(p.work[-1].torso_deg - p.work[0].torso_deg)
            if wrap_delta > 6.5:
                raise ValueError(
                    f"{role}: work wrap delta {wrap_delta:.1f} deg exceeds smooth threshold (6.5)"
                )
        if not p.idle_pool:
            raise ValueError(f"{role}: idle_pool cannot be empty")
        if p.turn.turn_rate_rad_s <= 0 or not (0.65 <= p.turn.turn_squash_min <= 0.95):
            raise ValueError(f"{role}: invalid turn dynamics {p.turn}")


def export_plans_json(plans: Dict[str, SettlerChoreographyPlan], out_path: Path = PLANS_OUT) -> Path:
    validate_plans(plans)
    payload = {
        "version": 1,
        "frame_counts": {"walk": 8, "idle": 2, "crouch": 4, "work": 6},
        "roles": {role: asdict(plan) for role, plan in plans.items()},
    }
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return out_path


def main() -> None:
    plans = build_settler_plans()
    out = export_plans_json(plans)
    print(f"✅ Validated & exported {len(plans)} settler choreography plans -> {out}")
    for role, p in plans.items():
        work_desc = f"{len(p.work)}f @ {p.work_rate_hz:.1f}Hz" if p.has_work_cycle else "n/a"
        print(
            f"   • {role:14s} walk={p.walk.frames}f  crouch={len(p.crouch)}f  "
            f"work={work_desc:13s}  idles={len(p.idle_pool)} ({', '.join(p.idle_pool[:4])}...)"
        )


if __name__ == "__main__":
    main()
