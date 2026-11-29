import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { Unit } from '../Unit';
import { Terrain, UnitKind } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import { tickWorkerActivity, WorkerVisualEvent } from '../WorkerActivity';

describe('Settlers-IV WorkerActivity woodcutter loop', () => {
  test('cycles inside (window light ON) -> door open -> walk with axe -> chop & tree fall -> carry wood -> deposit on front stock -> re-enter', () => {
    const map = new GameMap(24, 24);
    // Clear grass + nearby forest patch east of the woodcutter hut
    for (let y = 0; y < 24; y++) {
      for (let x = 0; x < 24; x++) {
        const tile = map.get(x, y);
        if (tile) {
          tile.terrain = x >= 14 && x <= 18 && y >= 8 && y <= 14 ? Terrain.Forest : Terrain.Grass;
          tile.territory = 1;
        }
      }
    }

    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);
    const hut = economy.tryPlaceBuilding(BuildingType.Woodcutter, 10, 10, map, 1);
    expect(hut).not.toBeNull();
    hut!.constructionProgress = 1.0;
    hut!.isActive = true;

    const unit = new Unit(1, UnitKind.Settler, 10, 11.2);
    unit.ownerId = 1;
    unit.assignTo(hut!.index);
    hut!.assignedSettlers.push(unit.id);

    const events: WorkerVisualEvent[] = [];
    let sawInsideLit = false;
    let sawExitWithAxe = false;
    let sawChopping = false;
    let sawTreeFall = false;
    let sawCarryingWood = false;
    let sawDepositedAndRelit = false;

    for (let t = 0; t < 240; t++) {
      // Simulate movement toward current path goal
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

      tickWorkerActivity(unit, hut!, economy, map, events, t);

      if (unit.workPhase === 'inside' && unit.isInsideBuilding && hut!.workerInside) {
        sawInsideLit = true;
      }
      if (
        sawInsideLit &&
        unit.workPhase === 'walking_to_site' &&
        !unit.isInsideBuilding &&
        !hut!.workerInside &&
        unit.workTool === 'axe'
      ) {
        sawExitWithAxe = true;
      }
      if (sawExitWithAxe && unit.workPhase === 'working' && unit.workTool === 'axe') {
        sawChopping = true;
      }
      if (events.some((e) => e.type === 'tree_fall')) {
        sawTreeFall = true;
      }
      if (sawTreeFall && unit.carrying?.resource === ResourceType.Wood && unit.workPhase === 'returning') {
        sawCarryingWood = true;
      }
      if (
        sawCarryingWood &&
        unit.workPhase === 'inside' &&
        hut!.workerInside &&
        economy.logistics.getItems().some((i) => i.type === ResourceType.Wood)
      ) {
        sawDepositedAndRelit = true;
        break;
      }
    }

    expect(sawInsideLit).toBe(true);
    expect(sawExitWithAxe).toBe(true);
    expect(sawChopping).toBe(true);
    expect(sawTreeFall).toBe(true);
    expect(sawCarryingWood).toBe(true);
    expect(sawDepositedAndRelit).toBe(true);
    expect(events.some((e) => e.type === 'work_chips' && e.kind === 'wood')).toBe(true);
  });
});
