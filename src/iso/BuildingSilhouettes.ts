/**
 * S4WN v3 — Pure Architectural Building Silhouettes & Construction Visuals
 *
 * AUTO-GENERATED silhouette bounds by `scripts/iso_sprites/extract_building_silhouettes.py`.
 * Zero PixiJS/DOM dependencies so progressive construction geometry stays 100% unit-testable.
 */

import { BuildingType } from '../economy/types';

export interface BuildingSilhouette {
  /** Logical frame width in world px (@1x). */
  frameW: number;
  /** Logical frame height in world px (@1x). */
  frameH: number;
  /** Topmost opaque sprite row in logical px from frame top. */
  contentTop: number;
  /** Bottommost opaque sprite row in logical px from frame top. */
  contentBottom: number;
  /** 8 bottom-to-top `[leftX, rightX]` spans relative to frame center (`frameW / 2`). */
  bands: ReadonlyArray<readonly [number, number]>;
}

const DEFAULT_SILHOUETTE: BuildingSilhouette = {
  frameW: 114,
  frameH: 107,
  contentTop: 18,
  contentBottom: 102,
  bands: [
    [-48, 48],
    [-46, 46],
    [-42, 42],
    [-38, 38],
    [-34, 34],
    [-28, 28],
    [-20, 20],
    [-10, 10],
  ],
};

