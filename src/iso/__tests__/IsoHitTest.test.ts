import { BuildingType } from '../../economy/types';
import {
  buildingSpriteKey,
  getBuildingSilhouette,
} from '../BuildingSilhouettes';
import {
  hitTestIsoWorld,
  isPointInBuildingSilhouette,
  type IsoHitBuilding,
  type IsoHitUnit,
  type IsoHitVein,
} from '../IsoHitTest';
import { isoDepth, tileToIso } from '../IsoProjection';

function makeBuilding(
  index: number,
  tx: number,
  ty: number,
  kind: BuildingType,
  constructionProgress = 1.0,
  ownerId = 1,
): IsoHitBuilding {
  const pos = tileToIso(tx, ty, 0);
  return {
    index,
    worldX: pos.x,
    worldY: pos.y,
    zIndex: isoDepth(tx, ty, 21),
    ownerId,
    isHostile: ownerId !== 1,
    silhouette: getBuildingSilhouette(buildingSpriteKey(kind, 'romans')),
    constructionProgress,
  };
}

function makeUnit(
  id: number,
  tx: number,
  ty: number,
  ownerId = 1,
  zOverride?: number,
): IsoHitUnit {
  const pos = tileToIso(tx, ty, 0);
  return {
    id,
    worldX: pos.x,
    worldY: pos.y,
    zIndex: zOverride ?? isoDepth(tx, ty, 19),
    ownerId,
    isHostile: ownerId !== 1,
  };
}

