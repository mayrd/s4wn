import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { Unit } from '../Unit';
import { UnitManager } from '../UnitManager';
import { WorkerAI } from '../WorkerAI';
import { Terrain, UnitKind } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import {
  BUILDING_DOOR_ANCHORS,
  BuildingSpriteNation,
  computeBuildingProductionInfo,
  getBuildingWorkLayout,
  getForestTreeInfo,
  resolveDoorwayDropTile,
  tickWorkerActivity,
  WorkerVisualEvent,
} from '../WorkerActivity';
import { evaluateBuildingStatus } from '../BuildCapabilities';
import { tileToIso } from '../../iso/IsoProjection';

function createFlatGrassMap(size = 28): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tile = map.get(x, y);
      if (tile) {
        tile.terrain = Terrain.Grass;
        tile.territory = 1;
      }
    }
  }
  return map;
}

describe('Settlers-IV WorkerActivity woodcutter & workshop loops', () => {
  test('woodcutter opens door, exits with axe, chops nearest tree, carries wood front, enters door, and closes door from inside', () => {
    const map = createFlatGrassMap(24);
    for (let y = 8; y <= 14; y++) {
      for (let x = 14; x <= 18; x++) {
        map.setTerrain(x, y, Terrain.Forest);
      }
    }

    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);
    const hut = economy.tryPlaceBuilding(BuildingType.Woodcutter, 10, 10, map, 1)!;
    expect(hut).not.toBeNull();
    hut.constructionProgress = 1.0;
    hut.isActive = true;

    const unit = new Unit(1, UnitKind.Settler, 10, 11.2);
    unit.ownerId = 1;
    unit.assignTo(hut.index);
    hut.assignedSettlers.push(unit.id);

    const events: WorkerVisualEvent[] = [];
    let sawInsideLit = false;
    let sawOpeningOut = false;
    let sawExitingOpenDoor = false;
    let sawExitWithAxe = false;
    let sawChopping = false;
    let sawTreeFall = false;
    let sawCarryingWood = false;
    let sawWalkingToDoor = false;
    let sawEnteringOpenDoor = false;
    let sawClosingDoorIn = false;
    let sawDepositedAndRelit = false;

    for (let t = 0; t < 240; t++) {
      const goal = unit.path?.goal();
      if (goal) {
        const dx = goal.x - unit.x;
        const dy = goal.y - unit.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= 0.45) {
          unit.x = goal.x;
          unit.y = goal.y;
          unit.path = null;
        } else {
          unit.x += (dx / dist) * 0.45;
          unit.y += (dy / dist) * 0.45;
        }
      }

      tickWorkerActivity(unit, hut, economy, map, events, t);

      if (unit.workPhase === 'inside' && unit.isInsideBuilding && hut.workerInside) {
        sawInsideLit = true;
      }
      if (sawInsideLit && unit.workPhase === 'opening_door_out' && (hut.doorOpenProgress ?? 0) > 0) {
        sawOpeningOut = true;
      }
      if (sawOpeningOut && unit.workPhase === 'exiting_door' && !unit.isInsideBuilding && hut.doorOpenProgress === 1) {
        sawExitingOpenDoor = true;
      }
      if (
        sawExitingOpenDoor &&
        unit.workPhase === 'walking_to_site' &&
        !unit.isInsideBuilding &&
        !hut.workerInside &&
        unit.workTool === 'axe'
      ) {
        expect(hut.doorOpenProgress).toBe(0);
        sawExitWithAxe = true;
      }
      if (sawExitWithAxe && unit.workPhase === 'working' && unit.workTool === 'axe') {
        expect(hut.activelyProducing).toBe(true);
        sawChopping = true;
      }
      if (events.some((e) => e.type === 'tree_fall')) {
        sawTreeFall = true;
      }
      if (sawTreeFall && unit.carrying?.resource === ResourceType.Wood && unit.workPhase === 'returning') {
        sawCarryingWood = true;
      }
      if (sawCarryingWood && unit.workPhase === 'walking_to_door') {
        sawWalkingToDoor = true;
      }
      if (sawWalkingToDoor && unit.workPhase === 'entering_door' && hut.doorOpenProgress === 1) {
        sawEnteringOpenDoor = true;
      }
      if (sawEnteringOpenDoor && unit.workPhase === 'closing_door_in' && unit.isInsideBuilding) {
        sawClosingDoorIn = true;
      }
      if (
        sawClosingDoorIn &&
        unit.workPhase === 'inside' &&
        hut.workerInside &&
        hut.doorOpenProgress === 0 &&
        economy.logistics.getItems().some((i) => i.type === ResourceType.Wood)
      ) {
        sawDepositedAndRelit = true;
        break;
      }
    }

    expect(sawInsideLit).toBe(true);
    expect(sawOpeningOut).toBe(true);
    expect(sawExitingOpenDoor).toBe(true);
    expect(sawExitWithAxe).toBe(true);
    expect(sawChopping).toBe(true);
    expect(sawTreeFall).toBe(true);
    expect(sawCarryingWood).toBe(true);
    expect(sawWalkingToDoor).toBe(true);
    expect(sawEnteringOpenDoor).toBe(true);
    expect(sawClosingDoorIn).toBe(true);
    expect(sawDepositedAndRelit).toBe(true);
    expect(events.some((e) => e.type === 'work_chips' && e.kind === 'wood')).toBe(true);
    expect(events.some((e) => e.type === 'produce')).toBe(true);
  });

  test('sawmill worker opens door, fetches Wood, saws at saw bench, carries Planks out front, walks inside, and closes door without passive double-production', () => {
    const map = createFlatGrassMap(24);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);
    economy.addResource(ResourceType.Wood, 6);

    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 10, 10, map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;
    const initialInput = 4;
    sawmill.inputBuffer[ResourceType.Wood] = initialInput;

    const unit = new Unit(2, UnitKind.Settler, 9.9, 10.8);
    unit.ownerId = 1;
    unit.assignTo(sawmill.index);
    sawmill.assignedSettlers.push(unit.id);

    const planksBefore = economy.getResource(ResourceType.Planks);
    const events: WorkerVisualEvent[] = [];

    let sawInside = false;
    let sawOpenedOut = false;
    let sawExited = false;
    let sawFetchingInput = false;
    let sawCarriedWoodToSaw = false;
    let sawSawing = false;
    let sawCarryingPlanks = false;
    let sawDeposited = false;
    let sawEnteredAndClosed = false;

    for (let t = 0; t < 200; t++) {
      economy.tick(1.0);
      tickWorkerActivity(unit, sawmill, economy, map, events, t);

      if (unit.workPhase === 'inside' && unit.isInsideBuilding && sawmill.doorOpenProgress === 0) {
        sawInside = true;
      }
      if (sawInside && unit.workPhase === 'opening_door_out' && (sawmill.doorOpenProgress ?? 0) > 0) {
        sawOpenedOut = true;
      }
      if (sawOpenedOut && unit.workPhase === 'exiting_door' && !unit.isInsideBuilding) {
        sawExited = true;
      }
      if (sawExited && unit.workPhase === 'fetching_input') {
        sawFetchingInput = true;
      }
      if (
        sawFetchingInput &&
        unit.workPhase === 'walking_to_station' &&
        unit.carrying?.resource === ResourceType.Wood &&
        sawmill.inputBuffer[ResourceType.Wood] < initialInput
      ) {
        sawCarriedWoodToSaw = true;
      }
      if (
        sawCarriedWoodToSaw &&
        unit.workPhase === 'working' &&
        unit.workTool === 'saw' &&
        sawmill.activelyProducing === true
      ) {
        sawSawing = true;
      }
      if (
        sawSawing &&
        unit.workPhase === 'carrying_output' &&
        unit.carrying?.resource === ResourceType.Planks &&
        sawmill.activelyProducing === false
      ) {
        sawCarryingPlanks = true;
      }
      if (sawCarryingPlanks && economy.logistics.getItems().some((i) => i.type === ResourceType.Planks)) {
        sawDeposited = true;
      }
      if (sawDeposited && unit.workPhase === 'closing_door_in' && unit.isInsideBuilding) {
        // Wait for door to shut back to 0 and return inside
        sawEnteredAndClosed = true;
      }
      if (sawEnteredAndClosed && unit.workPhase === 'inside' && sawmill.doorOpenProgress === 0) {
        break;
      }
    }

    expect(sawInside).toBe(true);
    expect(sawOpenedOut).toBe(true);
    expect(sawExited).toBe(true);
    expect(sawFetchingInput).toBe(true);
    expect(sawCarriedWoodToSaw).toBe(true);
    expect(sawSawing).toBe(true);
    expect(sawCarryingPlanks).toBe(true);
    expect(sawDeposited).toBe(true);
    expect(sawEnteredAndClosed).toBe(true);
    expect(economy.getResource(ResourceType.Planks)).toBe(planksBefore + 1);
    expect(events.some((e) => e.type === 'work_chips' && e.kind === 'wood')).toBe(true);
    expect(events.some((e) => e.type === 'produce')).toBe(true);
  });

  test('indoor workshop (Mill) fetches Grain outside, carries it indoors through open door, grinds inside, exits with Flour, and closes door', () => {
    const map = createFlatGrassMap(24);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);
    economy.addResource(ResourceType.Grain, 10);

    const mill = economy.tryPlaceBuilding(BuildingType.Mill, 10, 10, map, 1)!;
    mill.constructionProgress = 1.0;
    mill.isActive = true;
    mill.inputBuffer[ResourceType.Grain] = 6;

    const unit = new Unit(3, UnitKind.Settler, 10, 10.8);
    unit.ownerId = 1;
    unit.assignTo(mill.index);
    mill.assignedSettlers.push(unit.id);

    const events: WorkerVisualEvent[] = [];
    let sawGrainToDoor = false;
    let sawIndoorGrinding = false;
    let sawExitedWithFlour = false;
    let sawDepositedAndClosed = false;

    for (let t = 0; t < 200; t++) {
      economy.tick(1.0);
      tickWorkerActivity(unit, mill, economy, map, events, t);

      if (
        unit.workPhase === 'walking_to_station' &&
        unit.workshopIndoorWork &&
        unit.carrying?.resource === ResourceType.Grain
      ) {
        sawGrainToDoor = true;
      }
      if (sawGrainToDoor && unit.workPhase === 'working' && unit.isInsideBuilding && mill.activelyProducing) {
        sawIndoorGrinding = true;
      }
      if (
        sawIndoorGrinding &&
        unit.workPhase === 'exiting_door' &&
        !unit.isInsideBuilding &&
        unit.carrying?.resource === ResourceType.Flour
      ) {
        sawExitedWithFlour = true;
      }
      if (
        sawExitedWithFlour &&
        unit.workPhase === 'inside' &&
        mill.doorOpenProgress === 0 &&
        economy.logistics.getItems().some((i) => i.type === ResourceType.Flour)
      ) {
        sawDepositedAndClosed = true;
        break;
      }
    }

    expect(sawGrainToDoor).toBe(true);
    expect(sawIndoorGrinding).toBe(true);
    expect(sawExitedWithFlour).toBe(true);
    expect(sawDepositedAndClosed).toBe(true);
  });

  test('outdoor Woodcutter and Stonecutter take longer per production cycle when forest/mountain is farther away', () => {
    const runWoodcutter = (forestX: number) => {
      const map = createFlatGrassMap(32);
      for (let y = 10; y <= 14; y++) {
        for (let x = forestX; x <= forestX + 3; x++) {
          map.setTerrain(x, y, Terrain.Forest);
        }
      }
      const eco = new Economy();
      eco.addResource(ResourceType.Planks, 20);
      eco.addResource(ResourceType.Stone, 20);
      eco.addResource(ResourceType.Tools, 2);
      const hut = eco.tryPlaceBuilding(BuildingType.Woodcutter, 6, 12, map, 1)!;
      hut.constructionProgress = 1.0;
      hut.isActive = true;
      const um = new UnitManager();
      const u = um.spawnUnit(UnitKind.Settler, 6, 12.8);
      u.ownerId = 1;
      const ai = new WorkerAI(eco, um, map);

      let firstTick = -1;
      for (let t = 0; t < 420; t++) {
        eco.tick(1.0);
        um.tick(map);
        ai.tick();
        if (firstTick < 0 && eco.logistics.getItems().some((i) => i.type === ResourceType.Wood)) {
          firstTick = t;
        }
      }
      return {
        firstTick,
        totalWood: eco.logistics.getItems().filter((i) => i.type === ResourceType.Wood).length,
      };
    };

    const runStonecutter = (rockX: number) => {
      const map = createFlatGrassMap(32);
      for (let y = 10; y <= 14; y++) {
        for (let x = rockX; x <= rockX + 3; x++) {
          map.setTerrain(x, y, Terrain.Mountain);
        }
      }
      const eco = new Economy();
      eco.addResource(ResourceType.Planks, 20);
      eco.addResource(ResourceType.Stone, 20);
      eco.addResource(ResourceType.Tools, 2);
      const quarry = eco.tryPlaceBuilding(BuildingType.Stonecutter, 6, 12, map, 1)!;
      quarry.constructionProgress = 1.0;
      quarry.isActive = true;
      const um = new UnitManager();
      const u = um.spawnUnit(UnitKind.Settler, 6, 12.8);
      u.ownerId = 1;
      const ai = new WorkerAI(eco, um, map);

      let firstTick = -1;
      for (let t = 0; t < 420; t++) {
        eco.tick(1.0);
        um.tick(map);
        ai.tick();
        if (firstTick < 0 && eco.logistics.getItems().some((i) => i.type === ResourceType.Stone)) {
          firstTick = t;
        }
      }
      return {
        firstTick,
        totalStone: eco.logistics.getItems().filter((i) => i.type === ResourceType.Stone).length,
      };
    };

    const nearWood = runWoodcutter(9);
    const farWood = runWoodcutter(16);
    expect(nearWood.firstTick).toBeGreaterThan(0);
    expect(farWood.firstTick).toBeGreaterThan(nearWood.firstTick);
    expect(nearWood.totalWood).toBeGreaterThan(farWood.totalWood);

    const nearStone = runStonecutter(9);
    const farStone = runStonecutter(16);
    expect(nearStone.firstTick).toBeGreaterThan(0);
    expect(farStone.firstTick).toBeGreaterThan(nearStone.firstTick);
    expect(nearStone.totalStone).toBeGreaterThan(farStone.totalStone);
  });

  test('computeBuildingProductionInfo reports input/output storage, active/idle/paused/full state, and ETA scaling', () => {
    const map = createFlatGrassMap(28);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 30);
    economy.addResource(ResourceType.Stone, 30);
    economy.addResource(ResourceType.Tools, 5);

    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 4, 4, map, 1)!;
    castle.constructionProgress = 1.0;
    expect(
      computeBuildingProductionInfo(castle, economy, map, [], 'working', 0.4),
    ).toBeNull();

    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 10, 10, map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;

    const unit = new Unit(10, UnitKind.Settler, 10, 10.6);
    unit.ownerId = 1;
    unit.assignTo(sawmill.index);
    unit.workPhase = 'inside';
    unit.workTimer = 0;
    sawmill.assignedSettlers.push(unit.id);

    // No wood in inputBuffer while idle inside -> stalled / no_inputs
    const noInputStatus = evaluateBuildingStatus(sawmill, 0, 8, 5);
    const stalledInfo = computeBuildingProductionInfo(sawmill, economy, map, [unit], noInputStatus, 0.4);
    expect(stalledInfo).not.toBeNull();
    expect(stalledInfo!.activityState).toBe('stalled');
    expect(stalledInfo!.status).toBe('no_inputs');
    expect(stalledInfo!.nextReadySeconds).toBeNull();
    expect(stalledInfo!.inputs[0]).toMatchObject({ resource: ResourceType.Wood, stored: 0, capacity: 2 });

    // Deliver 2 wood (1 plank cycle requirement) and advance until worker picks it up into working phase (inputBuffer drops to 0 mid-cycle)
    sawmill.inputBuffer[ResourceType.Wood] = 2;
    const events: WorkerVisualEvent[] = [];
    for (let t = 0; t < 40; t++) {
      tickWorkerActivity(unit, sawmill, economy, map, events, t);
      if ((unit.workPhase as string) === 'working') break;
    }
    expect(unit.workPhase).toBe('working');
    expect(sawmill.inputBuffer[ResourceType.Wood]).toBe(0);

    const rawMidStatus = evaluateBuildingStatus(sawmill, 0, 8, 5);
    const active1x = computeBuildingProductionInfo(sawmill, economy, map, [unit], rawMidStatus, 0.4);
    const active2x = computeBuildingProductionInfo(sawmill, economy, map, [unit], rawMidStatus, 0.2);
    expect(active1x!.activityState).toBe('producing');
    expect(active1x!.status).toBe('working');
    expect(active1x!.progress).toBeGreaterThan(0);
    expect(active1x!.nextReadySeconds!).toBeGreaterThan(0);
    expect(active2x!.nextReadySeconds!).toBeLessThan(active1x!.nextReadySeconds!);

    // Pause pauses telemetry immediately
    sawmill.isActive = false;
    const pausedInfo = computeBuildingProductionInfo(sawmill, economy, map, [unit], 'paused', 0.4);
    expect(pausedInfo!.activityState).toBe('paused');
    expect(pausedInfo!.nextReadySeconds).toBeNull();

    // Full output pile (8 planks) stops production when idle inside
    sawmill.isActive = true;
    unit.workPhase = 'inside';
    unit.pendingWorkshopInputs = null;
    unit.pendingWorkshopOutputs = null;
    for (let i = 0; i < 8; i++) {
      economy.logistics.spawnItem(ResourceType.Planks, sawmill.x + 0.3, sawmill.y + 0.9);
    }
    const fullInfo = computeBuildingProductionInfo(sawmill, economy, map, [unit], 'full', 0.4);
    expect(fullInfo!.activityState).toBe('stalled');
    expect(fullInfo!.status).toBe('full');
    expect(fullInfo!.outputs[0].stored).toBe(8);
    expect(fullInfo!.outputTotalStored).toBe(8);
    expect(fullInfo!.nextReadySeconds).toBeNull();

    // Woodcutter near vs far forest ETA + cleared forest idle
    const makeWoodcutterScenario = (forestX: number | null) => {
      const wMap = createFlatGrassMap(26);
      const wEcon = new Economy();
      wEcon.addResource(ResourceType.Planks, 30);
      wEcon.addResource(ResourceType.Stone, 30);
      if (forestX !== null) {
        wMap.get(forestX, 8)!.terrain = Terrain.Forest;
      }
      const wc = wEcon.tryPlaceBuilding(BuildingType.Woodcutter, 6, 8, wMap, 1)!;
      wc.constructionProgress = 1.0;
      wc.isActive = true;
      const lj = new Unit(20, UnitKind.Settler, 6, 8.6);
      lj.ownerId = 1;
      lj.assignTo(wc.index);
      lj.workPhase = 'inside';
      lj.workTimer = 0;
      wc.assignedSettlers.push(lj.id);
      return computeBuildingProductionInfo(wc, wEcon, wMap, [lj], 'working', 0.4)!;
    };

    const nearWc = makeWoodcutterScenario(8);
    const farWc = makeWoodcutterScenario(15);
    const emptyWc = makeWoodcutterScenario(null);
    expect(nearWc.activityState).toBe('producing');
    expect(farWc.activityState).toBe('producing');
    expect(farWc.nextReadySeconds!).toBeGreaterThan(nearWc.nextReadySeconds!);
    expect(emptyWc.activityState).toBe('idle');
    expect(emptyWc.progress).toBe(0);
    expect(emptyWc.nextReadySeconds).toBeNull();
  });

  test('all 15 worker buildings x 3 factions project doorThreshold directly onto doorPx and respect faction doorway sides & styles', () => {
    const nations: BuildingSpriteNation[] = ['romans', 'vikings', 'mayans'];
    const kinds: BuildingType[] = [
      BuildingType.Woodcutter,
      BuildingType.Forester,
      BuildingType.Sawmill,
      BuildingType.Stonecutter,
      BuildingType.Mine,
      BuildingType.Fisherman,
      BuildingType.Waterworks,
      BuildingType.Farm,
      BuildingType.Mill,
      BuildingType.Bakery,
      BuildingType.Brewery,
      BuildingType.Butcher,
      BuildingType.SheepRanch,
      BuildingType.Smelter,
      BuildingType.Toolsmith,
      BuildingType.Weaponsmith,
    ];

    expect(Object.keys(BUILDING_DOOR_ANCHORS.romans)).toHaveLength(16);
    expect(Object.keys(BUILDING_DOOR_ANCHORS.vikings)).toHaveLength(16);
    expect(Object.keys(BUILDING_DOOR_ANCHORS.mayans)).toHaveLength(16);

    for (const nation of nations) {
      for (const kind of kinds) {
        const layout = getBuildingWorkLayout(kind, nation);
        expect(layout.doorPx.w).toBeGreaterThanOrEqual(8);
        expect(layout.doorPx.h).toBeGreaterThanOrEqual(12);

        // World doorThreshold must project right back onto the calibrated texture doorway threshold
        const proj = tileToIso(layout.doorThreshold.dx, layout.doorThreshold.dy, 0);
        expect(Math.abs(proj.x - layout.doorPx.x)).toBeLessThanOrEqual(0.25);
        expect(Math.abs(proj.y - layout.doorPx.y)).toBeLessThanOrEqual(0.25);

        // doorFront must step downward and outward along the doorway wall normal
        const frontProj = tileToIso(layout.doorFront.dx, layout.doorFront.dy, 0);
        expect(frontProj.y).toBeGreaterThan(proj.y + 5);
        if (layout.doorPx.side === 'right') {
          expect(frontProj.x).toBeGreaterThan(proj.x + 5);
        } else {
          expect(frontProj.x).toBeLessThan(proj.x - 5);
        }
      }
    }

    // Faction-specific doorway faces match each faction's painted sprite architecture
    expect(getBuildingWorkLayout(BuildingType.Toolsmith, 'romans').doorPx.side).toBe('right');
    expect(getBuildingWorkLayout(BuildingType.Toolsmith, 'vikings').doorPx.side).toBe('right');
    expect(getBuildingWorkLayout(BuildingType.Toolsmith, 'mayans').doorPx.side).toBe('left');

    expect(getBuildingWorkLayout(BuildingType.Smelter, 'romans').doorPx.side).toBe('left');
    expect(getBuildingWorkLayout(BuildingType.Smelter, 'vikings').doorPx.side).toBe('right');
    expect(getBuildingWorkLayout(BuildingType.Smelter, 'mayans').doorPx.side).toBe('right');

    // Open-air wells omit hinged wooden doors; cave mines render archways without wooden door leaves
    for (const nation of nations) {
      expect(getBuildingWorkLayout(BuildingType.Waterworks, nation).doorPx.style).toBe('open');
      expect(getBuildingWorkLayout(BuildingType.Mine, nation).doorPx.style).toBe('arch');
    }

    // WorkerAI routes workers through their faction's calibrated doorway threshold
    const map = createFlatGrassMap(20);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);
    const smelter = economy.tryPlaceBuilding(BuildingType.Smelter, 10, 10, map, 1)!;
    smelter.constructionProgress = 1.0;
    smelter.isActive = true;
    smelter.inputBuffer[ResourceType.IronOre as number] = 2;
    smelter.inputBuffer[ResourceType.Coal as number] = 2;

    const um = new UnitManager();
    const worker = um.spawnUnit(UnitKind.Settler, 10, 10.6);
    worker.ownerId = 1;
    worker.assignTo(smelter.index);
    worker.isInsideBuilding = true;
    worker.workPhase = 'inside';
    worker.workTimer = 0;
    smelter.assignedSettlers.push(worker.id);

    const mayanSmelterDoor = getBuildingWorkLayout(BuildingType.Smelter, 'mayans');
    const ai = new WorkerAI(economy, um, map, (ownerId) => (ownerId === 1 ? 'mayans' : 'romans'));
    let exitedAtMayanDoor = false;
    for (let t = 0; t < 12; t++) {
      ai.tick();
      if ((worker.workPhase as string) === 'exiting_door') {
        expect(Math.abs(worker.x - (smelter.x + mayanSmelterDoor.doorThreshold.dx))).toBeLessThan(0.25);
        expect(Math.abs(worker.y - (smelter.y + mayanSmelterDoor.doorThreshold.dy))).toBeLessThan(0.25);
        exitedAtMayanDoor = true;
        break;
      }
    }
    expect(exitedAtMayanDoor).toBe(true);
  });

  test('woodcutter skips tree-less forest tiles, chops directly beside rendered trunk, emits fallDir, and releases log mid-crouch beside dropTile', () => {
    const map = createFlatGrassMap(24);

    // Find a tree-less Forest tile closer to hut (10,10) and a tree-bearing tile slightly farther
    let bareX = -1;
    let bareY = -1;
    let treeX = -1;
    let treeY = -1;
    for (let x = 12; x <= 18; x++) {
      const y = 10;
      const info = getForestTreeInfo(x, y);
      if (!info && bareX < 0 && x <= 14) {
        bareX = x;
        bareY = y;
      } else if (info && bareX >= 0 && x > bareX && treeX < 0) {
        treeX = x;
        treeY = y;
      }
    }
    expect(bareX).toBeGreaterThan(0);
    expect(treeX).toBeGreaterThan(bareX);
    map.setTerrain(bareX, bareY, Terrain.Forest);
    map.setTerrain(treeX, treeY, Terrain.Forest);
    const treeInfo = getForestTreeInfo(treeX, treeY)!;
    expect(treeInfo).not.toBeNull();

    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);
    const hut = economy.tryPlaceBuilding(BuildingType.Woodcutter, 10, 10, map, 1)!;
    hut.constructionProgress = 1.0;
    hut.isActive = true;
    const dropTile = resolveDoorwayDropTile(map, hut.x, hut.y);

    const um = new UnitManager();
    const unit = um.spawnUnit(UnitKind.Settler, 10, 11.2);
    unit.ownerId = 1;
    unit.assignTo(hut.index);
    hut.assignedSettlers.push(unit.id);

    const events: WorkerVisualEvent[] = [];
    let checkedChopAlignment = false;
    let sawFirstDepositTick = false;
    let groundLogsOnFirstDepositTick = -1;
    let sawMidCrouchRelease = false;

    for (let t = 0; t < 280; t++) {
      um.tick(map);
      tickWorkerActivity(unit, hut, economy, map, events, t);

      if (unit.workPhase === 'working' && !checkedChopAlignment) {
        checkedChopAlignment = true;
        // Must have skipped the closer bare forest tile and walked directly beside the rendered trunk
        expect(Math.hypot(unit.x - treeInfo.trunkX, unit.y - treeInfo.trunkY)).toBeLessThanOrEqual(0.35);
        const unitIso = tileToIso(unit.x, unit.y);
        const trunkIso = tileToIso(treeInfo.trunkX, treeInfo.trunkY);
        expect(Math.abs(unitIso.x - trunkIso.x)).toBeLessThanOrEqual(12);
      }

      if (unit.workPhase === 'depositing' && !sawFirstDepositTick) {
        sawFirstDepositTick = true;
        expect(Math.hypot(unit.x - dropTile.x, unit.y - dropTile.y)).toBeLessThanOrEqual(0.30);
        expect(unit.actionCue).toBe('put_down');
        // Before reaching mid-crouch, the ground log must not spawn simultaneously with the carried log
        groundLogsOnFirstDepositTick = economy.logistics.getItems().filter((i) => i.type === ResourceType.Wood).length;
      }

      if (sawFirstDepositTick && unit.workPhase === 'depositing' && unit.carrying === null) {
        const logs = economy.logistics.getItems().filter((i) => i.type === ResourceType.Wood);
        if (logs.length === 1) {
          sawMidCrouchRelease = true;
          expect(logs[0].x).toBe(dropTile.x);
          expect(logs[0].y).toBe(dropTile.y);
          break;
        }
      }
    }

    expect(checkedChopAlignment).toBe(true);
    expect(sawFirstDepositTick).toBe(true);
    expect(groundLogsOnFirstDepositTick).toBe(0);
    expect(sawMidCrouchRelease).toBe(true);

    const fallEv = events.find((e) => e.type === 'tree_fall');
    expect(fallEv).toBeDefined();
    expect(fallEv!.x).toBeCloseTo(treeInfo.trunkX, 4);
    expect(fallEv!.y).toBeCloseTo(treeInfo.trunkY, 4);
    expect(fallEv!.fallDir === 1 || fallEv!.fallDir === -1).toBe(true);
  });

  test.each<BuildingSpriteNation>(['romans', 'vikings', 'mayans'])(
    '%s forester plants multiple saplings and returns cleanly through its door without getting stuck',
    (nation) => {
      const map = createFlatGrassMap(28);
      const economy = new Economy();
      economy.addResource(ResourceType.Planks, 20);
      economy.addResource(ResourceType.Stone, 20);
      const hut = economy.tryPlaceBuilding(BuildingType.Forester, 12, 12, map, 1)!;
      expect(hut).not.toBeNull();
      hut.constructionProgress = 1.0;
      hut.isActive = true;

      const um = new UnitManager();
      const unit = um.spawnUnit(UnitKind.Settler, 13, 13);
      unit.ownerId = 1;
      unit.assignTo(hut.index);
      hut.assignedSettlers.push(unit.id);

      const events: WorkerVisualEvent[] = [];
      let plantedEvents = 0;
      let returnedInsideAfterPlant = 0;
      let sawPlantBeforeInside = false;
      let consecutiveReturningTicks = 0;
      let maxReturningTicks = 0;

      for (let t = 0; t < 720; t++) {
        um.tick(map);
        const beforeCount = events.length;
        tickWorkerActivity(unit, hut, economy, map, events, t, nation);
        for (let i = beforeCount; i < events.length; i++) {
          if (events[i].type === 'tree_plant') {
            plantedEvents++;
            sawPlantBeforeInside = true;
          }
        }
        if (unit.workPhase === 'returning') {
          consecutiveReturningTicks++;
          if (consecutiveReturningTicks > maxReturningTicks) {
            maxReturningTicks = consecutiveReturningTicks;
          }
        } else {
          consecutiveReturningTicks = 0;
        }
        if (sawPlantBeforeInside && unit.workPhase === 'inside' && unit.isInsideBuilding) {
          returnedInsideAfterPlant++;
          sawPlantBeforeInside = false;
        }
        if (plantedEvents >= 2 && returnedInsideAfterPlant >= 2) {
          break;
        }
      }

      expect(plantedEvents).toBeGreaterThanOrEqual(2);
      expect(returnedInsideAfterPlant).toBeGreaterThanOrEqual(2);
      expect(maxReturningTicks).toBeLessThan(120);
    },
  );

  test('cramped forester surrounded on three sides still completes multiple planting and return cycles', () => {
    const map = createFlatGrassMap(28);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);
    const hut = economy.tryPlaceBuilding(BuildingType.Forester, 12, 12, map, 1)!;
    expect(hut).not.toBeNull();
    hut.constructionProgress = 1.0;
    hut.isActive = true;

    // Block N, E, and W around the Forester so return pathing must choose an offset door tile.
    map.setTerrain(12, 11, Terrain.Water);
    map.setTerrain(13, 12, Terrain.Water);
    map.setTerrain(11, 12, Terrain.Water);

    const um = new UnitManager();
    const unit = um.spawnUnit(UnitKind.Settler, 12, 13);
    unit.ownerId = 1;
    unit.assignTo(hut.index);
    hut.assignedSettlers.push(unit.id);

    const events: WorkerVisualEvent[] = [];
    let plantedEvents = 0;
    let returnedInsideAfterPlant = 0;
    let sawPlantBeforeInside = false;

    for (let t = 0; t < 720; t++) {
      um.tick(map);
      const beforeCount = events.length;
      tickWorkerActivity(unit, hut, economy, map, events, t, 'romans');
      for (let i = beforeCount; i < events.length; i++) {
        if (events[i].type === 'tree_plant') {
          plantedEvents++;
          sawPlantBeforeInside = true;
        }
      }
      if (sawPlantBeforeInside && unit.workPhase === 'inside' && unit.isInsideBuilding) {
        returnedInsideAfterPlant++;
        sawPlantBeforeInside = false;
      }
      if (plantedEvents >= 2 && returnedInsideAfterPlant >= 2) {
        break;
      }
    }

    expect(plantedEvents).toBeGreaterThanOrEqual(2);
    expect(returnedInsideAfterPlant).toBeGreaterThanOrEqual(2);
  });
});
