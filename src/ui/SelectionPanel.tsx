import { GameSnapshot, GameCommands } from '../app/GameStore';
import { buildingName } from '../economy/types';
import { UnitKind, UnitState, UnitStance } from '../game/types';
import { PLAYER_ID } from '../game/SkirmishSetup';

interface SelectionPanelProps {
  snapshot: GameSnapshot;
  commands: GameCommands;
}

export function SelectionPanel({ snapshot, commands }: SelectionPanelProps) {
  const { selectedBuilding, selectedUnits } = snapshot;

  if (selectedBuilding) {
    const isComplete = selectedBuilding.constructionProgress >= 1;
    const pct = Math.round(selectedBuilding.constructionProgress * 100);
    const isOwned = selectedBuilding.ownerId === PLAYER_ID;

    return (
      <div class="selection-card" data-testid="selection-panel">
        <h3 class="selection-title">
          {buildingName(selectedBuilding.kind)} {isOwned ? '(Roman)' : '(Enemy)'}
        </h3>
        <div class="selection-meta">
          HP: {Math.round(selectedBuilding.hp)}/{selectedBuilding.maxHp} ·{' '}
          {isComplete ? (selectedBuilding.isActive ? 'Active' : 'Paused') : `Building ${pct}%`} ·
          Tile ({selectedBuilding.x}, {selectedBuilding.y})
        </div>
        {isOwned && (
          <div class="selection-actions">
            <button
              class="btn btn-sm"
              onClick={() => commands.toggleBuildingPause(selectedBuilding.index)}
            >
              {selectedBuilding.isActive ? 'Pause Production' : 'Resume Production'}
            </button>
            <button
              class="btn btn-sm"
              onClick={() => commands.demolishBuilding(selectedBuilding.index)}
            >
              Demolish
            </button>
          </div>
        )}
      </div>
    );
  }

  if (selectedUnits.length > 0) {
    const first = selectedUnits[0];
    const title =
      selectedUnits.length === 1
        ? `${UnitKind[first.kind]} #${first.id}`
        : `${selectedUnits.length} Units Selected`;

    return (
      <div class="selection-card" data-testid="selection-panel">
        <h3 class="selection-title">{title}</h3>
        <div class="selection-meta">
          {selectedUnits.length === 1
            ? `HP: ${Math.round(first.hp)}/${first.maxHp} · ${UnitState[first.state]} · Right-click ground/enemy to command`
            : 'Right-click terrain to move or enemy to attack'}
        </div>
        <div class="selection-actions">
          <button
            class={`btn btn-sm ${first.stance === UnitStance.Aggressive ? 'btn-active' : ''}`}
            onClick={() => commands.setSelectedUnitsStance(UnitStance.Aggressive)}
          >
            Aggressive
          </button>
          <button
            class={`btn btn-sm ${first.stance === UnitStance.StandGround ? 'btn-active' : ''}`}
            onClick={() => commands.setSelectedUnitsStance(UnitStance.StandGround)}
          >
            Stand Ground
          </button>
          <button
            class={`btn btn-sm ${first.stance === UnitStance.Passive ? 'btn-active' : ''}`}
            onClick={() => commands.setSelectedUnitsStance(UnitStance.Passive)}
          >
            Passive
          </button>
        </div>
      </div>
    );
  }

  return null;
}