export const BUILDING_SILHOUETTES: Readonly<Record<string, BuildingSilhouette>> = {
  romans_castle: { frameW: 148, frameH: 138, contentTop: 6, contentBottom: 137, bands: [[-38, 35], [-58, 57], [-66, 66], [-59, 58.5], [-58.5, 58], [-47, 36.5], [-33, 17.5], [-7.5, 10]] },
  romans_woodcutter: { frameW: 106, frameH: 101, contentTop: 16, contentBottom: 100, bands: [[-29.5, 24.5], [-46.5, 39.5], [-47, 40], [-46, 45.5], [-45, 40.5], [-40.5, 40], [-26, 24], [-24.5, 18]] },
  romans_forester: { frameW: 106, frameH: 101, contentTop: 26, contentBottom: 100, bands: [[-20, 21], [-36.5, 37], [-46.5, 46.5], [-46, 45], [-34.5, 36], [-34, 25.5], [-29, 25.5], [-11.5, 17.5]] },
  romans_sawmill: { frameW: 120, frameH: 114, contentTop: 23, contentBottom: 113, bands: [[-26, 31], [-43.5, 46], [-53.5, 54], [-49.5, 49.5], [-45, 43.5], [-42, 39.5], [-34.5, 25.5], [-21, 20.5]] },
  romans_stonecutter: { frameW: 106, frameH: 101, contentTop: 21.5, contentBottom: 100, bands: [[-17, 15], [-35.5, 33.5], [-47, 46.5], [-41, 41.5], [-40, 39], [-35.5, 34.5], [-21.5, 19], [-15.5, 16.5]] },
  romans_mine: { frameW: 106, frameH: 101, contentTop: 23, contentBottom: 100, bands: [[-23, 22], [-37.5, 36], [-47, 47], [-44, 45], [-35.5, 40], [-27.5, 36], [-20.5, 32.5], [-11.5, 24]] },
  romans_fisherman: { frameW: 106, frameH: 101, contentTop: 28, contentBottom: 100, bands: [[-19, 19], [-34.5, 35], [-46, 45.5], [-46, 47], [-41.5, 42], [-26.5, 35.5], [-24, 28.5], [-8, 22]] },
  romans_waterworks: { frameW: 106, frameH: 101, contentTop: 22.5, contentBottom: 100, bands: [[-16, 15], [-32, 31.5], [-46.5, 46], [-41.5, 40.5], [-32, 34], [-33, 28], [-28, 26], [-11.5, 20]] },
  romans_farm: { frameW: 120, frameH: 114, contentTop: 35, contentBottom: 113, bands: [[-16.5, 15.5], [-32.5, 32.5], [-48.5, 48.5], [-52.5, 52.5], [-38.5, 38.5], [-38.5, 27.5], [-31, 19], [-13, 10]] },
  romans_mill: { frameW: 120, frameH: 114, contentTop: 5, contentBottom: 113, bands: [[-29, 27.5], [-45.5, 45.5], [-45, 45], [-37, 26], [-39, 21], [-25.5, 24], [-31.5, 25], [-39, 2.5]] },
  romans_bakery: { frameW: 120, frameH: 114, contentTop: 23.5, contentBottom: 113, bands: [[-21.5, 20.5], [-39.5, 40], [-53.5, 53], [-50, 51], [-39, 41], [-31, 32], [-31, 27], [-23, 40]] },
  romans_butcher: { frameW: 120, frameH: 114, contentTop: 10, contentBottom: 113, bands: [[-28, 30.5], [-45.5, 49], [-54.5, 54], [-48.5, 47], [-44, 33], [-31, 33.5], [-28.5, 17.5], [-19, 5.5]] },
  romans_ranch: { frameW: 120, frameH: 114, contentTop: 35, contentBottom: 113, bands: [[-17, 16.5], [-33, 33], [-49, 49], [-53, 53], [-38.5, 38.5], [-38.5, 27.5], [-31.5, 19], [-13.5, 10]] },
  romans_brewery: { frameW: 120, frameH: 114, contentTop: 10.5, contentBottom: 113, bands: [[-42.5, 18.5], [-54, 49], [-52.5, 54.5], [-53.5, 51.5], [-40.5, 45.5], [-29.5, 46], [-27, 43], [-19, 33.5]] },
  romans_smelter: { frameW: 120, frameH: 114, contentTop: 11.5, contentBottom: 113, bands: [[-21, 21], [-42.5, 42.5], [-53, 52.5], [-40, 40.5], [-32.5, 34], [-31, 27.5], [-8, 21], [13, 27.5]] },
  romans_toolsmith: { frameW: 120, frameH: 114, contentTop: 21, contentBottom: 113, bands: [[-32.5, 32], [-46, 46.5], [-54, 54], [-47.5, 49], [-45, 46], [-41, 42], [-21, 26], [-18, 18.5]] },
  romans_weaponsmith: { frameW: 120, frameH: 114, contentTop: 13, contentBottom: 113, bands: [[-32.5, 31.5], [-47.5, 49], [-53.5, 53], [-45, 46], [-40, 44], [-37, 27], [-34, 20], [-10, 20.5]] },
  romans_residence_s: { frameW: 106, frameH: 101, contentTop: 16.5, contentBottom: 100, bands: [[-25, 24.5], [-37, 39.5], [-47, 47.5], [-43.5, 44.5], [-32, 32.5], [-33.5, 35], [-23, 30], [-4, 22]] },
  romans_residence_m: { frameW: 120, frameH: 114, contentTop: 17.5, contentBottom: 113, bands: [[-25.5, 29], [-44.5, 46], [-54, 54], [-45.5, 45.5], [-40, 35], [-31, 29], [-30.5, 26.5], [-17, 20.5]] },
  romans_storage: { frameW: 120, frameH: 114, contentTop: 26.5, contentBottom: 113, bands: [[-20.5, 17], [-39, 37], [-52.5, 52], [-50.5, 52.5], [-40, 46.5], [-41, 40.5], [-28.5, 39.5], [-8, 30.5]] },
  romans_tower: { frameW: 120, frameH: 114, contentTop: 1, contentBottom: 109, bands: [[-27.5, 25.5], [-37, 36.5], [-27, 28], [-21, 21.5], [-22.5, 23], [-21.5, 22], [-19.5, 19.5], [-0.5, 16]] },
  romans_fortress: { frameW: 148, frameH: 138, contentTop: 14.5, contentBottom: 137, bands: [[-43, 37], [-60, 60], [-66.5, 65.5], [-65.5, 66], [-61.5, 61], [-59, 58.5], [-24.5, 30], [-7, 21.5]] },
  romans_barracks: { frameW: 120, frameH: 114, contentTop: 34, contentBottom: 113, bands: [[-15, 18], [-32, 33.5], [-50, 50.5], [-51, 51], [-43.5, 39], [-42.5, 27], [-35.5, 17], [-17.5, 12]] },
  romans_healer: { frameW: 106, frameH: 101, contentTop: 17.5, contentBottom: 100, bands: [[-21, 18], [-37, 34], [-46.5, 46.5], [-37, 43], [-30, 32], [-23.5, 30], [-21, 23], [-17.5, 9.5]] },
  vikings_castle: { frameW: 148, frameH: 138, contentTop: 26.5, contentBottom: 137, bands: [[-26.5, 25.5], [-51.5, 49], [-65.5, 64.5], [-63, 62.5], [-62, 61.5], [-36.5, 34], [-25.5, 27], [-8.5, 24]] },
  vikings_woodcutter: { frameW: 106, frameH: 101, contentTop: 7, contentBottom: 100, bands: [[-26.5, 26.5], [-42, 41.5], [-47.5, 47.5], [-40.5, 43.5], [-31.5, 36], [-25.5, 32.5], [-20.5, 26], [-10.5, 24]] },
  vikings_forester: { frameW: 106, frameH: 101, contentTop: 23.5, contentBottom: 100, bands: [[-16, 15.5], [-32, 31.5], [-46.5, 46], [-42, 42.5], [-30.5, 28.5], [-29.5, 24], [-23, 20], [-1, 16]] },
  vikings_sawmill: { frameW: 120, frameH: 114, contentTop: 20.5, contentBottom: 113, bands: [[-23, 22], [-42, 41.5], [-53.5, 53], [-48.5, 47], [-37.5, 46.5], [-28.5, 34.5], [-18, 31.5], [-15.5, 0.5]] },
  vikings_stonecutter: { frameW: 106, frameH: 101, contentTop: 19, contentBottom: 100, bands: [[-19, 17.5], [-36, 35], [-46.5, 46.5], [-39.5, 40.5], [-32.5, 38.5], [-26, 27], [-10.5, 21.5], [8, 20]] },
  vikings_mine: { frameW: 106, frameH: 101, contentTop: 22.5, contentBottom: 100, bands: [[-28, 29], [-42, 40], [-47, 47.5], [-47, 47], [-40, 40.5], [-36, 35], [-28.5, 28], [-20.5, 18]] },
  vikings_fisherman: { frameW: 106, frameH: 101, contentTop: 25, contentBottom: 100, bands: [[-23.5, 25], [-39.5, 35.5], [-47.5, 47], [-41.5, 45.5], [-32, 37], [-25, 29.5], [-17, 25.5], [-8, 21.5]] },
  vikings_waterworks: { frameW: 106, frameH: 101, contentTop: 17.5, contentBottom: 100, bands: [[-19, 15], [-35, 34], [-46.5, 46], [-38, 38.5], [-31, 31.5], [-27, 26.5], [-21.5, 24], [-17, 15]] },
  vikings_farm: { frameW: 120, frameH: 114, contentTop: 28, contentBottom: 113, bands: [[-16, 16], [-35, 35], [-50, 50.5], [-52.5, 53], [-40, 40.5], [-25.5, 34], [-19.5, 26], [0.5, 20.5]] },
  vikings_mill: { frameW: 120, frameH: 114, contentTop: 3.5, contentBottom: 111.5, bands: [[-32.5, 30.5], [-44, 43.5], [-38, 38.5], [-33, 21.5], [-18, 38.5], [-20, 25], [-15, 31], [-13.5, 37.5]] },
  vikings_bakery: { frameW: 120, frameH: 114, contentTop: 15.5, contentBottom: 113, bands: [[-33.5, 33], [-47.5, 49], [-53.5, 54.5], [-43.5, 48], [-41.5, 37], [-33.5, 34.5], [-29.5, 38.5], [6.5, 40.5]] },
  vikings_butcher: { frameW: 120, frameH: 114, contentTop: 20, contentBottom: 113, bands: [[-23, 20.5], [-43.5, 42], [-53.5, 53.5], [-47.5, 49], [-46.5, 35.5], [-32.5, 24.5], [-26, 18], [-23, -1.5]] },
  vikings_ranch: { frameW: 120, frameH: 114, contentTop: 22, contentBottom: 113, bands: [[-16.5, 18.5], [-39, 37], [-53, 53], [-49.5, 50], [-38, 33], [-36.5, 27.5], [-30.5, 23], [-5, 17]] },
  vikings_brewery: { frameW: 120, frameH: 114, contentTop: 14, contentBottom: 113, bands: [[-48, 37], [-55, 52], [-49, 49], [-48.5, 54], [-43.5, 49.5], [-34.5, 42], [-29, 36.5], [-31, 26]] },
  vikings_smelter: { frameW: 120, frameH: 114, contentTop: 5, contentBottom: 113, bands: [[-30, 29], [-47.5, 47.5], [-53, 52.5], [-40, 39.5], [-28.5, 32], [-22, 25], [-20, 18], [8, 24]] },
  vikings_toolsmith: { frameW: 120, frameH: 114, contentTop: 20, contentBottom: 113, bands: [[-31, 24], [-46, 45], [-53.5, 53.5], [-44, 45.5], [-43.5, 43.5], [-29.5, 37.5], [-31, 33.5], [-16, 1.5]] },
  vikings_weaponsmith: { frameW: 120, frameH: 114, contentTop: 17.5, contentBottom: 113, bands: [[-25.5, 25.5], [-44.5, 45.5], [-53.5, 53], [-43.5, 46.5], [-38, 41], [-31, 31], [-29, 30], [8, 22.5]] },
  vikings_residence_s: { frameW: 106, frameH: 101, contentTop: 18, contentBottom: 100, bands: [[-23, 23.5], [-39.5, 39.5], [-47, 47], [-40, 42], [-36.5, 37.5], [-31, 34.5], [-21, 29], [4.5, 24]] },
  vikings_residence_m: { frameW: 120, frameH: 114, contentTop: 16.5, contentBottom: 113, bands: [[-20, 18], [-40, 37.5], [-53.5, 53], [-47.5, 50], [-36, 38], [-27.5, 35.5], [-7, 29.5], [11, 29]] },
  vikings_storage: { frameW: 120, frameH: 114, contentTop: 12, contentBottom: 113, bands: [[-23.5, 22.5], [-45, 44], [-53.5, 53.5], [-43, 46], [-40, 40.5], [-30, 35], [-26.5, 27], [8.5, 25.5]] },
  vikings_tower: { frameW: 120, frameH: 114, contentTop: 1, contentBottom: 109, bands: [[-23, 23], [-32.5, 32], [-18.5, 25], [-17, 19], [-20, 19], [-21, 20], [-21, 20], [-7.5, 6]] },
  vikings_fortress: { frameW: 148, frameH: 138, contentTop: 21.5, contentBottom: 137, bands: [[-20.5, 22.5], [-45.5, 47], [-66.5, 66.5], [-69, 69], [-66, 66], [-60.5, 60], [-51, 33], [-14, 27]] },
  vikings_barracks: { frameW: 120, frameH: 114, contentTop: 22, contentBottom: 113, bands: [[-18.5, 17.5], [-39, 38.5], [-53, 53], [-45, 46.5], [-39.5, 32.5], [-33, 25.5], [-30.5, 20], [-5, 18]] },
  vikings_healer: { frameW: 106, frameH: 101, contentTop: 12.5, contentBottom: 100, bands: [[-20, 28], [-38.5, 43.5], [-47, 48], [-43.5, 43.5], [-35, 35.5], [-31, 29.5], [-23.5, 23], [1.5, 19.5]] },
  mayans_castle: { frameW: 148, frameH: 138, contentTop: 27, contentBottom: 137, bands: [[-30, 26.5], [-50.5, 50], [-65.5, 65], [-59, 58.5], [-56.5, 55.5], [-45.5, 44.5], [-16, 15.5], [-12.5, 11.5]] },
  mayans_woodcutter: { frameW: 106, frameH: 101, contentTop: 19.5, contentBottom: 100, bands: [[-20.5, 19.5], [-39, 38], [-47, 47], [-44.5, 43], [-36.5, 38], [-31, 36], [-22, 26], [-8.5, 19]] },
  mayans_forester: { frameW: 106, frameH: 101, contentTop: 20, contentBottom: 100, bands: [[-18.5, 18], [-35, 34.5], [-47.5, 47], [-43, 43.5], [-25.5, 34], [-24.5, 28.5], [-18, 25], [-5.5, 20]] },
  mayans_sawmill: { frameW: 120, frameH: 114, contentTop: 21, contentBottom: 113, bands: [[-19, 18], [-38, 38], [-53, 52], [-45.5, 45], [-37.5, 44], [-37.5, 38], [-29.5, 22.5], [-5, 16.5]] },
  mayans_stonecutter: { frameW: 106, frameH: 101, contentTop: 20.5, contentBottom: 100, bands: [[-24, 21.5], [-38, 37.5], [-47, 46.5], [-43.5, 43], [-38.5, 37.5], [-40, 38], [-32.5, 29], [-15, 12]] },
  mayans_mine: { frameW: 106, frameH: 101, contentTop: 20.5, contentBottom: 100, bands: [[-21.5, 21], [-38, 37], [-47, 47], [-42.5, 45], [-40, 39.5], [-29, 40.5], [-22, 31], [-18.5, 26.5]] },
  mayans_fisherman: { frameW: 106, frameH: 101, contentTop: 20, contentBottom: 100, bands: [[-27, 25.5], [-41, 41], [-47.5, 46.5], [-45.5, 46.5], [-39, 39.5], [-24.5, 32], [-17.5, 28], [-3, 23]] },
  mayans_waterworks: { frameW: 106, frameH: 101, contentTop: 10, contentBottom: 100, bands: [[-25, 24.5], [-39.5, 39.5], [-47, 46.5], [-38, 39], [-24.5, 31.5], [-21.5, 29.5], [-3, 30.5], [-0.5, 24.5]] },
  mayans_farm: { frameW: 120, frameH: 114, contentTop: 24, contentBottom: 113, bands: [[-19, 18], [-38.5, 36], [-53, 52.5], [-49, 49.5], [-47.5, 42.5], [-27.5, 31.5], [-19.5, 28], [-5.5, 22.5]] },
  mayans_mill: { frameW: 120, frameH: 114, contentTop: 4, contentBottom: 112, bands: [[-36, 34], [-46, 46], [-43, 43.5], [-35.5, 26.5], [-39, 24], [-28, 27], [-36.5, 25.5], [-38, 12.5]] },
  mayans_bakery: { frameW: 120, frameH: 114, contentTop: 23, contentBottom: 113, bands: [[-22, 22], [-41, 43.5], [-53, 52.5], [-45.5, 45.5], [-43.5, 45.5], [-43, 40.5], [-34, 33.5], [-16, 14.5]] },
  mayans_butcher: { frameW: 120, frameH: 114, contentTop: 26.5, contentBottom: 113, bands: [[-19.5, 20.5], [-36, 37], [-52.5, 53], [-50, 49], [-34.5, 35.5], [-32, 30.5], [-17.5, 23], [-1.5, 18]] },
  mayans_ranch: { frameW: 120, frameH: 114, contentTop: 22.5, contentBottom: 113, bands: [[-20, 20], [-36.5, 36.5], [-53, 52.5], [-49, 48.5], [-29, 35.5], [-30, 30], [-22.5, 27], [-7, 21.5]] },
  mayans_brewery: { frameW: 120, frameH: 114, contentTop: 17, contentBottom: 113, bands: [[-29, 32.5], [-44.5, 45.5], [-55, 52.5], [-49.5, 50], [-49, 47.5], [-44, 43], [-34.5, 34.5], [-28, 41.5]] },
  mayans_smelter: { frameW: 120, frameH: 114, contentTop: 9.5, contentBottom: 113, bands: [[-23, 21], [-44.5, 43.5], [-53, 53], [-38.5, 43], [-24.5, 36.5], [-14.5, 25], [-12, 8.5], [-6.5, 10]] },
  mayans_toolsmith: { frameW: 120, frameH: 114, contentTop: 8.5, contentBottom: 113, bands: [[-36.5, 34.5], [-48, 48], [-53.5, 53], [-45.5, 46], [-47, 47], [-44, 43], [-36, 25], [-14.5, 16.5]] },
  mayans_weaponsmith: { frameW: 120, frameH: 114, contentTop: 21, contentBottom: 113, bands: [[-24, 23.5], [-43, 42], [-53.5, 53], [-50, 48], [-39.5, 42], [-35, 33], [-27.5, 23], [-11, 17]] },
  mayans_residence_s: { frameW: 106, frameH: 101, contentTop: 18, contentBottom: 100, bands: [[-25, 24.5], [-40, 40.5], [-47.5, 47.5], [-40.5, 40.5], [-36, 36.5], [-29.5, 34], [-24, 23.5], [-15.5, 11]] },
  mayans_residence_m: { frameW: 120, frameH: 114, contentTop: 13, contentBottom: 113, bands: [[-25, 27], [-45.5, 47.5], [-53.5, 53], [-41, 44], [-32.5, 37], [-33, 28.5], [-25, 23], [-11.5, 17.5]] },
  mayans_storage: { frameW: 120, frameH: 114, contentTop: 23, contentBottom: 113, bands: [[-22, 20.5], [-41, 40.5], [-53, 52.5], [-50, 50.5], [-41, 41], [-42, 41.5], [-36.5, 36], [-20, 19.5]] },
  mayans_tower: { frameW: 120, frameH: 114, contentTop: 5, contentBottom: 113, bands: [[-30, 27.5], [-47, 46], [-48.5, 47.5], [-32, 31.5], [-29.5, 28.5], [-24, 23.5], [-28, 19.5], [-22, 12]] },
  mayans_fortress: { frameW: 148, frameH: 138, contentTop: 38.5, contentBottom: 137, bands: [[-33, 26.5], [-52.5, 50], [-62.5, 61.5], [-67.5, 67], [-60.5, 59.5], [-58, 57.5], [-33.5, 33], [-13.5, 13.5]] },
  mayans_barracks: { frameW: 120, frameH: 114, contentTop: 32.5, contentBottom: 113, bands: [[-24.5, 22], [-42, 38.5], [-53, 53], [-50, 50], [-47, 47.5], [-38, 27], [-20, 21.5], [-1, 16.5]] },
  mayans_healer: { frameW: 106, frameH: 101, contentTop: 22, contentBottom: 100, bands: [[-17, 17], [-33.5, 33.5], [-47, 46.5], [-43, 43], [-32.5, 39], [-29.5, 25], [-22.5, 22], [-9.5, 16.5]] },
  romans_vineyard: { frameW: 120, frameH: 114, contentTop: 33.5, contentBottom: 113, bands: [[-23, 14], [-41, 30], [-53.5, 46.5], [-49, 53], [-47, 49.5], [-47, 35.5], [-33, 17], [-22.5, -0.5]] },
  vikings_apiary: { frameW: 106, frameH: 101, contentTop: 11.5, contentBottom: 100, bands: [[-31.5, 27.5], [-44, 43], [-47, 47.5], [-37, 41.5], [-35, 37.5], [-26.5, 34.5], [-23, 28], [-10, 26]] },
  mayans_agave: { frameW: 120, frameH: 114, contentTop: 23, contentBottom: 113, bands: [[-18.5, 17.5], [-37, 36], [-53, 52], [-47, 49], [-34, 34], [-30.5, 32.5], [-18.5, 24], [-3.5, 18]] },
};

