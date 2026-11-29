import { GameSnapshot, GameCommands } from '../app/GameStore';
import { BuildingType } from '../economy/types';
import { UnitKind, UnitState, UnitStance } from '../game/types';
import { PLAYER_ID } from '../game/SkirmishSetup';
import { NATION_META } from '../app/AssetManifest';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName as buildingName, tResourceName as resourceName } from '../i18n/gameNames';

interface SelectionPanelProps {
  snapshot: GameSnapshot;
  commands: GameCommands;
}

const PHASE_LABEL: Record<string, string> = {
  digging: 'Leveling Ground (Digger)',
  materials: 'Waiting for Materials',
  building: 'Constructing (Builder)',
  complete: 'Complete',
};

export function SelectionPanel({ snapshot, commands }: SelectionPanelProps) {
  const { t } = useTranslation();
  const { selectedBuilding, selectedUnits } = snapshot;

  // ── 1. Selected Building ──────────────────────────────────────────
  if (selectedBuilding) {
    const isComplete = selectedBuilding.constructionProgress >= 1;
    const pct = Math.round(selectedBuilding.constructionProgress * 100);
    const isOwned = selectedBuilding.ownerId === PLAYER_ID;
    const ownerLabel = isOwned ? NATION_META[snapshot.nation].label : 'Enemy';

    return (
      <div class="selection-card" data-testid="selection-panel">
        <div class="selection-header-row">
          <h3 class="selection-title">
            {buildingName(selectedBuilding.kind)} <span class="selection-owner">({ownerLabel})</span>
          </h3>
          <span class={`selection-badge ${isComplete ? (selectedBuilding.isActive ? 'badge-ok' : 'badge-warn') : 'badge-build'}`}>
            {isComplete ? (selectedBuilding.isActive ? 'Active' : 'Paused') : `${pct}%`}
          </span>
        </div>

        <div class="selection-meta">
          HP: {Math.round(selectedBuilding.hp)}/{selectedBuilding.maxHp} · Tile ({selectedBuilding.x}, {selectedBuilding.y})
        </div>

        {/* Under Construction: show phase, material delivery progress & crew */}
        {!isComplete && (
          <div class="selection-section">
            <div class="selection-section-label">
              Phase: <strong>{PHASE_LABEL[selectedBuilding.constructionPhase] ?? selectedBuilding.constructionPhase}</strong>
            </div>
            <div class="selection-progress-track">
              <div class="selection-progress-fill" style={{ width: `${pct}%` }} />
            </div>
            {selectedBuilding.constructionMaterials.length > 0 && (
              <div class="selection-pills">
                {selectedBuilding.constructionMaterials.map(m => {
                  const done = m.delivered >= m.needed;
                  return (
                    <span key={m.resource} class={`selection-pill ${done ? 'pill-done' : 'pill-pending'}`}>
                      {resourceName(m.resource)}: {m.delivered}/{m.needed} {done ? '✓' : ''}
                    </span>
                  );
                })}
              </div>
            )}
            <div class="selection-subnote">
              {selectedBuilding.constructionPhase === 'digging' &&
                (selectedBuilding.diggerAssigned !== null
                  ? `Digger assigned (Unit #${selectedBuilding.diggerAssigned})`
                  : 'Waiting for idle settler to level ground...')}
              {selectedBuilding.constructionPhase === 'materials' &&
                'Carriers are hauling materials from your Castle/Storage Yard...'}
              {selectedBuilding.constructionPhase === 'building' &&
                (selectedBuilding.builderAssigned !== null
                  ? `Builder on site (Unit #${selectedBuilding.builderAssigned})`
                  : 'Waiting for idle settler to build...')}
            </div>
          </div>
        )}

        {/* Completed Building: show production pipeline (Inputs -> Progress -> Outputs) & workers */}
        {isComplete && (selectedBuilding.inputs.length > 0 || selectedBuilding.outputs.length > 0) && (
          <div class="selection-section">
            <div class="selection-pipeline">
              <div class="pipeline-col">
                <span class="pipeline-head">Input</span>
                {selectedBuilding.inputs.length === 0 ? (
                  <span class="selection-pill pill-muted">Natural / None</span>
                ) : (
                  selectedBuilding.inputs.map(inp => {
                    const ready = inp.buffered >= inp.required;
                    return (
                      <span key={inp.resource} class={`selection-pill ${ready ? 'pill-done' : 'pill-pending'}`}>
                        {resourceName(inp.resource)}: {inp.buffered}/{inp.required}
                      </span>
                    );
                  })
                )}
              </div>

              <div class="pipeline-arrow">
                <span>→</span>
                <div class="selection-progress-track mini-track">
                  <div
                    class="selection-progress-fill"
                    style={{ width: `${Math.round(selectedBuilding.productionProgress * 100)}%` }}
                  />
                </div>
              </div>

              <div class="pipeline-col">
                <span class="pipeline-head">Output</span>
                {selectedBuilding.outputs.map(out => (
                  <span key={out.resource} class="selection-pill pill-output">
                    {resourceName(out.resource)} ×{out.amount}
                    {out.waitingOnGround > 0 ? ` (${out.waitingOnGround} waiting pickup)` : ''}
                  </span>
                ))}
              </div>
            </div>

            {selectedBuilding.requiresSettler && (
              <div class="selection-subnote">
                Worker: {selectedBuilding.assignedSettlers}/{selectedBuilding.maxSettlers}
                {selectedBuilding.assignedSettlers === 0 ? ' — waiting for free settler' : ' — working'}
              </div>
            )}
            {selectedBuilding.outputs.length > 0 &&
              (selectedBuilding.outputPileCount ?? 0) >= (selectedBuilding.outputLimit ?? 8) && (
              <div class="selection-subnote" style={{ color: '#ffb74d', fontWeight: 600 }} data-testid="output-full-badge">
                {t('sel.outputFull', { count: selectedBuilding.outputPileCount ?? 8, max: selectedBuilding.outputLimit ?? 8 })}
              </div>
            )}
          </div>
        )}

        {isOwned && (
          <div class="selection-actions">
            {isComplete && (selectedBuilding.inputs.length > 0 || selectedBuilding.outputs.length > 0) && (
              <button
                class="btn btn-sm"
                onClick={() => commands.toggleBuildingPause(selectedBuilding.index)}
              >
                {selectedBuilding.isActive ? t('sel.pauseProd') : t('sel.resumeProd')}
              </button>
            )}
            {isComplete &&
              (selectedBuilding.kind === BuildingType.Woodcutter ||
                selectedBuilding.kind === BuildingType.Stonecutter ||
                selectedBuilding.kind === BuildingType.Farm ||
                selectedBuilding.kind === BuildingType.TrojanFarm ||
                selectedBuilding.kind === BuildingType.Fisherman ||
                selectedBuilding.kind === BuildingType.Vineyard ||
                selectedBuilding.kind === BuildingType.Apiary ||
                selectedBuilding.kind === BuildingType.AgaveFarm ||
                selectedBuilding.kind === BuildingType.MushroomFarm) && (
              <button
                class="btn btn-sm"
                onClick={() => commands.relocateWorkArea(selectedBuilding.index)}
              >
                {t('sel.setWorkArea')}
              </button>
            )}
            {isComplete && (selectedBuilding.maxGarrison ?? 0) > 0 && (
              <>
                <button
                  class="btn btn-sm"
                  onClick={() => commands.garrisonBuilding(selectedBuilding.index)}
                >
                  {t('sel.garrison', { count: selectedBuilding.garrisonCount ?? 0, max: selectedBuilding.maxGarrison ?? 0 })}
                </button>
                {(selectedBuilding.garrisonCount ?? 0) > 0 && (
                  <button
                    class="btn btn-sm"
                    onClick={() => commands.releaseGarrison(selectedBuilding.index)}
                  >
                    {t('sel.release')}
                  </button>
                )}
              </>
            )}
            {isComplete && (selectedBuilding.kind === BuildingType.Shipyard || selectedBuilding.kind === BuildingType.LandingDock) && (
              <>
                <button
                  class="btn btn-sm"
                  data-testid="btn-commission-warship"
                  onClick={() => commands.commissionVessel(selectedBuilding.index, 'warship')}
                >
                  ⛵ Warship (4P · 2Fe)
                </button>
                <button
                  class="btn btn-sm"
                  data-testid="btn-commission-ferry"
                  onClick={() => commands.commissionVessel(selectedBuilding.index, 'ferry')}
                >
                  ⛴️ Ferry (4P · 1T)
                </button>
              </>
            )}
            <button
              class="btn btn-sm"
              onClick={() => commands.demolishBuilding(selectedBuilding.index)}
            >
              {t('sel.demolish')}
            </button>
          </div>
        )}
      </div>
    );
  }

  // ── 2. Selected Units ─────────────────────────────────────────────
  if (selectedUnits.length > 0) {
    const first = selectedUnits[0];
    const hasPioneers = selectedUnits.some(u => u.kind === UnitKind.Pioneer);
    const hasSoldiers = selectedUnits.some(
      u =>
        u.kind === UnitKind.Swordsman ||
        u.kind === UnitKind.Bowman ||
        u.kind === UnitKind.SquadLeader ||
        u.kind === UnitKind.WarMachine,
    );
    const hasPromotable = selectedUnits.some(
      u =>
        u.kind === UnitKind.Swordsman ||
        u.kind === UnitKind.Bowman ||
        u.kind === UnitKind.SquadLeader,
    );
    const isSingle = selectedUnits.length === 1;

    const title = isSingle
      ? `${UnitKind[first.kind]} #${first.id}`
      : `${selectedUnits.length} Units Selected`;

    return (
      <div class="selection-card" data-testid="selection-panel">
        <div class="selection-header-row">
          <h3 class="selection-title">{title}</h3>
          {isSingle && <span class="selection-badge badge-role">{first.role}</span>}
        </div>

        <div class="selection-meta">
          {isSingle
            ? `HP: ${Math.round(first.hp)}/${first.maxHp} · ${UnitState[first.state]} · Tile (${first.x}, ${first.y})`
            : 'Right-click terrain to move or enemy to attack'}
        </div>

        {/* Settler / Worker / Pioneer / Soldier task & cargo readout */}
        {isSingle && (
          <div class="selection-section">
            {first.carrying && (
              <div class="selection-pills" style={{ marginBottom: '4px' }}>
                <span class="selection-pill pill-output">
                  Carrying: {first.carrying.amount}× {resourceName(first.carrying.resource)}
                </span>
              </div>
            )}
            <div class="selection-subnote">{first.taskSummary}</div>
          </div>
        )}

        {/* Pioneer-specific territory expansion menu */}
        {hasPioneers && (
          <div class="selection-actions">
            <button
              class="btn btn-sm btn-primary"
              onClick={() => commands.pioneerExpandHere()}
              title="Permanently claim territory & place border stones around selected Pioneer(s)"
            >
              ⚑ Expand Territory Here
            </button>
          </div>
        )}

        {/* Military-specific combat stances & Lv.1->3 Promotion */}
        {hasSoldiers && (
          <div class="selection-actions">
            {hasPromotable && (
              <button
                class="btn btn-sm btn-primary"
                data-testid="btn-promote-soldier"
                onClick={() => commands.promoteSelectedUnits()}
                title="Promote selected soldier(s) to next veteran level (uses Gold + Weapon)"
              >
                ⬆️ Promote (Gold + Weapon)
              </button>
            )}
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
        )}
      </div>
    );
  }

  return null;
}
