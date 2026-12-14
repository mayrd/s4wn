#!/usr/bin/env python3
"""
S4WN v3 — Stage 0: Detailed 8-Direction Walking Animation Pipeline Specification

Defines the canonical 8-phase Richard Williams gait cycle, 5 canonical camera angles
(mirrored horizontally to cover all 8 isometric compass directions), registered @2x frame
dimensions, biomechanical QA tolerances, zero-skate runtime cadence parameters, and
reference-conditioned prompt blueprints for all 9 settler roles (7 workers + 2 soldiers).

Running this script validates all specs and writes `scripts/iso_sprites/walk_specs.json`.
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Dict, List, Tuple

ROOT = Path(__file__).resolve().parents[2]
SPECS_OUT = Path(__file__).resolve().parent / "walk_specs.json"

WALK_FRAME_W = 84
WALK_FRAME_H = 96
WALK_FOOT_CX = 42
WALK_FOOT_CY = 84  # matches Pixi anchor (0.5, 0.88) -> 96 * 0.88 = 84.48
TARGET_BODY_H = 68  # matches existing Idle/Crouch/Work cutouts -> zero height pop

CANONICAL_DIRS: Tuple[str, ...] = ("s", "se", "e", "ne", "n")

# Logical carry hand anchors matched cleanly in src/iso/SettlerAnimationSpecs.ts
CARRY_HAND_OFFSETS: Dict[str, Dict[str, object]] = {
    "s": {"x": 0.0, "y": -9.8, "inFront": True},
    "se": {"x": 5.2, "y": -10.2, "inFront": True},
    "e": {"x": 6.4, "y": -10.2, "inFront": True},
    "ne": {"x": 4.2, "y": -10.8, "inFront": False},
    "n": {"x": 0.0, "y": -11.0, "inFront": False},
}


@dataclass(frozen=True)
class WalkPhaseSpec:
    index: int
    row: int
    col: int
    label: str
    bob_px: float
    shadow_rx: float
    pose_desc: str


WALK_PHASES: List[WalkPhaseSpec] = [
    WalkPhaseSpec(
        0,
        0,
        0,
        "contact_l",
        0.0,
        15.0,
        "LEFT heel strikes forward firmly on ground, right toe pushes off behind, arms swung apart opposite to legs",
    ),
    WalkPhaseSpec(
        1,
        0,
        1,
        "down_l",
        0.8,
        14.2,
        "Weight absorbs onto flat left foot, left knee flexes slightly lower, trailing right foot lifts clear behind",
    ),
    WalkPhaseSpec(
        2,
        0,
        2,
        "passing_l",
        -0.6,
        12.6,
        "Left leg straightens vertically under hips, right knee bends swinging forward past left ankle, arms pass sides",
    ),
    WalkPhaseSpec(
        3,
        0,
        3,
        "up_l",
        -1.5,
        13.4,
        "Highest stride apex pushing off ball of left foot as right leg reaches forward for next heel strike",
    ),
    WalkPhaseSpec(
        4,
        1,
        0,
        "contact_r",
        0.0,
        15.0,
        "RIGHT heel strikes forward firmly on ground, left toe pushes off behind, opposite arms extended cleanly",
    ),
    WalkPhaseSpec(
        5,
        1,
        1,
        "down_r",
        0.8,
        14.2,
        "Weight absorbs onto flat right foot, right knee flexes slightly lower, trailing left foot lifts off ground",
    ),
    WalkPhaseSpec(
        6,
        1,
        2,
        "passing_r",
        -0.6,
        12.6,
        "Right leg straightens vertically under hips, left knee bends swinging forward past right ankle, arms pass sides",
    ),
    WalkPhaseSpec(
        7,
        1,
        3,
        "up_r",
        -1.5,
        13.4,
        "Highest stride apex pushing off ball of right foot as left leg extends forward cleanly",
    ),
]


DIR_CAMERA_SPEC: Dict[str, Dict[str, str]] = {
    "s": {
        "label": "Front / South-Facing",
        "camera_desc": (
            "STRICT FRONT-ON 0-DEGREE SOUTH VIEW: character walks DIRECTLY TOWARD THE VIEWER face-first; "
            "BOTH eyes visible, nose, chest, and belt centered STRAIGHT TOWARD THE CAMERA (DO NOT turn 3/4 sideways!), "
            "with left and right knees/boots stepping straight toward the viewer."
        ),
        "ref_mode": "front",
    },
    "se": {
        "label": "Front-Right 3/4 Isometric",
        "camera_desc": (
            "Isometric 3/4 FRONT-RIGHT view: character clearly faces and walks toward the BOTTOM-RIGHT / RIGHT of every cell, "
            "showing three-quarter chest, face, full scissor stride length, and swinging arms."
        ),
        "ref_mode": "front",
    },
    "e": {
        "label": "Right Side Profile",
        "camera_desc": (
            "STRICT TRUE 90-DEGREE SIDE PROFILE FACING RIGHT: pure lateral view facing straight RIGHT — "
            "ONLY one eye / the right side of the face is visible, nose, chest, toes, and gaze all pointing straight RIGHT, "
            "walking horizontally left-to-right with maximum lateral scissor leg and arm swing silhouette."
        ),
        "ref_mode": "front",
    },
    "ne": {
        "label": "Back-Right 3/4 Isometric",
        "camera_desc": (
            "Isometric 3/4 REAR-RIGHT view: character faces and walks AWAY toward the TOP-RIGHT of each cell, "
            "showing back/side of shoulders, rear gear/pack/cape if worn, three-quarter cheek/hat rim, and trailing/advancing boots."
        ),
        "ref_mode": "back_and_front",
    },
    "n": {
        "label": "Rear / North-Facing",
        "camera_desc": (
            "Pure REAR AWAY view (180 degrees): character walks straight AWAY from the viewer, showing full back of head/helmet/hood, "
            "rear gear/shoulders/tunic back, and alternating heel lifts/boot soles as they step away."
        ),
        "ref_mode": "back",
    },
}


@dataclass(frozen=True)
class RoleWalkSpec:
    role: str
    category: str
    title: str
    cycles_per_tile: float
    appearance: str
    walk_posture: str


ROLE_WALK_SPECS: List[RoleWalkSpec] = [
    RoleWalkSpec(
        role="settler",
        category="worker",
        title="Village Settler & Free Carrier",
        cycles_per_tile=1.85,
        appearance=(
            "Stout cheerful medieval villager wearing tan cloth flat cap, cream linen shirt, brown leather vest, "
            "belt, dark brown trousers, cuffed brown leather boots, and sturdy brown leather backpack with rolled bedroll underneath."
        ),
        walk_posture=(
            "Jaunty lively empty-handed village walk: both arms swing freely in brisk opposite pendulum motion to the legs, "
            "with slight elastic shoulder twist and subtle bounce of the leather backpack."
        ),
    ),
    RoleWalkSpec(
        role="settler_carry",
        category="worker",
        title="Laden Logistics Carrier",
        cycles_per_tile=2.00,
        appearance=(
            "Stocky mustached medieval carrier wearing soft tan cloth cap, cream shirt, brown leather vest, "
            "hip pouch, trousers, and cuffed leather boots (NO backpack) — EMPTY-HANDED (no box/crate drawn in hands, runtime draws cargo)."
        ),
        walk_posture=(
            "Balanced cargo-carrying stride: forearms angled slightly forward at chest/waist level with open hands ready to hold cargo, "
            "torso steady while cuffed boots take brisk sturdy shorter steps."
        ),
    ),
    RoleWalkSpec(
        role="woodcutter",
        category="worker",
        title="Woodcutter, Forester & Butcher",
        cycles_per_tile=1.85,
        appearance=(
            "Stocky bearded lumberjack wearing knit cap, olive-green tunic, brown leather vest, "
            "wide belt with pouches, dark trousers, sturdy cuffed boots, holding compact iron wood-axe."
        ),
        walk_posture=(
            "Confident lumberjack stride (NOT chopping): iron wood-axe rests steadily tucked close over shoulder held by one hand, "
            "while his free opposite arm swings briskly against heavy grounded leather boots."
        ),
    ),
    RoleWalkSpec(
        role="miner",
        category="worker",
        title="Miner & Stonecutter",
        cycles_per_tile=1.90,
        appearance=(
            "Sturdy broad-shouldered quarry miner wearing brown leather miner helmet WITH A GLOWING LIT BRASS OIL LAMP ON FRONT, "
            "cream shirt under brown leather vest, heavy brown leather work gloves, utility belt with pouch, "
            "cuffed brown boots, carrying compact iron pickaxe."
        ),
        walk_posture=(
            "Heavy-booted grounded miner walk (NOT swinging pickaxe): compact iron pickaxe rests balanced over shoulder held in gloved hand, "
            "free gloved arm swings in counterweight while heavy boots stomp cleanly in steady cadence."
        ),
    ),
    RoleWalkSpec(
        role="builder",
        category="worker",
        title="Builder & Workshop Craftsman",
        cycles_per_tile=1.90,
        appearance=(
            "Cheerful medieval artisan builder wearing soft tan cloth beret cap, rolled-sleeve MUSTARD-YELLOW shirt, "
            "brown leather carpenter apron in front with belt tool pouches (chisels and small belt hammer at waist), "
            "dark trousers, cuffed leather boots, holding compact wooden carpenter mallet in hand."
        ),
        walk_posture=(
            "Brisk purposeful craftsman walk (NOT hammering overhead): wooden mallet carried lowered & relaxed in hand near hip, "
            "free arm swinging cleanly in opposite stride cadence while knees bend athletically."
        ),
    ),
    RoleWalkSpec(
        role="farmer",
        category="worker",
        title="Farmer, Fisherman & Waterworks Worker",
        cycles_per_tile=1.80,
        appearance=(
            "Warm rustic medieval farmer wearing BROAD WOVEN STRAW HAT with frayed rim, loose cream linen shirt tied at waist "
            "with a knotted hemp rope belt, patched brown trousers, cuffed brown leather boots, holding tall wooden scythe."
        ),
        walk_posture=(
            "Easy rhythmic rural stride (NOT reaping): wooden scythe held nearly upright/steeply angled resting neatly against shoulder "
            "so blade stays safely inside the frame near head height, free arm swinging loosely."
        ),
    ),
    RoleWalkSpec(
        role="geologist",
        category="worker",
        title="Mountain Geologist & Prospector",
        cycles_per_tile=1.92,
        appearance=(
            "Curious medieval prospector wearing wide-brimmed tan explorer hat with brass badge, BLUE-GREY SHOULDER CAPE/CLOAK "
            "over brown leather field jacket, big leather specimen satchel with rolled map scroll at hip, "
            "sturdy hiking boots, holding small golden-brass prospector rock hammer."
        ),
        walk_posture=(
            "Attentive mountain-trail hiking walk (NOT kneeling): slight alert forward posture as if scanning rock strata, "
            "small rock hammer carried relaxed at waist/hip in one hand while free arm counter-swings and blue-grey cape & satchel bob softly."
        ),
    ),
    RoleWalkSpec(
        role="swordsman",
        category="soldier",
        title="Swordsman & Squad Leader",
        cycles_per_tile=1.95,
        appearance=(
            "Armored compact medieval foot soldier wearing steel nasal helmet, riveted steel breastplate over crimson-red tunic, "
            "steel knee cops & greaves, brown leather boots, round wood-and-iron bossed shield on left arm, steel broadsword in right hand."
        ),
        walk_posture=(
            "DISCIPLINED ARMORED MARCHING STRIDE — REPLACE overhead battle lunge completely: torso upright and disciplined, "
            "right hand carries broadsword LOWERED AND ANGLED FORWARD BELOW SHOULDER LEVEL (tip pointing gently upward/forward at ready, never overhead), "
            "left forearm holds round shield tightly tucked alongside chest/ribs, armored greaves & leather boots striding in crisp military cadence."
        ),
    ),
    RoleWalkSpec(
        role="archer",
        category="soldier",
        title="Bowman & Ranger",
        cycles_per_tile=1.88,
        appearance=(
            "Agile medieval ranger archer wearing hooded forest-green cloak, brown studded leather jerkin with brass buckles, "
            "leather bracers, trousers, field boots, brown leather arrow quiver strapped diagonally across back, curved wooden longbow in left hand."
        ),
        walk_posture=(
            "ALERT RANGER MARCHING WALK — REPLACE wide drawn-bow combat crouch completely: relaxed upright/athletic walk stance, "
            "left arm lowered naturally carrying unstrung/resting vertical wooden bow at side (NO drawn arrow on string), "
            "right arm swinging freely in opposition to stride, hooded forest cloak flowing and billowing cleanly behind step."
        ),
    ),
]


def get_reference_paths(role: str, dir_key: str) -> List[str]:
    units_dir = ROOT / "art_src" / "painted" / "units"
    front = units_dir / f"{role}_front.webp"
    back = units_dir / f"{role}_back.webp"
    mode = DIR_CAMERA_SPEC[dir_key]["ref_mode"]
    if mode == "back":
        return [str(back)]
    if mode == "back_and_front":
        return [str(back), str(front)]
    return [str(front)]


def build_generation_prompt(role: str, dir_key: str) -> str:
    spec = next(s for s in ROLE_WALK_SPECS if s.role == role)
    cam = DIR_CAMERA_SPEC[dir_key]
    p0, p1, p2, p3, p4, p5, p6, p7 = WALK_PHASES

    return (
        f"Hand-painted 2D isometric game sprite sheet for a Settlers IV inspired medieval strategy game, "
        f"arranged in an EXACT 4 columns by 2 rows grid (8 distinct full-body animation poses total) on a PURE FLAT SOLID #FF00FF MAGENTA background.\n"
        f"STYLE & IDENTITY LOCK: Match the attached reference character(s) IDENTICALLY — exact same warm storybook hand-painted fantasy illustration style, "
        f"soft brushwork, clean dark brown ink outlines, compact chunky chibi hero proportions (~2.2-head-tall ratio), face, clothing, and gear colors.\n"
        f"SUBJECT ({spec.title} — {cam['label']}): {spec.appearance}\n"
        f"MOVEMENT POSTURE: {spec.walk_posture}\n"
        f"CAMERA & FACING DIRECTION: {cam['camera_desc']}\n"
        f"ANIMATION FRAMES (STRICTLY LEFT-TO-RIGHT PER ROW):\n"
        f"- TOP ROW (left to right, 4 poses = Left Step): "
        f"(1) {p0.pose_desc}; (2) {p1.pose_desc}; (3) {p2.pose_desc}; (4) {p3.pose_desc}.\n"
        f"- BOTTOM ROW (left to right, 4 poses = Right Step): "
        f"(5) {p4.pose_desc}; (6) {p5.pose_desc}; (7) {p6.pose_desc}; (8) {p7.pose_desc}.\n"
        f"STRICT SHEET RULES:\n"
        f"- EVERY ONE of the 8 figures must be completely FULL-BODY from top of hat/helmet down to boot soles, identical character scale across all 8 poses, "
        f"separated by wide empty #FF00FF magenta gaps so NO cape, sword, axe, or boot touches another character or crops at any edge.\n"
        f"- PURE FLAT #FF00FF MAGENTA BACKGROUND ONLY: NO painted ground shadows, NO cast drop shadows beneath boots, NO tile diamonds, NO grid lines, NO borders, NO text, NO frame numbers."
    )


def build_specs_payload() -> dict:
    return {
        "version": 1,
        "canvas": {
            "w": WALK_FRAME_W,
            "h": WALK_FRAME_H,
            "foot_cx": WALK_FOOT_CX,
            "foot_cy": WALK_FOOT_CY,
            "target_body_h": TARGET_BODY_H,
        },
        "canonical_dirs": list(CANONICAL_DIRS),
        "phases": [asdict(p) for p in WALK_PHASES],
        "carry_hand_offsets": CARRY_HAND_OFFSETS,
        "roles": {
            spec.role: {
                "category": spec.category,
                "title": spec.title,
                "cycles_per_tile": spec.cycles_per_tile,
                "appearance": spec.appearance,
                "walk_posture": spec.walk_posture,
                "refs": {d: get_reference_paths(spec.role, d) for d in CANONICAL_DIRS},
            }
            for spec in ROLE_WALK_SPECS
        },
    }


def export_walk_specs(out_path: Path = SPECS_OUT) -> Path:
    payload = build_specs_payload()
    if len(payload["phases"]) != 8:
        raise ValueError("Walk spec must define exactly 8 biomechanical phases")
    if len(payload["canonical_dirs"]) != 5:
        raise ValueError("Walk spec must define 5 canonical directions")
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return out_path


def main() -> None:
    out = export_walk_specs()
    roles = ROLE_WALK_SPECS
    total_sheets = len(roles) * len(CANONICAL_DIRS)
    total_frames = total_sheets * len(WALK_PHASES)
    print(f"✅ Validated & exported walk specs -> {out}")
    print(f"   • {len(roles)} roles × {len(CANONICAL_DIRS)} canonical dirs = {total_sheets} sheets ({total_frames} @2x frames)")
    for s in roles:
        print(f"   • {s.role:14s} [{s.category:6s}] cycles/tile={s.cycles_per_tile:.2f}")


if __name__ == "__main__":
    main()
