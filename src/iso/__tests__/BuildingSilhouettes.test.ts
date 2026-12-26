import * as fs from 'fs';
import * as path from 'path';
import {
  BUILDING_SILHOUETTES,
  computeConstructionVisuals,
  getBuildingSilhouette,
  sampleSilhouetteSpan,
} from '../BuildingSilhouettes';

const NATIONS = ['romans', 'vikings', 'mayans'] as const;
const BUILDING_KEYS = [
  'castle',
  'woodcutter',
  'forester',
  'sawmill',
  'stonecutter',
  'mine',
  'fisherman',
  'waterworks',
  'farm',
  'mill',
  'bakery',
  'butcher',
  'ranch',
  'smelter',
  'toolsmith',
  'weaponsmith',
  'residence_s',
  'residence_m',
  'storage',
  'tower',
  'fortress',
  'barracks',
  'healer',
] as const;

describe('BuildingSilhouettes & Shape-Matched Progressive Construction', () => {
  test('BuildingSilhouettes module contains zero PixiJS or DOM imports', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../BuildingSilhouettes.ts'),
      'utf8',
    );
    expect(src).not.toMatch(/from\s+['"]pixi\.js['"]/);
    expect(src).not.toMatch(/\b(document|window|HTMLElement)\b/);
  });

  test('covers all 69 nation x building keys matching buildings_atlas.json logical dimensions', () => {
    const atlasRaw = fs.readFileSync(
      path.resolve(__dirname, '../../../assets/sprites/buildings_atlas.json'),
      'utf8',
    );
    const atlas = JSON.parse(atlasRaw) as {
      meta: { scale: string };
      frames: Record<string, { sourceSize: { w: number; h: number } }>;
    };
    const scale = Number(atlas.meta.scale) || 2;

    const allKeys: string[] = [];
    for (const nation of NATIONS) {
      for (const b of BUILDING_KEYS) {
        allKeys.push(`${nation}_${b}`);
      }
    }
    expect(allKeys).toHaveLength(69);
    const extraKeys = ['romans_vineyard', 'vikings_apiary', 'mayans_agave'] as const;
    expect(Object.keys(BUILDING_SILHOUETTES)).toHaveLength(75);

    for (const key of [...allKeys, ...extraKeys]) {
      const sil = BUILDING_SILHOUETTES[key];
      expect(sil).toBeDefined();
      const frame = atlas.frames[key];
      expect(frame).toBeDefined();

      expect(sil.frameW).toBeCloseTo(frame.sourceSize.w / scale, 3);
      expect(sil.frameH).toBeCloseTo(frame.sourceSize.h / scale, 3);
      expect(sil.contentTop).toBeGreaterThanOrEqual(0);
      expect(sil.contentTop).toBeLessThan(sil.contentBottom);
      expect(sil.contentBottom).toBeLessThanOrEqual(sil.frameH);
      expect(sil.bands).toHaveLength(8);

      for (const [l, r] of sil.bands) {
        expect(l).toBeLessThanOrEqual(r);
      }
    }
  });

  test('silhouettes preserve real shape distinctions (tower vs castle, tapered windmill)', () => {
    const tower = getBuildingSilhouette('vikings_tower');
    const castle = getBuildingSilhouette('vikings_castle');

    const towerMid = sampleSilhouetteSpan(tower, 0.5);
    const castleMid = sampleSilhouetteSpan(castle, 0.5);
    expect(towerMid.rightX - towerMid.leftX).toBeLessThan(
      (castleMid.rightX - castleMid.leftX) * 0.65,
    );

    const mill = getBuildingSilhouette('romans_mill');
    const millLowerWall = sampleSilhouetteSpan(mill, 0.25);
    const millUpper = sampleSilhouetteSpan(mill, 0.9);
    expect(millUpper.rightX - millUpper.leftX).toBeLessThan(
      millLowerWall.rightX - millLowerWall.leftX,
    );

    // Falls back gracefully for unknown keys
    const fallback = getBuildingSilhouette('unknown_structure');
    expect(fallback.bands).toHaveLength(8);
  });

  test('computeConstructionVisuals progresses monotonically from digging -> blueprint -> walls -> roof -> finished', () => {
    const castle = getBuildingSilhouette('romans_castle');

    const dig = computeConstructionVisuals(castle, 0, 'digging', 0.4);
    expect(dig.stage).toBe('digging');
    expect(dig.revealFrac).toBe(0);
    expect(dig.groundPadAlpha).toBeGreaterThan(0.5);
    expect(dig.blueprintAlpha).toBeGreaterThan(0.1);
    expect(dig.scaffoldAlpha).toBe(0);

    const mats = computeConstructionVisuals(castle, 0, 'materials', 1.0);
    expect(mats.stage).toBe('materials');
    expect(mats.revealFrac).toBe(0);
    expect(mats.scaffoldAlpha).toBeGreaterThan(0);

    const checkpoints = [0.05, 0.25, 0.55, 0.78, 0.94, 1.0];
    const states = checkpoints.map((p) => computeConstructionVisuals(castle, p, 'building', 1.0));

    expect(states[0].stage).toBe('foundation');
    expect(states[1].stage).toBe('walls');
    expect(states[2].stage).toBe('walls');
    expect(states[3].stage).toBe('roof');
    expect(states[4].stage).toBe('finishing');

    expect(states[0].roofPhase).toBe(false);
    expect(states[3].roofPhase).toBe(true);

    for (let i = 1; i < states.length; i++) {
      expect(states[i].revealFrac).toBeGreaterThan(states[i - 1].revealFrac);
      expect(states[i].cropTopPx).toBeLessThanOrEqual(states[i - 1].cropTopPx);
      expect(states[i].buildLineRelY).toBeLessThanOrEqual(states[i - 1].buildLineRelY);
    }

    const done = states[states.length - 1];
    expect(done.revealFrac).toBe(1.0);
    expect(done.cropTopPx).toBe(0);
    expect(done.blueprintAlpha).toBe(0);
    expect(done.scaffoldAlpha).toBe(0);
    expect(done.groundPadAlpha).toBe(0);
    expect(done.builtTint).toBe(0xffffff);
  });
});