export function getBuildingSilhouette(key: string): BuildingSilhouette {
  return BUILDING_SILHOUETTES[key] ?? DEFAULT_SILHOUETTE;
}

export function sampleSilhouetteSpan(
  sil: BuildingSilhouette,
  heightFrac: number,
): { leftX: number; rightX: number; relY: number } {
  const f = Math.max(0, Math.min(1, heightFrac));
  const n = sil.bands.length;
  const anchorY = sil.frameH * 0.78;
  const relY = sil.contentBottom - (sil.contentBottom - sil.contentTop) * f - anchorY;
  if (n === 0) {
    return { leftX: -32, rightX: 32, relY };
  }
  const scaled = f * (n - 1);
  const i0 = Math.min(n - 1, Math.max(0, Math.floor(scaled)));
  const i1 = Math.min(n - 1, i0 + 1);
  const t = scaled - i0;
  const [l0, r0] = sil.bands[i0];
  const [l1, r1] = sil.bands[i1];
  return {
    leftX: l0 + (l1 - l0) * t,
    rightX: r0 + (r1 - r0) * t,
    relY,
  };
}

export type ConstructionVisualStage =
  | 'digging'
  | 'materials'
  | 'foundation'
  | 'walls'
  | 'roof'
  | 'finishing';

export interface ConstructionVisualState {
  stage: ConstructionVisualStage;
  revealFrac: number;
  cropTopPx: number;
  buildLineRelY: number;
  peakRelY: number;
  baseRelY: number;
  activeLeftX: number;
  activeRightX: number;
  baseLeftX: number;
  baseRightX: number;
  groundPadScaleX: number;
  groundPadScaleY: number;
  groundPadAlpha: number;
  blueprintAlpha: number;
  scaffoldAlpha: number;
  roofPhase: boolean;
  builtTint: number;
}

