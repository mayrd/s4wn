import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { Unit } from '../Unit';
import { Terrain, UnitKind } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import { tickWorkerActivity, WorkerVisualEvent } from '../WorkerActivity';
import {
  MEADOW_BOULDER_AMOUNT,
  MOUNTAIN_BOULDER_AMOUNT,
  STUMP_DECAY_TICKS,
  TREE_GROWING_TICKS,
  TREE_MATURE_TICKS,
  TREE_YOUNG_TICKS,
  getNaturalForestTreeKind,
  getStoneDepositVisual,
  getTreeVisualScale,
  isNaturalMountainBoulder,
} from '../WorldResources';

function makeFlatGrassMap(size = 24): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tile = map.get(x, y)!;
      tile.terrain = Terrain.Grass;
      tile.elevation = 0;
      tile.territory = 1;
    }
  }
  return map;
}

function advanceUnitWalk(unit: Unit, step = 0.5): void {
  const goal = unit.path?.goal();
  if (!goal) return;
  const dx = goal.x - unit.x;
  const dy = goal.y - unit.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= step) {
    unit.x = goal.x;
    unit.y = goal.y;
    unit.path = null;
  } else {
    unit.x += (dx / dist) * step;
    unit.y += (dy / dist) * step;
  }
}

describe('WorldResources — real tree felling, planting, growth & shrinking stone boulders', () => {
  test('woodcutter fells mature tree into stump (no fake tree_plant), refuses to re-chop stump, and decays stump to buildable Grass', () => {
    const map = makeFlatGrassMap(20);
    // Find one Forest tile near hut (10,10) that hosts a natural tree
    let tx = -1;
    let ty = 10;
    for (let x = 12; x <= 16; x++) {
      if (getNaturalForestTreeKind(x, ty)) {
        tx = x;
        break;
      }
    }
    expect(tx).toBeGreaterThan(0);
    map.setTerrain(tx, ty, Terrain.Forest);
    expect(map.isBuildable(tx, ty)).toBe(false);

    const eco = new Economy();
    eco.addResource(ResourceType.Planks, 20);
    eco.addResource(ResourceType.Stone, 20);
    const hut = eco.tryPlaceBuilding(BuildingType.Woodcutter, 10, 10, map, 1)!;
    hut.constructionProgress = 1.0;
    hut.isActive = true;

    const unit = new Unit(1, UnitKind.Settler, 10, 11.2);
    unit.ownerId = 1;
    unit.assignTo(hut.index);
    hut.assignedSettlers.push(unit.id);

    const events: WorkerVisualEvent[] = [];
    for (let t = 0; t < 200; t++) {
      advanceUnitWalk(unit);
      tickWorkerActivity(unit, hut, eco, map, events, t);
      if (events.some((e) => e.type === 'tree_fall')) break;
    }

    expect(events.some((e) => e.type === 'tree_fall' && e.treeKind !== undefined)).toBe(true);
    expect(events.some((e) => e.type === 'tree_plant')).toBe(false);

    const stump = map.worldResources.getTreeAt(map, tx, ty);
    expect(stump?.stage).toBe('stump');
    expect(getTreeVisualScale(stump!)).toBeLessThan(1.0);
    expect(map.isBuildable(tx, ty)).toBe(false);
    // Second fell attempt on stump must fail cleanly
    expect(map.worldResources.fellTree(map, tx, ty)).toBeNull();

    // Advance worker past deposit/return — with only a stump left, Woodcutter must stay inside idle
    for (let t = 0; t < 60; t++) {
      advanceUnitWalk(unit);
      tickWorkerActivity(unit, hut, eco, map, events, 200 + t);
    }
    expect(events.filter((e) => e.type === 'tree_fall')).toHaveLength(1);

    // Decay the stump completely -> clears Forest to buildable Grass
    for (let i = 0; i < STUMP_DECAY_TICKS; i++) {
      map.worldResources.tick(map);
    }
    expect(map.worldResources.getTreeAt(map, tx, ty)).toBeNull();
    expect(map.get(tx, ty)!.terrain).toBe(Terrain.Grass);
    expect(map.isBuildable(tx, ty)).toBe(true);
  });

  test('forester plants persistent sapling avoiding obstacles, sapling grows monotonically to mature Forest, and only matures can be felled', () => {
    const map = makeFlatGrassMap(22);
    const eco = new Economy();
    eco.addResource(ResourceType.Planks, 30);
    eco.addResource(ResourceType.Stone, 30);

    const forester = eco.tryPlaceBuilding(BuildingType.Forester, 10, 10, map, 1)!;
    forester.constructionProgress = 1.0;
    forester.isActive = true;
    const stoneX = 12;
    const stoneY = 10;
    map.worldResources.placeStoneDeposit(stoneX, stoneY, MEADOW_BOULDER_AMOUNT, 'rock_0');
    map.syncBuildingBlockers([{ x: forester.x, y: forester.y, hp: forester.hp, radius: 1 }]);

    expect(map.worldResources.canPlantSapling(map, forester.x, forester.y, 1)).toBe(false);
    expect(map.worldResources.canPlantSapling(map, forester.x + 1, forester.y, 1)).toBe(false); // blocked/eaves
    expect(map.worldResources.canPlantSapling(map, stoneX, stoneY, 1)).toBe(false);

    const unit = new Unit(2, UnitKind.Settler, 10, 11.2);
    unit.ownerId = 1;
    unit.assignTo(forester.index);
    forester.assignedSettlers.push(unit.id);

    const events: WorkerVisualEvent[] = [];
    for (let t = 0; t < 180; t++) {
      advanceUnitWalk(unit);
      tickWorkerActivity(unit, forester, eco, map, events, t);
      if (events.some((e) => e.type === 'tree_plant')) break;
    }

    expect(events.some((e) => e.type === 'tree_plant')).toBe(true);
    let plantedPos: { x: number; y: number } | null = null;
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const tr = map.worldResources.getTreeAt(map, x, y);
        if (tr && tr.stage === 'sapling') {
          plantedPos = { x, y };
          break;
        }
      }
      if (plantedPos) break;
    }
    expect(plantedPos).not.toBeNull();
    const { x: px, y: py } = plantedPos!;
    expect(map.isBuildable(px, py)).toBe(false);
    // Cannot fell immature sapling
    expect(map.worldResources.fellTree(map, px, py)).toBeNull();

    // Verify growth stage progression & monotonically increasing canopy scale within each phase
    for (let i = 0; i < TREE_YOUNG_TICKS; i++) map.worldResources.tick(map);
    const young = map.worldResources.getTreeAt(map, px, py)!;
    expect(young.stage).toBe('young');
    expect(map.worldResources.fellTree(map, px, py)).toBeNull();
    const youngScale = getTreeVisualScale(young);

    for (let i = 0; i < TREE_GROWING_TICKS - TREE_YOUNG_TICKS; i++) map.worldResources.tick(map);
    const growing = map.worldResources.getTreeAt(map, px, py)!;
    expect(growing.stage).toBe('growing');
    const growingScale = getTreeVisualScale(growing);
    expect(growingScale).toBeGreaterThan(youngScale);
    expect(map.worldResources.fellTree(map, px, py)).toBeNull();

    for (let i = 0; i < TREE_MATURE_TICKS - TREE_GROWING_TICKS; i++) map.worldResources.tick(map);
    const mature = map.worldResources.getTreeAt(map, px, py)!;
    expect(mature.stage).toBe('mature');
    expect(getTreeVisualScale(mature)).toBeGreaterThan(growingScale);
    expect(map.get(px, py)!.terrain).toBe(Terrain.Forest);

    // Now the mature planted tree can be felled!
    expect(map.worldResources.fellTree(map, px, py)).not.toBeNull();
    expect(map.worldResources.getTreeAt(map, px, py)?.stage).toBe('stump');
  });

  test('stonecutter quarries meadow & mountain boulders step-by-step, shrinking visuals until depleted and buildable', () => {
    const map = makeFlatGrassMap(22);
    const bx = 13;
    const by = 10;
    map.worldResources.placeStoneDeposit(bx, by, MEADOW_BOULDER_AMOUNT, 'rock_1');
    expect(map.isBuildable(bx, by)).toBe(false);

    const visualAreas: number[] = [];
    const seenKeys = new Set<string>();
    for (let rem = MEADOW_BOULDER_AMOUNT; rem >= 1; rem--) {
      const dep = map.worldResources.getStoneAt(map, bx, by)!;
      expect(dep.remaining).toBe(rem);
      const vis = getStoneDepositVisual(dep)!;
      expect(vis).not.toBeNull();
      seenKeys.add(vis.spriteKey);
      visualAreas.push(vis.scaleX * vis.scaleY);

      const q = map.worldResources.quarryStone(map, bx, by, 1)!;
      expect(q.extracted).toBe(1);
      expect(q.remaining).toBe(rem - 1);
      expect(q.depleted).toBe(rem - 1 === 0);
    }

    // Visual footprint must shrink monotonically and transition rock_1 -> rock_0 -> mossy_stones
    for (let i = 1; i < visualAreas.length; i++) {
      expect(visualAreas[i]).toBeLessThan(visualAreas[i - 1]);
    }
    expect(seenKeys.has('rock_1')).toBe(true);
    expect(seenKeys.has('rock_0')).toBe(true);
    expect(seenKeys.has('mossy_stones')).toBe(true);
    expect(map.worldResources.getStoneAt(map, bx, by)).toBeNull();
    expect(getStoneDepositVisual({ x: bx, y: by, variant: 'rock_1', remaining: 0, maxAmount: 6 })).toBeNull();
    expect(map.isBuildable(bx, by)).toBe(true);

    // Stonecutter hut actively quarries a 2-unit meadow deposit to 0 and then stops harvesting
    const qx = 12;
    const qy = 10;
    map.worldResources.placeStoneDeposit(qx, qy, 2, 'rock_0');

    const eco = new Economy();
    eco.addResource(ResourceType.Planks, 20);
    eco.addResource(ResourceType.Stone, 20);
    const hut = eco.tryPlaceBuilding(BuildingType.Stonecutter, 10, 10, map, 1)!;
    hut.constructionProgress = 1.0;
    hut.isActive = true;

    const stoneBefore = eco.getResource(ResourceType.Stone);
    const mason = new Unit(3, UnitKind.Settler, 10, 11.2);
    mason.ownerId = 1;
    mason.assignTo(hut.index);
    hut.assignedSettlers.push(mason.id);

    const events: WorkerVisualEvent[] = [];
    for (let t = 0; t < 450; t++) {
      advanceUnitWalk(mason);
      tickWorkerActivity(mason, hut, eco, map, events, t);
    }

    expect(map.worldResources.getStoneAt(map, qx, qy)).toBeNull();
    expect(eco.getResource(ResourceType.Stone) - stoneBefore).toBe(2);
    expect(map.isBuildable(qx, qy)).toBe(true);

    // Mountain rim natural boulder check: finite MOUNTAIN_BOULDER_AMOUNT & never blocks mine placement
    let mx = -1;
    const my = 16;
    for (let x = 2; x <= 18; x++) {
      if (isNaturalMountainBoulder(x, my)) {
        mx = x;
        break;
      }
    }
    expect(mx).toBeGreaterThan(0);
    map.setTerrain(mx, my, Terrain.Mountain);
    expect(map.worldResources.getStoneAt(map, mx, my)?.remaining).toBe(MOUNTAIN_BOULDER_AMOUNT);
    expect(map.isBuildable(mx, my)).toBe(true);
  });

  test('concurrent workers cannot double-fell the same tree or double-quarry the last stone', () => {
    const map = makeFlatGrassMap(16);
    let tx = -1;
    for (let x = 2; x <= 12; x++) {
      if (getNaturalForestTreeKind(x, 8)) {
        tx = x;
        break;
      }
    }
    map.setTerrain(tx, 8, Terrain.Forest);
    expect(map.worldResources.fellTree(map, tx, 8)).not.toBeNull();
    expect(map.worldResources.fellTree(map, tx, 8)).toBeNull();

    map.worldResources.placeStoneDeposit(5, 5, 1, 'rock_0');
    const first = map.worldResources.quarryStone(map, 5, 5, 1);
    const second = map.worldResources.quarryStone(map, 5, 5, 1);
    expect(first).toEqual({ extracted: 1, remaining: 0, maxAmount: 1, depleted: true });
    expect(second).toBeNull();
  });

  test('Map JSON save/load preserves saplings, stumps, cleared forest, partial/depleted stones, and handles legacy saves', () => {
    const map = makeFlatGrassMap(16);
    let fx = -1;
    for (let x = 2; x <= 10; x++) {
      if (getNaturalForestTreeKind(x, 4)) {
        fx = x;
        break;
      }
    }
    let mx = -1;
    for (let x = 2; x <= 10; x++) {
      if (isNaturalMountainBoulder(x, 12)) {
        mx = x;
        break;
      }
    }
    map.setTerrain(fx, 4, Terrain.Forest);
    map.setTerrain(mx, 12, Terrain.Mountain);

    const sap = map.worldResources.plantSapling(map, 7, 7, 1)!;
    expect(sap).not.toBeNull();
    for (let i = 0; i < 60; i++) map.worldResources.tick(map); // young tree (growthTicks=60)
    map.worldResources.fellTree(map, fx, 4); // active stump (stumpTicks=45)

    map.worldResources.placeStoneDeposit(9, 5, 6, 'rock_1');
    map.worldResources.quarryStone(map, 9, 5, 2); // remaining=4
    map.worldResources.quarryStone(map, mx, 12, MOUNTAIN_BOULDER_AMOUNT); // depleted mountain boulder

    const saved = map.toJSON();
    const restored = GameMap.fromJSON(saved);

    expect(restored.worldResources.getTreeAt(restored, fx, 4)?.stage).toBe('stump');
    const rTree = restored.worldResources.getTreeAt(restored, 7, 7)!;
    expect(rTree.stage).toBe('young');
    expect(rTree.growthTicks).toBe(60);
    expect(restored.worldResources.getStoneAt(restored, 9, 5)?.remaining).toBe(4);
    expect(restored.worldResources.getStoneAt(restored, mx, 12)).toBeNull();

    // Legacy JSON without worldResources loads cleanly without crashing
    const legacy = { ...saved } as Record<string, unknown>;
    delete legacy.worldResources;
    const legacyRestored = GameMap.fromJSON(legacy);
    expect(legacyRestored.worldResources.getTreeAt(legacyRestored, fx, 4)?.stage).toBe('mature');
  });
});