describe('IsoHitTest — exact visual isometric picking', () => {
  test('clicking a settler standing directly beside or in front of a building selects the settler', () => {
    const castle = makeBuilding(0, 20, 20, BuildingType.Castle);
    // Slightly beside the south-west wall (u.x + u.y = 39.5, z = 3969 vs castle z = 4021)
    const unitBeside = makeUnit(7, 19.5, 20);
    // Directly in front of castle doorway (u.x + u.y = 41.2)
    const unitFront = makeUnit(8, 20.6, 20.6);

    const hitBeside = hitTestIsoWorld(
      { x: unitBeside.worldX, y: unitBeside.worldY - 10 },
      1.1,
      { units: [unitBeside], buildings: [castle], veins: [] },
    );
    expect(hitBeside).toEqual({
      kind: 'unit',
      id: 7,
      ownerId: 1,
      isHostile: false,
      zIndex: unitBeside.zIndex,
    });

    const hitFront = hitTestIsoWorld(
      { x: unitFront.worldX, y: unitFront.worldY - 10 },
      1.1,
      { units: [unitFront], buildings: [castle], veins: [] },
    );
    expect(hitFront?.kind).toBe('unit');
    if (hitFront?.kind === 'unit') {
      expect(hitFront.id).toBe(8);
    }
  });

  test('clicking a unit genuinely occluded behind a building roof selects the foreground building', () => {
    const frontTower = makeBuilding(3, 20, 20, BuildingType.GuardTower);
    // Behind north-west face: u.x + u.y = 38.6 -> z = 3879, +60 = 3939 < frontTower z = 4021
    const behindUnit = makeUnit(9, 19.3, 19.3);

    const hit = hitTestIsoWorld(
      { x: behindUnit.worldX, y: behindUnit.worldY - 10 },
      1.0,
      { units: [behindUnit], buildings: [frontTower], veins: [] },
    );
    expect(hit?.kind).toBe('building');
    if (hit?.kind === 'building') {
      expect(hit.index).toBe(3);
    }
  });

  test('clicking the overlapping roof selects the foreground building, not the one behind it', () => {
    const backHouse = makeBuilding(1, 19, 19, BuildingType.SmallResidence);
    const frontTower = makeBuilding(2, 20, 20, BuildingType.GuardTower);

    // Tall roof point of frontTower that also sits inside backHouse bounds
    const probe = { x: frontTower.worldX, y: frontTower.worldY - 56 };
    expect(isPointInBuildingSilhouette(probe, frontTower, 2)).toBe(true);
    expect(isPointInBuildingSilhouette(probe, backHouse, 2)).toBe(true);

    const hit = hitTestIsoWorld(probe, 1.0, {
      units: [],
      buildings: [backHouse, frontTower],
      veins: [],
    });
    expect(hit?.kind).toBe('building');
    if (hit?.kind === 'building') {
      expect(hit.index).toBe(2);
    }
  });

  test('clicking open ground 1.6 tiles away from a building returns null', () => {
    const house = makeBuilding(4, 20, 20, BuildingType.SmallResidence);
    const openGround = tileToIso(21.6, 20.0, 0);

    const hit = hitTestIsoWorld(openGround, 1.0, {
      units: [],
      buildings: [house],
      veins: [],
    });
    expect(hit).toBeNull();
  });

  test('constructing building hits excavation pad and rising walls but misses open ground beside it', () => {
    const site = makeBuilding(5, 20, 20, BuildingType.Sawmill, 0.25);
    expect(isPointInBuildingSilhouette({ x: site.worldX, y: site.worldY }, site, 2)).toBe(true);
    expect(isPointInBuildingSilhouette({ x: site.worldX, y: site.worldY - 2 }, site, 2)).toBe(true);
    expect(isPointInBuildingSilhouette({ x: site.worldX, y: site.worldY - 40 }, site, 2)).toBe(false);
  });

  test('clicking a mineral vein signpost selects the vein and touch slop helps small targets only', () => {
    const veinPos = tileToIso(15, 18, 0);
    const vein: IsoHitVein = {
      x: 15,
      y: 18,
      worldX: veinPos.x,
      worldY: veinPos.y,
      zIndex: isoDepth(15, 18, 12),
    };
    const hitDirect = hitTestIsoWorld({ x: veinPos.x, y: veinPos.y - 12 }, 1.0, {
      units: [],
      buildings: [],
      veins: [vein],
    });
    expect(hitDirect?.kind).toBe('vein');

    // Touch-slop fallback just outside the direct signpost rect
    const hitSlop = hitTestIsoWorld({ x: veinPos.x + 17, y: veinPos.y - 10 }, 1.0, {
      units: [],
      buildings: [],
      veins: [vein],
    });
    expect(hitSlop?.kind).toBe('vein');

    // Same small offset outside a building silhouette must NOT hit the building
    const house = makeBuilding(6, 30, 30, BuildingType.SmallResidence);
    const hitOutsideHouse = hitTestIsoWorld({ x: house.worldX + 60, y: house.worldY + 12 }, 1.0, {
      units: [],
      buildings: [house],
      veins: [],
    });
    expect(hitOutsideHouse).toBeNull();
  });

  test('clicking inside the painted Ancient Portal Gate hits portal_gate while open ground outside misses', () => {
    const pos = tileToIso(41, 41, 0);
    const portalGate = {
      x: 41,
      y: 41,
      worldX: pos.x,
      worldY: pos.y,
      zIndex: isoDepth(41, 41, 21),
    };

    // Directly inside the painted upper stone arch / pediment medallion
    const hitArch = hitTestIsoWorld({ x: pos.x, y: pos.y - 78 }, 1.0, {
      units: [],
      buildings: [],
      veins: [],
      portalGate,
    });
    expect(hitArch).toEqual({
      kind: 'portal_gate',
      x: 41,
      y: 41,
      zIndex: portalGate.zIndex,
    });

    // Outside the stone monument footprint returns null
    const missOutside = hitTestIsoWorld({ x: pos.x + 56, y: pos.y - 20 }, 1.0, {
      units: [],
      buildings: [],
      veins: [],
      portalGate,
    });
    expect(missOutside).toBeNull();
  });

  test('clicking a player border stone hits border_stone directly and with tight touch slop', () => {
    const pos = tileToIso(18.2, 22.4, 0);
    const stone = {
      x: 18,
      y: 22,
      wx: 18.2,
      wy: 22.4,
      ownerId: 1,
      worldX: pos.x,
      worldY: pos.y,
      zIndex: isoDepth(18.2, 22.4, 4),
    };

    const direct = hitTestIsoWorld({ x: pos.x, y: pos.y - 6 }, 1.0, {
      units: [],
      buildings: [],
      veins: [],
      borderStones: [stone],
    });
    expect(direct).toEqual({
      kind: 'border_stone',
      x: 18,
      y: 22,
      wx: 18.2,
      wy: 22.4,
      ownerId: 1,
      zIndex: stone.zIndex,
    });

    // Touch-slop fallback just outside direct ellipse
    const slop = hitTestIsoWorld({ x: pos.x + 15, y: pos.y - 6 }, 1.0, {
      units: [],
      buildings: [],
      veins: [],
      borderStones: [stone],
    });
    expect(slop?.kind).toBe('border_stone');

    // Farther away misses completely
    const miss = hitTestIsoWorld({ x: pos.x + 32, y: pos.y - 6 }, 1.0, {
      units: [],
      buildings: [],
      veins: [],
      borderStones: [stone],
    });
    expect(miss).toBeNull();
  });
});
