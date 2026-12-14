import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { Unit } from '../Unit';
import { UnitManager } from '../UnitManager';
import { WorkerAI } from '../WorkerAI';
import { Terrain, UnitKind } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import { tickWorkerActivity, WorkerVisualEvent } from '../WorkerActivity';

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
});
