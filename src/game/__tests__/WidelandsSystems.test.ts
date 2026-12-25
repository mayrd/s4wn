import { AlertInbox } from '../AlertInbox';
import {
  scorePlacementTile,
  findBestPlacement,
  pickNextAIBuilding,
} from '../AIPlacementScorer';
import {
  evaluateTileCapability,
  isBuildingCompatibleWithTile,
  scanNearbyBuildSpots,
  getBuildingInfluenceRadius,
  hasOutdoorWorkArea,
  evaluateBuildingStatus,
} from '../BuildCapabilities';
import { isFieldJobBuilding } from '../WorkerActivity';
import { TRANSLATIONS } from '../../i18n/translations';
import { EconomyDistribution } from '../EconomyDistribution';
import { Economy } from '../Economy';
import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import { BuildingType, ResourceType, RESOURCE_COUNT } from '../../economy/types';

function makeFlatMap(w = 32, h = 32, owner = 1): GameMap {
  const map = new GameMap(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = map.get(x, y);
      if (t) {
        t.terrain = Terrain.Grass;
        t.elevation = 2;
        t.territory = owner;
      }
    }
  }
  return map;
}

describe('Widelands-inspired gameplay systems', () => {
  describe('AlertInbox', () => {
    it('deduplicates repeated alerts within cooldown and allows jump-to-location tracking', () => {
      const inbox = new AlertInbox(5);
      const a1 = inbox.push({
        category: 'warfare',
        title: 'Guard Tower under attack!',
        detail: 'HP 80/100',
        x: 14,
        y: 22,
        tick: 100,
        dedupeKey: 'atk:3',
      }, 150);
      expect(a1).not.toBeNull();
      expect(inbox.getUnreadCount()).toBe(1);

      // Duplicate within cooldown should be suppressed
      const dup = inbox.push({
        category: 'warfare',
        title: 'Guard Tower under attack!',
        detail: 'HP 70/100',
        x: 14,
        y: 22,
        tick: 180,
        dedupeKey: 'atk:3',
      }, 150);
      expect(dup).toBeNull();
      expect(inbox.getAlerts()).toHaveLength(1);

      // After cooldown expires, alert fires again and appears first (newest first)
      const a2 = inbox.push({
        category: 'warfare',
        title: 'Guard Tower under attack!',
        detail: 'HP 50/100',
        x: 14,
        y: 22,
        tick: 260,
        dedupeKey: 'atk:3',
      }, 150);
      expect(a2).not.toBeNull();
      expect(inbox.getAlerts()).toHaveLength(2);
      expect(inbox.getAlerts()[0].id).toBe(a2!.id);

      inbox.markRead(a2!.id);
      expect(inbox.getUnreadCount()).toBe(1);
      inbox.dismiss(a1!.id);
      expect(inbox.getAlerts()).toHaveLength(1);
    });
  });

  describe('EconomyDistribution Target Quantities & Economy auto-pause', () => {
    it('auto-pauses Player 1 production when output meets TargetQuantity and resumes below target', () => {
      const dist = new EconomyDistribution();
      dist.setTargetQuantity(ResourceType.Planks, 10);
      expect(dist.getTargetQuantity(ResourceType.Planks)).toBe(10);
      expect(dist.isTargetMet(ResourceType.Planks, 9)).toBe(false);
      expect(dist.isTargetMet(ResourceType.Planks, 10)).toBe(true);

      const eco = new Economy();
      eco.resources[ResourceType.Planks] = 10;
      eco.resources[ResourceType.Wood] = 20;
      eco.buildings.push({
        index: 1,
        kind: BuildingType.Sawmill,
        x: 10,
        y: 10,
        hp: 100,
        maxHp: 100,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(RESOURCE_COUNT).fill(5),
        outputBuffer: new Array(RESOURCE_COUNT).fill(0),
        assignedSettlers: [1],
        maxSettlers: 1,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
      });

      const isTargetMet = (r: ResourceType) => dist.isTargetMet(r, eco.getResource(r));
      for (let i = 0; i < 40; i++) eco.tick(1.0, undefined, undefined, isTargetMet);

      expect(eco.buildings[0].targetPaused).toBe(true);
      expect(eco.getResource(ResourceType.Planks)).toBe(10);

      // Spend planks so stock drops below target -> resumes automatically
      eco.removeResource(ResourceType.Planks, 4);
      eco.tick(1.0, undefined, undefined, isTargetMet);
      expect(eco.buildings[0].targetPaused).toBe(false);
    });
  });

  describe('AIPlacementScorer', () => {
    it('places Woodcutters near Forest tiles and GuardTowers forward toward the enemy base', () => {
      const map = makeFlatMap(32, 32, 2);
      // Paint a forest grove on the east side of the hub (16, 16)
      for (let y = 14; y <= 18; y++) {
        for (let x = 21; x <= 25; x++) {
          map.get(x, y)!.terrain = Terrain.Forest;
        }
      }

      const hub = { x: 16, y: 16 };
      const castle = { kind: BuildingType.Castle, x: 16, y: 16, hp: 500, ownerId: 2 };
      const wcSpot = findBestPlacement(map, [castle], BuildingType.Woodcutter, hub, 10, 2, { x: 4, y: 4 });
      expect(wcSpot).not.toBeNull();
      // Should choose the eastern side near the forest grove
      expect(wcSpot!.x).toBeGreaterThan(18);

      const towerSpot = findBestPlacement(map, [castle], BuildingType.GuardTower, hub, 10, 2, { x: 4, y: 4 });
      expect(towerSpot).not.toBeNull();
      // Should choose a forward spot closer to the enemy anchor (4, 4)
      expect(Math.hypot(towerSpot!.x - 4, towerSpot!.y - 4)).toBeLessThan(Math.hypot(16 - 4, 16 - 4));
    });

    it('rejects mines on grass and accepts mines on Mountain tiles', () => {
      const map = makeFlatMap(24, 24, 2);
      map.get(15, 12)!.terrain = Terrain.Mountain;
      map.get(15, 12)!.elevation = 5;
      const hub = { x: 10, y: 12 };
      expect(scorePlacementTile(map, [], BuildingType.IronOreMine, 12, 12, 2, hub)).toBe(-Infinity);
      expect(scorePlacementTile(map, [], BuildingType.IronOreMine, 15, 12, 2, hub)).toBeGreaterThan(0);
    });

    it('picks next building dynamically based on missing settlement roles', () => {
      expect(pickNextAIBuilding([{ kind: BuildingType.Castle, hp: 500 }], true)).toBe(BuildingType.Woodcutter);
      expect(
        pickNextAIBuilding(
          [
            { kind: BuildingType.Castle, hp: 500 },
            { kind: BuildingType.Woodcutter, hp: 100 },
            { kind: BuildingType.Sawmill, hp: 100 },
            { kind: BuildingType.GuardTower, hp: 150 },
            { kind: BuildingType.Barracks, hp: 200 },
            { kind: BuildingType.SmallResidence, hp: 100 },
            { kind: BuildingType.Farm, hp: 100 },
          ],
          true,
        ),
      ).toBe(BuildingType.IronOreMine);
    });
  });

  describe('BuildCapabilities (NodeCaps, Work-Area Radii & Building Status)', () => {
    it('classifies flat, mountain mine, and coastal harbor capabilities accurately', () => {
      const map = makeFlatMap(20, 20, 1);
      map.get(10, 10)!.terrain = Terrain.Mountain;
      map.get(5, 5)!.terrain = Terrain.Water;

      expect(evaluateTileCapability(map, [], 10, 10, 1)).toBe('mine');
      expect(evaluateTileCapability(map, [], 6, 5, 1)).toBe('harbor');
      expect(evaluateTileCapability(map, [], 15, 15, 1)).toBe('flat');

      expect(isBuildingCompatibleWithTile(BuildingType.CoalMine, map, [], 10, 10, 1)).toBe(true);
      expect(isBuildingCompatibleWithTile(BuildingType.CoalMine, map, [], 15, 15, 1)).toBe(false);
      expect(isBuildingCompatibleWithTile(BuildingType.LandingDock, map, [], 6, 5, 1)).toBe(true);
      expect(isBuildingCompatibleWithTile(BuildingType.LandingDock, map, [], 15, 15, 1)).toBe(false);

      const nearby = scanNearbyBuildSpots(map, [], BuildingType.Woodcutter, 15, 15, 5, 1, 16);
      expect(nearby.length).toBeGreaterThan(0);
      expect(getBuildingInfluenceRadius(BuildingType.Woodcutter)).toBe(9);
      expect(getBuildingInfluenceRadius(BuildingType.GuardTower)).toBe(10);
      expect(getBuildingInfluenceRadius(BuildingType.Waterworks)).toBe(7);
    });

    it('enables Work Area (Arbeitsbereich) only for outdoor-working buildings', () => {
      const outdoorBuildings = [
        BuildingType.Woodcutter,
        BuildingType.Forester,
        BuildingType.Stonecutter,
        BuildingType.Fisherman,
        BuildingType.Waterworks,
        BuildingType.Farm,
        BuildingType.TrojanFarm,
        BuildingType.AgaveFarm,
        BuildingType.MushroomFarm,
        BuildingType.Vineyard,
      ];
      for (const kind of outdoorBuildings) {
        expect(hasOutdoorWorkArea(kind)).toBe(true);
        expect(getBuildingInfluenceRadius(kind)).toBeGreaterThan(0);
      }

      const indoorOrNonGathering = [
        BuildingType.Castle,
        BuildingType.GuardTower,
        BuildingType.Fortress,
        BuildingType.Barracks,
        BuildingType.Healer,
        BuildingType.CoalMine,
        BuildingType.IronOreMine,
        BuildingType.GoldMine,
        BuildingType.SulfurMine,
        BuildingType.Mine,
        BuildingType.Sawmill,
        BuildingType.Mill,
        BuildingType.Bakery,
        BuildingType.Butcher,
        BuildingType.IronSmelter,
        BuildingType.GoldSmelter,
        BuildingType.Toolsmith,
        BuildingType.Weaponsmith,
        BuildingType.SmallResidence,
        BuildingType.MediumResidence,
        BuildingType.StorageYard,
      ];
      for (const kind of indoorOrNonGathering) {
        expect(hasOutdoorWorkArea(kind)).toBe(false);
      }

      // hasOutdoorWorkArea must stay strictly aligned with FIELD_JOBS (outdoor workers)
      for (const value of Object.values(BuildingType)) {
        if (typeof value === 'number') {
          expect(hasOutdoorWorkArea(value as BuildingType)).toBe(
            isFieldJobBuilding(value as BuildingType),
          );
        }
      }

      expect(TRANSLATIONS.de['m.sel.workFlag']).toBe('Arbeitsbereich');
      expect(TRANSLATIONS.en['m.sel.workFlag']).toBe('Work Area');
    });

    it('blocks all buildings on Forest tiles and keeps build-help icons world-locked while scrolling', async () => {
      const { scanBuildSpotsInBounds } = await import('../BuildCapabilities');
      const map = makeFlatMap(32, 32, 1);
      // Paint a forest grove and a mountain edge
      for (let y = 10; y <= 14; y++) {
        for (let x = 10; x <= 14; x++) {
          map.get(x, y)!.terrain = Terrain.Forest;
        }
      }
      map.get(20, 12)!.terrain = Terrain.Mountain;

      // Buildings (including Woodcutter, House, and Mine) cannot be placed directly on Forest tiles
      expect(evaluateTileCapability(map, [], 12, 12, 1, BuildingType.Woodcutter)).toBe('none');
      expect(isBuildingCompatibleWithTile(BuildingType.Woodcutter, map, [], 12, 12, 1)).toBe(false);
      expect(isBuildingCompatibleWithTile(BuildingType.SmallResidence, map, [], 12, 12, 1)).toBe(false);
      expect(isBuildingCompatibleWithTile(BuildingType.CoalMine, map, [], 12, 12, 1)).toBe(false);

      const eco = new Economy();
      eco.addResource(ResourceType.Planks, 40);
      eco.addResource(ResourceType.Stone, 40);
      expect(eco.tryPlaceBuilding(BuildingType.Woodcutter, 12, 12, map, 1)).toBeNull();
      // Grass right next to the forest IS buildable for a Woodcutter
      expect(isBuildingCompatibleWithTile(BuildingType.Woodcutter, map, [], 9, 12, 1)).toBe(true);
      expect(eco.tryPlaceBuilding(BuildingType.Woodcutter, 9, 12, map, 1)).not.toBeNull();

      // Scrolling the viewport by 1 tile (even -> odd bounds) must NEVER shift any overlapping build-help icon
      const viewA = scanBuildSpotsInBounds(map, [], BuildingType.SmallResidence, 4, 24, 4, 24, 1, 2);
      const viewB = scanBuildSpotsInBounds(map, [], BuildingType.SmallResidence, 5, 25, 5, 25, 1, 2);

      // No icon may ever appear on a Forest tile
      for (const s of [...viewA, ...viewB]) {
        expect(map.get(s.x, s.y)!.terrain).not.toBe(Terrain.Forest);
      }

      // Every icon inside the overlapping interior [6..22] × [6..22] must have IDENTICAL coordinates
      const interior = (arr: Array<{ x: number; y: number }>) =>
        arr
          .filter((s) => s.x >= 6 && s.x <= 22 && s.y >= 6 && s.y <= 22)
          .map((s) => `${s.x},${s.y}`)
          .sort();
      expect(interior(viewA).length).toBeGreaterThan(10);
      expect(interior(viewB)).toEqual(interior(viewA));

      // Also verify scanNearbyBuildSpots stays parity-locked when center shifts by 1 tile
      const nearEven = scanNearbyBuildSpots(map, [], BuildingType.SmallResidence, 16, 16, 10, 1, 80);
      const nearOdd = scanNearbyBuildSpots(map, [], BuildingType.SmallResidence, 17, 17, 10, 1, 80);
      const nearInterior = (arr: Array<{ x: number; y: number }>) =>
        arr
          .filter((s) => s.x >= 12 && s.x <= 20 && s.y >= 12 && s.y <= 20)
          .map((s) => `${s.x},${s.y}`)
          .sort();
      expect(nearInterior(nearOdd)).toEqual(nearInterior(nearEven));
    });

    it('classifies target_met, full, no_worker, and working building states', () => {
      const base = {
        kind: BuildingType.Sawmill,
        constructionProgress: 1.0,
        isActive: true,
        targetPaused: false,
        assignedSettlers: [1],
        inputBuffer: new Array(RESOURCE_COUNT).fill(2),
      };
      expect(evaluateBuildingStatus(base, 0)).toBe('working');
      expect(evaluateBuildingStatus(base, 8)).toBe('full');
      expect(evaluateBuildingStatus({ ...base, targetPaused: true }, 0)).toBe('target_met');
      expect(evaluateBuildingStatus({ ...base, assignedSettlers: [] }, 0)).toBe('no_worker');
      expect(evaluateBuildingStatus({ ...base, inputBuffer: new Array(RESOURCE_COUNT).fill(0) }, 0)).toBe('no_inputs');
    });

    it('enforces tighter isotropic spacing with walkable corridors between buildings & decorations', async () => {
      const {
        hasBuildingCorridorClearance,
        getMinBuildingCenterSpacing,
        hasDecorationBuildingClearance,
        getBuildingFootprintRadius,
        scanBuildSpotsInBounds,
      } = await import('../BuildCapabilities');
      const { Pathfinder } = await import('../Pathfinder');
      const map = makeFlatMap(30, 30, 1);
      const castle = { kind: BuildingType.Castle, x: 15, y: 15, hp: 500, ownerId: 1 };
      const buildings = [castle];

      expect(getMinBuildingCenterSpacing(BuildingType.Castle, BuildingType.Woodcutter)).toBeCloseTo(3.05, 5);
      expect(evaluateTileCapability(map, buildings, 17, 15, 1, BuildingType.Woodcutter)).toBe('none');
      expect(evaluateTileCapability(map, buildings, 17, 17, 1, BuildingType.Woodcutter)).toBe('none');
      expect(evaluateTileCapability(map, buildings, 18, 16, 1, BuildingType.Woodcutter)).toBe('flat');
      expect(hasBuildingCorridorClearance(20, 15, buildings, BuildingType.Woodcutter)).toBe(true);
      expect(hasDecorationBuildingClearance(17, 15, buildings)).toBe(false);
      expect(hasDecorationBuildingClearance(19, 15, buildings)).toBe(true);

      // Strictly isotropic 8-direction symmetry around a Sawmill at (15, 15)
      const sawmillCenter = [{ kind: BuildingType.Sawmill, x: 15, y: 15, hp: 150, ownerId: 1 }];
      const axisPass = [
        hasBuildingCorridorClearance(18, 15, sawmillCenter, BuildingType.Sawmill),
        hasBuildingCorridorClearance(12, 15, sawmillCenter, BuildingType.Sawmill),
        hasBuildingCorridorClearance(15, 18, sawmillCenter, BuildingType.Sawmill),
        hasBuildingCorridorClearance(15, 12, sawmillCenter, BuildingType.Sawmill),
      ];
      expect(axisPass).toEqual([true, true, true, true]);
      const diagSame = [
        hasBuildingCorridorClearance(17, 17, sawmillCenter, BuildingType.Sawmill),
        hasBuildingCorridorClearance(13, 17, sawmillCenter, BuildingType.Sawmill),
        hasBuildingCorridorClearance(17, 13, sawmillCenter, BuildingType.Sawmill),
        hasBuildingCorridorClearance(13, 13, sawmillCenter, BuildingType.Sawmill),
      ];
      expect(new Set(diagSame).size).toBe(1);

      // Tightly placed village cluster must always leave a walkable corridor for settlers
      const cluster = [
        { kind: BuildingType.SmallResidence, x: 10, y: 10, hp: 100, ownerId: 1 },
        { kind: BuildingType.SmallResidence, x: 13, y: 10, hp: 100, ownerId: 1 },
        { kind: BuildingType.Sawmill, x: 10, y: 13, hp: 120, ownerId: 1 },
        { kind: BuildingType.Sawmill, x: 13, y: 13, hp: 120, ownerId: 1 },
      ];
      expect(hasBuildingCorridorClearance(13, 10, [cluster[0]], BuildingType.SmallResidence)).toBe(true);
      expect(hasBuildingCorridorClearance(13, 13, [cluster[2]], BuildingType.Sawmill)).toBe(true);
      map.syncBuildingBlockers(cluster.map((b) => ({ x: b.x, y: b.y, hp: b.hp, radius: getBuildingFootprintRadius(b.kind) })));
      const northToSouth = Pathfinder.findPath(map, { x: 11, y: 8 }, { x: 11, y: 15 });
      expect(northToSouth).toBeDefined();
      expect(northToSouth!.getTiles().every((t) => !map.isBlockedByBuilding(t.x, t.y))).toBe(true);
      const westToEast = Pathfinder.findPath(map, { x: 8, y: 11 }, { x: 15, y: 11 });
      expect(westToEast).toBeDefined();
      expect(westToEast!.getTiles().every((t) => !map.isBlockedByBuilding(t.x, t.y))).toBe(true);

      // Uniform Bau-Raster: step=1 matches isBuildingCompatibleWithTile 1:1 on every tile
      const exactSpots = scanBuildSpotsInBounds(map, cluster, BuildingType.SmallResidence, 6, 18, 6, 18, 1, 1);
      const exactSet = new Set(exactSpots.map((s) => `${s.x},${s.y}`));
      for (let y = 6; y <= 18; y++) {
        for (let x = 6; x <= 18; x++) {
          const ok = isBuildingCompatibleWithTile(BuildingType.SmallResidence, map, cluster, x, y, 1);
          expect(exactSet.has(`${x},${y}`)).toBe(ok);
        }
      }

      // Uniform Bau-Raster: step=2 NEVER zigzags off-lattice (even next to forests, mountains, or buildings)
      map.get(17, 17)!.terrain = Terrain.Forest;
      map.get(18, 17)!.terrain = Terrain.Mountain;
      const latticeSpots = scanBuildSpotsInBounds(map, cluster, BuildingType.SmallResidence, 4, 24, 4, 24, 1, 2);
      expect(latticeSpots.length).toBeGreaterThan(20);
      for (const s of latticeSpots) {
        expect(s.x % 2).toBe(0);
        expect(s.y % 2).toBe(0);
      }

      const spot = findBestPlacement(map, buildings, BuildingType.Sawmill, { x: 15, y: 15 }, 14, 1);
      expect(spot).not.toBeNull();
      expect(hasBuildingCorridorClearance(spot!.x, spot!.y, buildings, BuildingType.Sawmill)).toBe(true);
    });

    it('allows mountain mines to be built tightly (2.0 tiles apart) while blocking overlaps and keeping non-mine corridors', async () => {
      const {
        hasBuildingCorridorClearance,
        getMinBuildingCenterSpacing,
        scanBuildSpotsInBounds,
      } = await import('../BuildCapabilities');

      expect(getMinBuildingCenterSpacing(BuildingType.CoalMine, BuildingType.IronOreMine)).toBeCloseTo(2.0, 5);
      expect(getMinBuildingCenterSpacing(BuildingType.Woodcutter, BuildingType.Woodcutter)).toBeCloseTo(2.3, 5);

      const map = makeFlatMap(28, 28, 1);
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          if (dx * dx + dy * dy <= 9) {
            map.get(12 + dx, 12 + dy)!.terrain = Terrain.Mountain;
          }
        }
      }

      const eco = new Economy();
      const coalMine = eco.tryPlaceBuilding(BuildingType.CoalMine, 11, 11, map, 1);
      expect(coalMine).not.toBeNull();

      // Overlapping 1-tile / diagonal neighbors remain blocked
      expect(isBuildingCompatibleWithTile(BuildingType.IronOreMine, map, eco.buildings, 12, 11, 1)).toBe(false);
      expect(eco.tryPlaceBuilding(BuildingType.IronOreMine, 12, 11, map, 1)).toBeNull();
      expect(isBuildingCompatibleWithTile(BuildingType.IronOreMine, map, eco.buildings, 12, 12, 1)).toBe(false);
      expect(eco.tryPlaceBuilding(BuildingType.IronOreMine, 12, 12, map, 1)).toBeNull();
      expect(isBuildingCompatibleWithTile(BuildingType.IronOreMine, map, eco.buildings, 12, 10, 1)).toBe(false);
      expect(eco.tryPlaceBuilding(BuildingType.IronOreMine, 12, 10, map, 1)).toBeNull();

      // Close 2.0-tile and (1,2) offsets allow 3 mines tightly on one small mountain
      expect(isBuildingCompatibleWithTile(BuildingType.IronOreMine, map, eco.buildings, 13, 11, 1)).toBe(true);
      const ironMine = eco.tryPlaceBuilding(BuildingType.IronOreMine, 13, 11, map, 1);
      expect(ironMine).not.toBeNull();

      expect(isBuildingCompatibleWithTile(BuildingType.GoldMine, map, eco.buildings, 12, 13, 1)).toBe(true);
      const goldMine = eco.tryPlaceBuilding(BuildingType.GoldMine, 12, 13, map, 1);
      expect(goldMine).not.toBeNull();

      // Diagonal (2,2) and (2,-2) clearances pass for mines against coalMine
      expect(hasBuildingCorridorClearance(13, 13, [coalMine!], BuildingType.GoldMine)).toBe(true);
      expect(hasBuildingCorridorClearance(13, 9, [coalMine!], BuildingType.GoldMine)).toBe(true);

      // Build-help still shows multiple valid IronOreMine spots on the radius-3 mountain after placing coalMine
      const remainingSpots = scanBuildSpotsInBounds(
        map,
        [coalMine!],
        BuildingType.IronOreMine,
        9,
        15,
        9,
        15,
        1,
        1,
      );
      expect(remainingSpots.length).toBeGreaterThanOrEqual(2);

      // Non-mine buildings still need wider corridor clearance next to a mine
      expect(hasBuildingCorridorClearance(13, 11, [coalMine!], BuildingType.Woodcutter)).toBe(false);
      expect(hasBuildingCorridorClearance(14, 11, [coalMine!], BuildingType.Woodcutter)).toBe(true);
    });

    it('ties Castle/Tower/Fortress faction banners and Castle status to garrison count', async () => {
      const { shouldDisplayGarrisonBanner } = await import('../BuildCapabilities');
      const castleEmpty = {
        kind: BuildingType.Castle,
        constructionProgress: 1.0,
        isActive: true,
        assignedSettlers: [],
        inputBuffer: [],
        garrisonUnitIds: [] as number[],
      };
      expect(shouldDisplayGarrisonBanner(castleEmpty)).toBe(false);
      expect(evaluateBuildingStatus(castleEmpty, 0)).toBe('no_garrison');

      const castleOccupied = { ...castleEmpty, garrisonUnitIds: [101] };
      expect(shouldDisplayGarrisonBanner(castleOccupied)).toBe(true);
      expect(evaluateBuildingStatus(castleOccupied, 0)).toBe('working');

      expect(
        shouldDisplayGarrisonBanner({
          kind: BuildingType.GuardTower,
          constructionProgress: 1.0,
          garrisonUnitIds: [],
        }),
      ).toBe(false);
      expect(
        shouldDisplayGarrisonBanner({
          kind: BuildingType.GuardTower,
          constructionProgress: 1.0,
          garrisonUnitIds: [7],
        }),
      ).toBe(true);
      expect(
        shouldDisplayGarrisonBanner({
          kind: BuildingType.Barracks,
          constructionProgress: 1.0,
          garrisonUnitIds: [],
        }),
      ).toBe(true);
    });
  });
});
