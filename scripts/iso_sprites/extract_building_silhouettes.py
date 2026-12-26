#!/usr/bin/env python3
"""
S4WN v3 — Building Silhouette Profile Extractor

Reads `assets/sprites/buildings_atlas.json` and `assets/sprites/buildings_atlas.webp`
and measures exact logical (@2x -> /2) content bounds + 8 horizontal width bands
from bottom (`i=0`) to top (`i=7`) for every faction building key (`3 factions × 23 keys = 69`).

Writes pure, PixiJS/DOM-free TypeScript to `src/iso/BuildingSilhouettes.ts` so runtime
construction rendering matches every building's exact architectural silhouette without
allocating extra atlas sheets or increasing asset weight.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ATLAS_JSON = ROOT / "assets" / "sprites" / "buildings_atlas.json"
ATLAS_WEBP = ROOT / "assets" / "sprites" / "buildings_atlas.webp"
OUT_TS = ROOT / "src" / "iso" / "BuildingSilhouettes.ts"

FACTIONS = ("romans", "vikings", "mayans")
BUILDING_KEYS = (
    "castle",
    "woodcutter",
    "forester",
    "sawmill",
    "stonecutter",
    "mine",
    "fisherman",
    "waterworks",
    "farm",
    "mill",
    "bakery",
    "butcher",
    "ranch",
    "brewery",
    "smelter",
    "toolsmith",
    "weaponsmith",
    "residence_s",
    "residence_m",
    "storage",
    "tower",
    "fortress",
    "barracks",
    "healer",
)
EXTRA_BUILDING_KEYS = ("romans_vineyard", "vikings_apiary", "mayans_agave")
NUM_BANDS = 8


def _round_half(v: float) -> float:
    return round(v * 2.0) / 2.0


def measure_silhouette(crop_rgba: np.ndarray, scale: float) -> Dict[str, object]:
    """Measure logical dimensions, contentTop/Bottom, and 8 bottom-to-top horizontal spans."""
    fh, fw = crop_rgba.shape[:2]
    frame_w = _round_half(fw / scale)
    frame_h = _round_half(fh / scale)
    cx = frame_w * 0.5

    alpha = crop_rgba[:, :, 3]
    ys, xs = np.where(alpha > 24)
    if len(ys) == 0:
        return {
            "frameW": frame_w,
            "frameH": frame_h,
            "contentTop": _round_half(frame_h * 0.2),
            "contentBottom": _round_half(frame_h * 0.9),
            "bands": [(-30.0, 30.0)] * NUM_BANDS,
        }

    # Vertical bounds in logical pixels (use full opaque span so roof tips aren't clipped)
    content_top = _round_half(float(ys.min()) / scale)
    content_bottom = _round_half(float(ys.max() + 1) / scale)
    raw_top = float(ys.min())
    raw_bot = float(ys.max() + 1)
    span_px = max(8.0, raw_bot - raw_top)

    raw_bands: List[Tuple[float, float] | None] = []
    for i in range(NUM_BANDS):
        # Bottom (i=0) to top (i=NUM_BANDS-1)
        band_y1 = raw_bot - (i / NUM_BANDS) * span_px
        band_y0 = raw_bot - ((i + 1) / NUM_BANDS) * span_px
        mask = (ys >= band_y0) & (ys <= band_y1)
        b_xs = xs[mask]
        if len(b_xs) < 6:
            # Widen search slightly near peaks/bases before falling back
            mask = (ys >= band_y0 - 2.0) & (ys <= band_y1 + 2.0)
            b_xs = xs[mask]
        if len(b_xs) >= 4:
            lx = float(np.percentile(b_xs, 2)) / scale - cx
            rx = float(np.percentile(b_xs, 98)) / scale - cx
            if rx - lx < 6.0:
                mid = (lx + rx) * 0.5
                lx, rx = mid - 3.0, mid + 3.0
            raw_bands.append((_round_half(lx), _round_half(rx)))
        else:
            raw_bands.append(None)

    # Fill any empty band from nearest non-empty neighbor
    bands: List[Tuple[float, float]] = []
    for i in range(NUM_BANDS):
        cur = raw_bands[i]
        if cur is not None:
            bands.append(cur)
            continue
        found: Tuple[float, float] = (-20.0, 20.0)
        for d in range(1, NUM_BANDS):
            if i - d >= 0 and raw_bands[i - d] is not None:
                found = raw_bands[i - d]  # type: ignore[assignment]
                break
            if i + d < NUM_BANDS and raw_bands[i + d] is not None:
                found = raw_bands[i + d]  # type: ignore[assignment]
                break
        bands.append(found)

    return {
        "frameW": frame_w,
        "frameH": frame_h,
        "contentTop": content_top,
        "contentBottom": content_bottom,
        "bands": bands,
    }


def extract_all() -> Dict[str, Dict[str, object]]:
    atlas = json.loads(ATLAS_JSON.read_text(encoding="utf-8"))
    scale = float(atlas.get("meta", {}).get("scale", "2"))
    sheet = Image.open(ATLAS_WEBP).convert("RGBA")

    out: Dict[str, Dict[str, object]] = {}
    for faction in FACTIONS:
        for bkey in BUILDING_KEYS:
            key = f"{faction}_{bkey}"
            frame = atlas["frames"][key]["frame"]
            crop = sheet.crop(
                (frame["x"], frame["y"], frame["x"] + frame["w"], frame["y"] + frame["h"])
            )
            out[key] = measure_silhouette(np.asarray(crop), scale)
    for key in EXTRA_BUILDING_KEYS:
        frame = atlas["frames"][key]["frame"]
        crop = sheet.crop(
            (frame["x"], frame["y"], frame["x"] + frame["w"], frame["y"] + frame["h"])
        )
        out[key] = measure_silhouette(np.asarray(crop), scale)
    return out


def format_ts(silhouettes: Dict[str, Dict[str, object]]) -> str:
    lines: List[str] = [
        "/**",
        " * S4WN v3 — Pure Architectural Building Silhouettes & Construction Visuals",
        " *",
        " * AUTO-GENERATED silhouette bounds by `scripts/iso_sprites/extract_building_silhouettes.py`.",
        " * Zero PixiJS/DOM dependencies so progressive construction geometry stays 100% unit-testable.",
        " */",
        "",
        "import { BuildingType } from '../economy/types';",
        "",
        "export interface BuildingSilhouette {",
        "  /** Logical frame width in world px (@1x). */",
        "  frameW: number;",
        "  /** Logical frame height in world px (@1x). */",
        "  frameH: number;",
        "  /** Topmost opaque sprite row in logical px from frame top. */",
        "  contentTop: number;",
        "  /** Bottommost opaque sprite row in logical px from frame top. */",
        "  contentBottom: number;",
        "  /** 8 bottom-to-top `[leftX, rightX]` spans relative to frame center (`frameW / 2`). */",
        "  bands: ReadonlyArray<readonly [number, number]>;",
        "}",
        "",
        "const DEFAULT_SILHOUETTE: BuildingSilhouette = {",
        "  frameW: 114,",
        "  frameH: 107,",
        "  contentTop: 18,",
        "  contentBottom: 102,",
        "  bands: [",
        "    [-48, 48],",
        "    [-46, 46],",
        "    [-42, 42],",
        "    [-38, 38],",
        "    [-34, 34],",
        "    [-28, 28],",
        "    [-20, 20],",
        "    [-10, 10],",
        "  ],",
        "};",
        "",
        "export const BUILDING_SILHOUETTES: Readonly<Record<string, BuildingSilhouette>> = {",
    ]

    for key, s in silhouettes.items():
        bands_str = ", ".join(f"[{lx:g}, {rx:g}]" for lx, rx in s["bands"])  # type: ignore[index]
        lines.append(
            f"  {key}: {{ frameW: {s['frameW']:g}, frameH: {s['frameH']:g}, "
            f"contentTop: {s['contentTop']:g}, contentBottom: {s['contentBottom']:g}, "
            f"bands: [{bands_str}] }},"
        )

    lines.extend(
        [
            "};",
            "",
            "export function getBuildingSilhouette(key: string): BuildingSilhouette {",
            "  return BUILDING_SILHOUETTES[key] ?? DEFAULT_SILHOUETTE;",
            "}",
            "",
            "export function sampleSilhouetteSpan(",
            "  sil: BuildingSilhouette,",
            "  heightFrac: number,",
            "): { leftX: number; rightX: number; relY: number } {",
            "  const f = Math.max(0, Math.min(1, heightFrac));",
            "  const n = sil.bands.length;",
            "  const anchorY = sil.frameH * 0.78;",
            "  const relY = sil.contentBottom - (sil.contentBottom - sil.contentTop) * f - anchorY;",
            "  if (n === 0) {",
            "    return { leftX: -32, rightX: 32, relY };",
            "  }",
            "  const scaled = f * (n - 1);",
            "  const i0 = Math.min(n - 1, Math.max(0, Math.floor(scaled)));",
            "  const i1 = Math.min(n - 1, i0 + 1);",
            "  const t = scaled - i0;",
            "  const [l0, r0] = sil.bands[i0];",
            "  const [l1, r1] = sil.bands[i1];",
            "  return {",
            "    leftX: l0 + (l1 - l0) * t,",
            "    rightX: r0 + (r1 - r0) * t,",
            "    relY,",
            "  };",
            "}",
            "",
            "export type ConstructionVisualStage =",
            "  | 'digging'",
            "  | 'materials'",
            "  | 'foundation'",
            "  | 'walls'",
            "  | 'roof'",
            "  | 'finishing';",
            "",
            "export interface ConstructionVisualState {",
            "  stage: ConstructionVisualStage;",
            "  revealFrac: number;",
            "  cropTopPx: number;",
            "  buildLineRelY: number;",
            "  peakRelY: number;",
            "  baseRelY: number;",
            "  activeLeftX: number;",
            "  activeRightX: number;",
            "  baseLeftX: number;",
            "  baseRightX: number;",
            "  groundPadScaleX: number;",
            "  groundPadScaleY: number;",
            "  groundPadAlpha: number;",
            "  blueprintAlpha: number;",
            "  scaffoldAlpha: number;",
            "  roofPhase: boolean;",
            "  builtTint: number;",
            "}",
            "",
            "function lerpConstructionTint(p: number): number {",
            "  const t = Math.max(0, Math.min(1, p));",
            "  const r = Math.round(0xef + (0xff - 0xef) * t);",
            "  const g = Math.round(0xe4 + (0xff - 0xe4) * t);",
            "  const b = Math.round(0xd2 + (0xff - 0xd2) * t);",
            "  return (r << 16) | (g << 8) | b;",
            "}",
            "",
            "export function computeConstructionVisuals(",
            "  sil: BuildingSilhouette,",
            "  progress: number,",
            "  phase?: 'digging' | 'materials' | 'building' | 'complete',",
            "  _digProgress?: number,",
            "): ConstructionVisualState {",
            "  const p = Math.max(0, Math.min(1, progress));",
            "  const anchorY = sil.frameH * 0.78;",
            "  const peakRelY = sil.contentTop - anchorY;",
            "  const baseRelY = sil.contentBottom - anchorY;",
            "  const baseSpan = sampleSilhouetteSpan(sil, 0.14);",
            "  const baseWidth = Math.max(24, baseSpan.rightX - baseSpan.leftX);",
            "  const padScale = Math.round(Math.max(0.65, Math.min(1.38, baseWidth / 96)) * 1000) / 1000;",
            "",
            "  const preBuild = p <= 0.005 && (phase === 'digging' || phase === 'materials');",
            "  if (preBuild) {",
            "    const stage: ConstructionVisualStage = phase === 'digging' ? 'digging' : 'materials';",
            "    return {",
            "      stage,",
            "      revealFrac: 0,",
            "      cropTopPx: sil.frameH,",
            "      buildLineRelY: baseSpan.relY,",
            "      peakRelY,",
            "      baseRelY,",
            "      activeLeftX: baseSpan.leftX,",
            "      activeRightX: baseSpan.rightX,",
            "      baseLeftX: baseSpan.leftX,",
            "      baseRightX: baseSpan.rightX,",
            "      groundPadScaleX: padScale,",
            "      groundPadScaleY: padScale,",
            "      groundPadAlpha: 0.92,",
            "      blueprintAlpha: 0.22,",
            "      scaffoldAlpha: phase === 'materials' ? 0.35 : 0,",
            "      roofPhase: false,",
            "      builtTint: lerpConstructionTint(0),",
            "    };",
            "  }",
            "",
            "  if (p >= 1.0) {",
            "    const topSpan = sampleSilhouetteSpan(sil, 1.0);",
            "    return {",
            "      stage: 'finishing',",
            "      revealFrac: 1.0,",
            "      cropTopPx: 0,",
            "      buildLineRelY: peakRelY,",
            "      peakRelY,",
            "      baseRelY,",
            "      activeLeftX: topSpan.leftX,",
            "      activeRightX: topSpan.rightX,",
            "      baseLeftX: baseSpan.leftX,",
            "      baseRightX: baseSpan.rightX,",
            "      groundPadScaleX: padScale,",
            "      groundPadScaleY: padScale,",
            "      groundPadAlpha: 0,",
            "      blueprintAlpha: 0,",
            "      scaffoldAlpha: 0,",
            "      roofPhase: true,",
            "      builtTint: 0xffffff,",
            "    };",
            "  }",
            "",
            "  const revealFrac = Math.min(1, 0.1 + 0.9 * p);",
            "  const activeSpan = sampleSilhouetteSpan(sil, revealFrac);",
            "  const cutY = sil.contentBottom - (sil.contentBottom - sil.contentTop) * revealFrac;",
            "  const cropTopPx = Math.max(0, Math.min(sil.frameH - 2, cutY));",
            "",
            "  let stage: ConstructionVisualStage;",
            "  if (p < 0.25) stage = 'foundation';",
            "  else if (p < 0.62) stage = 'walls';",
            "  else if (p < 0.88) stage = 'roof';",
            "  else stage = 'finishing';",
            "",
            "  const groundPadAlpha =",
            "    p >= 0.92 ? 0 : p <= 0.15 ? 0.92 : 0.92 * (1 - (p - 0.15) / (0.92 - 0.15));",
            "  const blueprintAlpha = p >= 0.92 ? 0 : 0.26 * (1 - p / 0.92);",
            "  const scaffoldAlpha =",
            "    p < 0.04",
            "      ? 0.35 + (p / 0.04) * 0.65",
            "      : p <= 0.86",
            "        ? 1.0",
            "        : Math.max(0, 1 - (p - 0.86) / 0.14);",
            "",
            "  return {",
            "    stage,",
            "    revealFrac,",
            "    cropTopPx,",
            "    buildLineRelY: activeSpan.relY,",
            "    peakRelY,",
            "    baseRelY,",
            "    activeLeftX: activeSpan.leftX,",
            "    activeRightX: activeSpan.rightX,",
            "    baseLeftX: baseSpan.leftX,",
            "    baseRightX: baseSpan.rightX,",
            "    groundPadScaleX: padScale,",
            "    groundPadScaleY: padScale,",
            "    groundPadAlpha,",
            "    blueprintAlpha,",
            "    scaffoldAlpha,",
            "    roofPhase: revealFrac >= 0.62,",
            "    builtTint: lerpConstructionTint(p),",
            "  };",
            "}",
            "",
            "/** Map BuildingType enum to architectural sprite suffix. */",
            "export function buildingSpriteSuffix(kind: BuildingType): string {",
            "  switch (kind) {",
            "    case BuildingType.Castle:",
            "      return 'castle';",
            "    case BuildingType.Woodcutter:",
            "      return 'woodcutter';",
            "    case BuildingType.Forester:",
            "      return 'forester';",
            "    case BuildingType.Sawmill:",
            "      return 'sawmill';",
            "    case BuildingType.Stonecutter:",
            "      return 'stonecutter';",
            "    case BuildingType.Mine:",
            "    case BuildingType.CoalMine:",
            "    case BuildingType.IronOreMine:",
            "    case BuildingType.GoldMine:",
            "    case BuildingType.SulfurMine:",
            "      return 'mine';",
            "    case BuildingType.Fisherman:",
            "      return 'fisherman';",
            "    case BuildingType.Waterworks:",
            "      return 'waterworks';",
            "    case BuildingType.Farm:",
            "    case BuildingType.TrojanFarm:",
            "      return 'farm';",
            "    case BuildingType.Vineyard:",
            "      return 'vineyard';",
            "    case BuildingType.Apiary:",
            "      return 'apiary';",
            "    case BuildingType.AgaveFarm:",
            "      return 'agave';",
            "    case BuildingType.Mill:",
            "      return 'mill';",
            "    case BuildingType.Bakery:",
            "      return 'bakery';",
            "    case BuildingType.Butcher:",
            "    case BuildingType.Slaughterhouse:",
            "      return 'butcher';",
            "    case BuildingType.PigRanch:",
            "    case BuildingType.GoatRanch:",
            "    case BuildingType.GooseRanch:",
            "    case BuildingType.SheepRanch:",
            "    case BuildingType.DonkeyRanch:",
            "      return 'ranch';",
            "    case BuildingType.Brewery:",
            "    case BuildingType.MeadMaker:",
            "    case BuildingType.Distillery:",
            "      return 'brewery';",
            "    case BuildingType.Smelter:",
            "    case BuildingType.IronSmelter:",
            "    case BuildingType.GoldSmelter:",
            "      return 'smelter';",
            "    case BuildingType.Toolsmith:",
            "      return 'toolsmith';",
            "    case BuildingType.Weaponsmith:",
            "    case BuildingType.WeaponFoundry:",
            "      return 'weaponsmith';",
            "    case BuildingType.SmallResidence:",
            "      return 'residence_s';",
            "    case BuildingType.MediumResidence:",
            "    case BuildingType.LargeResidence:",
            "      return 'residence_m';",
            "    case BuildingType.StorageYard:",
            "    case BuildingType.Storehouse:",
            "      return 'storage';",
            "    case BuildingType.GuardTower:",
            "      return 'tower';",
            "    case BuildingType.Fortress:",
            "      return 'fortress';",
            "    case BuildingType.Barracks:",
            "      return 'barracks';",
            "    case BuildingType.Healer:",
            "      return 'healer';",
            "    default:",
            "      return 'residence_s';",
            "  }",
            "}",
            "",
            "/** Full sprite key for a finished building (`nation_kind`). */",
            "export function buildingSpriteKey(",
            "  kind: BuildingType,",
            "  nation: 'romans' | 'vikings' | 'mayans',",
            "): string {",
            "  if (kind === BuildingType.Vineyard) return 'romans_vineyard';",
            "  if (kind === BuildingType.Apiary) return 'vikings_apiary';",
            "  if (kind === BuildingType.AgaveFarm) return 'mayans_agave';",
            "  return `${nation}_${buildingSpriteSuffix(kind)}`;",
            "}",
            "",
        ]
    )
    return "\n".join(lines)


def main() -> None:
    silhouettes = extract_all()
    ts = format_ts(silhouettes)
    OUT_TS.write_text(ts, encoding="utf-8")
    print(f"✅ Extracted {len(silhouettes)} building silhouettes -> {OUT_TS}")


if __name__ == "__main__":
    main()