function lerpConstructionTint(p: number): number {
  const t = Math.max(0, Math.min(1, p));
  const r = Math.round(0xef + (0xff - 0xef) * t);
  const g = Math.round(0xe4 + (0xff - 0xe4) * t);
  const b = Math.round(0xd2 + (0xff - 0xd2) * t);
  return (r << 16) | (g << 8) | b;
}

export function computeConstructionVisuals(
  sil: BuildingSilhouette,
  progress: number,
  phase?: 'digging' | 'materials' | 'building' | 'complete',
  _digProgress?: number,
): ConstructionVisualState {
  const p = Math.max(0, Math.min(1, progress));
  const anchorY = sil.frameH * 0.78;
  const peakRelY = sil.contentTop - anchorY;
  const baseRelY = sil.contentBottom - anchorY;
  const baseSpan = sampleSilhouetteSpan(sil, 0.14);
  const baseWidth = Math.max(24, baseSpan.rightX - baseSpan.leftX);
  const padScale = Math.round(Math.max(0.65, Math.min(1.38, baseWidth / 96)) * 1000) / 1000;

  const preBuild = p <= 0.005 && (phase === 'digging' || phase === 'materials');
  if (preBuild) {
    const stage: ConstructionVisualStage = phase === 'digging' ? 'digging' : 'materials';
    return {
      stage,
      revealFrac: 0,
      cropTopPx: sil.frameH,
      buildLineRelY: baseSpan.relY,
      peakRelY,
      baseRelY,
      activeLeftX: baseSpan.leftX,
      activeRightX: baseSpan.rightX,
      baseLeftX: baseSpan.leftX,
      baseRightX: baseSpan.rightX,
      groundPadScaleX: padScale,
      groundPadScaleY: padScale,
      groundPadAlpha: 0.92,
      blueprintAlpha: 0.22,
      scaffoldAlpha: phase === 'materials' ? 0.35 : 0,
      roofPhase: false,
      builtTint: lerpConstructionTint(0),
    };
  }

  if (p >= 1.0) {
    const topSpan = sampleSilhouetteSpan(sil, 1.0);
    return {
      stage: 'finishing',
      revealFrac: 1.0,
      cropTopPx: 0,
      buildLineRelY: peakRelY,
      peakRelY,
      baseRelY,
      activeLeftX: topSpan.leftX,
      activeRightX: topSpan.rightX,
      baseLeftX: baseSpan.leftX,
      baseRightX: baseSpan.rightX,
      groundPadScaleX: padScale,
      groundPadScaleY: padScale,
      groundPadAlpha: 0,
      blueprintAlpha: 0,
      scaffoldAlpha: 0,
      roofPhase: true,
      builtTint: 0xffffff,
    };
  }

  const revealFrac = Math.min(1, 0.1 + 0.9 * p);
  const activeSpan = sampleSilhouetteSpan(sil, revealFrac);
  const cutY = sil.contentBottom - (sil.contentBottom - sil.contentTop) * revealFrac;
  const cropTopPx = Math.max(0, Math.min(sil.frameH - 2, cutY));

  let stage: ConstructionVisualStage;
  if (p < 0.25) stage = 'foundation';
  else if (p < 0.62) stage = 'walls';
  else if (p < 0.88) stage = 'roof';
  else stage = 'finishing';

  const groundPadAlpha =
    p >= 0.92 ? 0 : p <= 0.15 ? 0.92 : 0.92 * (1 - (p - 0.15) / (0.92 - 0.15));
  const blueprintAlpha = p >= 0.92 ? 0 : 0.26 * (1 - p / 0.92);
  const scaffoldAlpha =
    p < 0.04
      ? 0.35 + (p / 0.04) * 0.65
      : p <= 0.86
        ? 1.0
        : Math.max(0, 1 - (p - 0.86) / 0.14);

  return {
    stage,
    revealFrac,
    cropTopPx,
    buildLineRelY: activeSpan.relY,
    peakRelY,
    baseRelY,
    activeLeftX: activeSpan.leftX,
    activeRightX: activeSpan.rightX,
    baseLeftX: baseSpan.leftX,
    baseRightX: baseSpan.rightX,
    groundPadScaleX: padScale,
    groundPadScaleY: padScale,
    groundPadAlpha,
    blueprintAlpha,
    scaffoldAlpha,
    roofPhase: revealFrac >= 0.62,
    builtTint: lerpConstructionTint(p),
  };
}

/** Map BuildingType enum to architectural sprite suffix. */
export function buildingSpriteSuffix(kind: BuildingType): string {
  switch (kind) {
    case BuildingType.Castle:
      return 'castle';
    case BuildingType.Woodcutter:
      return 'woodcutter';
    case BuildingType.Forester:
      return 'forester';
    case BuildingType.Sawmill:
      return 'sawmill';
    case BuildingType.Stonecutter:
      return 'stonecutter';
    case BuildingType.Mine:
    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return 'mine';
    case BuildingType.Fisherman:
      return 'fisherman';
    case BuildingType.Waterworks:
      return 'waterworks';
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
      return 'farm';
    case BuildingType.Vineyard:
      return 'vineyard';
    case BuildingType.Apiary:
      return 'apiary';
    case BuildingType.AgaveFarm:
      return 'agave';
    case BuildingType.Mill:
      return 'mill';
    case BuildingType.Bakery:
      return 'bakery';
    case BuildingType.Butcher:
    case BuildingType.Slaughterhouse:
      return 'butcher';
    case BuildingType.PigRanch:
    case BuildingType.GoatRanch:
    case BuildingType.GooseRanch:
    case BuildingType.SheepRanch:
    case BuildingType.DonkeyRanch:
      return 'ranch';
    case BuildingType.Brewery:
    case BuildingType.MeadMaker:
    case BuildingType.Distillery:
      return 'brewery';
    case BuildingType.Smelter:
    case BuildingType.IronSmelter:
    case BuildingType.GoldSmelter:
      return 'smelter';
    case BuildingType.Toolsmith:
      return 'toolsmith';
    case BuildingType.Weaponsmith:
    case BuildingType.WeaponFoundry:
      return 'weaponsmith';
    case BuildingType.SmallResidence:
      return 'residence_s';
    case BuildingType.MediumResidence:
    case BuildingType.LargeResidence:
      return 'residence_m';
    case BuildingType.StorageYard:
    case BuildingType.Storehouse:
      return 'storage';
    case BuildingType.GuardTower:
      return 'tower';
    case BuildingType.Fortress:
      return 'fortress';
    case BuildingType.Barracks:
      return 'barracks';
    case BuildingType.Healer:
      return 'healer';
    default:
      return 'residence_s';
  }
}

/** Full sprite key for a finished building (`nation_kind`). */
export function buildingSpriteKey(
  kind: BuildingType,
  nation: 'romans' | 'vikings' | 'mayans',
): string {
  if (kind === BuildingType.Vineyard) return 'romans_vineyard';
  if (kind === BuildingType.Apiary) return 'vikings_apiary';
  if (kind === BuildingType.AgaveFarm) return 'mayans_agave';
  return `${nation}_${buildingSpriteSuffix(kind)}`;
}
