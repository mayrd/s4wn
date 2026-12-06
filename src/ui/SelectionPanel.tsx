import { useEffect, useState } from 'preact/hooks';
import { GameSnapshot, GameCommands, UnitTaskDescriptor } from '../app/GameStore';
import { BuildingType } from '../economy/types';
import { UnitKind, UnitStance } from '../game/types';
import { PLAYER_ID } from '../game/SkirmishSetup';
import { NATION_META } from '../app/AssetManifest';
import { useTranslation } from '../i18n/i18n';
import { TranslationKey } from '../i18n/translations';
import {
  tBuildingName,
  tResourceName,
  tUnitName,
  tUnitRole,
  tUnitState,
} from '../i18n/gameNames';
import { ResourceIcon, SettlerIcon } from './ResourceIcon';
import { BuildingHealthStatus } from '../game/BuildCapabilities';
import { getPromotionCost, MAX_SOLDIER_RANK } from '../game/MilitaryWarfare';
import { Locale } from '../i18n/types';

interface SelectionPanelProps {
  snapshot: GameSnapshot;
  commands: GameCommands;
}

const PHASE_KEYS: Record<string, TranslationKey> = {
  digging: 'sel.phase.digging',
  materials: 'sel.phase.materials',
  building: 'sel.phase.building',
  complete: 'sel.phase.complete',
};

const HEALTH_BADGE_MAP: Record<BuildingHealthStatus, { key: TranslationKey; cls: string }> = {
  working: { key: 'eco.status.working', cls: 'badge-ok' },
  paused: { key: 'eco.status.paused', cls: 'badge-warn' },
  target_met: { key: 'eco.status.targetMet', cls: 'badge-ok' },
  full: { key: 'eco.status.full', cls: 'badge-warn' },
  no_inputs: { key: 'eco.status.noInputs', cls: 'badge-warn' },
  no_tool: { key: 'eco.status.noTool', cls: 'badge-danger' },
  no_worker: { key: 'eco.status.noWorker', cls: 'badge-danger' },
  no_garrison: { key: 'eco.status.noGarrison', cls: 'badge-danger' },
  building: { key: 'eco.status.building', cls: 'badge-build' },
};

const WORK_AREA_BUILDINGS = new Set<BuildingType>([
  BuildingType.Woodcutter,
  BuildingType.Forester,
  BuildingType.Stonecutter,
  BuildingType.Farm,
  BuildingType.TrojanFarm,
  BuildingType.Fisherman,
  BuildingType.Vineyard,
  BuildingType.Apiary,
  BuildingType.AgaveFarm,
  BuildingType.MushroomFarm,
]);

function formatUnitTask(
  desc: UnitTaskDescriptor | undefined,
  fallback: string,
  locale: Locale,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): string {
  if (!desc) return fallback;
  const params: Record<string, string | number> = { ...(desc.params ?? {}) };
  if (desc.buildingKind !== undefined) {
    params.building = tBuildingName(desc.buildingKind, locale);
  }
  if (desc.resourceType !== undefined) {
    params.resource = tResourceName(desc.resourceType, locale);
  }
  return t(desc.key, params);
}

export function SelectionPanel({ snapshot, commands }: SelectionPanelProps) {
  const { locale, t } = useTranslation();
  const { selectedBuilding, selectedUnits } = snapshot;
  const [confirmDemolishIdx, setConfirmDemolishIdx] = useState<number | null>(null);

  useEffect(() => {
    setConfirmDemolishIdx(null);
  }, [selectedBuilding?.index]);

  // ── 1. Selected Building ──────────────────────────────────────────
  if (selectedBuilding) {
    const isComplete = selectedBuilding.constructionProgress >= 1;
    const pct = Math.round(selectedBuilding.constructionProgress * 100);
    const hpPct = selectedBuilding.maxHp > 0
      ? Math.max(0, Math.min(100, Math.round((selectedBuilding.hp / selectedBuilding.maxHp) * 100)))
      : 100;
    const isOwned = selectedBuilding.ownerId === PLAYER_ID;
    const ownerLabel = isOwned ? NATION_META[snapshot.nation].label : t('sel.enemy');
    const isStorage = Array.isArray(selectedBuilding.storageItems);
    const isProducer = selectedBuilding.inputs.length > 0 || selectedBuilding.outputs.length > 0;
    const badgeInfo = isComplete
      ? HEALTH_BADGE_MAP[selectedBuilding.healthStatus] ?? {
          key: selectedBuilding.isActive ? 'sel.active' : 'sel.paused',
          cls: selectedBuilding.isActive ? 'badge-ok' : 'badge-warn',
        }
      : null;

    const totalStored = isStorage
      ? selectedBuilding.storageItems!.reduce((sum, item) => sum + item.stored, 0)
      : 0;

    return (
      <div
        class={`selection-card ${isStorage ? 'selection-card-wide' : ''}`}
        data-testid="selection-panel"
      >
        <div class="selection-header-row">
          <h3 class="selection-title">
            {tBuildingName(selectedBuilding.kind, locale)}{' '}
            <span class="selection-owner">({ownerLabel})</span>
          </h3>
          <span class={`selection-badge ${badgeInfo ? badgeInfo.cls : 'badge-build'}`}>
            {badgeInfo ? t(badgeInfo.key) : `${pct}%`}
          </span>
        </div>

        {/* HP Bar + Coordinates */}
        <div class="selection-hp-row">
          <div class="selection-hp-track">
            <div
              class={`selection-hp-fill ${hpPct < 35 ? 'hp-low' : hpPct < 70 ? 'hp-mid' : ''}`}
              style={{ width: `${hpPct}%` }}
            />
          </div>
          <span class="selection-meta-inline">
            {t('sel.hp')}: {Math.round(selectedBuilding.hp)}/{selectedBuilding.maxHp} · {t('sel.tile')} ({selectedBuilding.x}, {selectedBuilding.y})
          </span>
        </div>

        {/* Under Construction: phase, material delivery progress (with icons) & crew */}
        {!isComplete && (
          <div class="selection-section">
            <div class="selection-section-label">
              {t('sel.phase')}:{' '}
              <strong>
                {PHASE_KEYS[selectedBuilding.constructionPhase]
                  ? t(PHASE_KEYS[selectedBuilding.constructionPhase])
                  : selectedBuilding.constructionPhase}
              </strong>
            </div>
            <div class="selection-progress-track">
              <div class="selection-progress-fill" style={{ width: `${pct}%` }} />
            </div>
            {selectedBuilding.constructionMaterials.length > 0 && (
              <div class="selection-pills">
                {selectedBuilding.constructionMaterials.map(m => {
                  const done = m.delivered >= m.needed;
                  const rName = tResourceName(m.resource, locale);
                  return (
                    <span key={m.resource} class={`selection-pill ${done ? 'pill-done' : 'pill-pending'}`}>
                      <ResourceIcon resource={m.resource} size={14} title={rName} />
                      <span>
                        {rName}: {m.delivered}/{m.needed} {done ? '✓' : ''}
                      </span>
                    </span>
                  );
                })}
              </div>
            )}
            <div class="selection-subnote">
              {selectedBuilding.constructionPhase === 'digging' &&
                (selectedBuilding.diggerAssigned !== null
                  ? t('sel.diggerAssigned', { id: selectedBuilding.diggerAssigned })
                  : t('sel.diggerWaiting'))}
              {selectedBuilding.constructionPhase === 'materials' && t('sel.carriersHauling')}
              {selectedBuilding.constructionPhase === 'building' &&
                (selectedBuilding.builderAssigned !== null
                  ? t('sel.builderAssigned', { id: selectedBuilding.builderAssigned })
                  : t('sel.builderWaiting'))}
            </div>
            {isOwned && (
              <div style={{ marginTop: '6px' }}>
                <button
                  type="button"
                  class={`btn btn-sm ${selectedBuilding.highPriority ? 'btn-active' : ''}`}
                  data-testid="btn-toggle-build-priority"
                  style={
                    selectedBuilding.highPriority
                      ? { borderColor: '#f6d57a', color: '#ffe599' }
                      : undefined
                  }
                  onClick={() => commands.toggleConstructionPriority(selectedBuilding.index)}
                >
                  {selectedBuilding.highPriority ? t('sel.priorityHigh') : t('sel.priorityNormal')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Completed Production Building: Inputs -> Progress -> Outputs (with icons) & Worker */}
        {isComplete && isProducer && (
          <div class="selection-section">
            <div class="selection-pipeline">
              <div class="pipeline-col">
                <span class="pipeline-head">{t('sel.input')}</span>
                {selectedBuilding.inputs.length === 0 ? (
                  <span class="selection-pill pill-muted">{t('sel.naturalNone')}</span>
                ) : (
                  selectedBuilding.inputs.map(inp => {
                    const ready = inp.buffered >= inp.required;
                    const rName = tResourceName(inp.resource, locale);
                    return (
                      <span key={inp.resource} class={`selection-pill ${ready ? 'pill-done' : 'pill-pending'}`}>
                        <ResourceIcon resource={inp.resource} size={14} title={rName} />
                        <span>
                          {rName}: {inp.buffered}/{inp.required}
                        </span>
                      </span>
                    );
                  })
                )}
              </div>

              <div class="pipeline-arrow">
                <span class="pipeline-pct">{Math.round(selectedBuilding.productionProgress * 100)}%</span>
                <span>→</span>
                <div class="selection-progress-track mini-track">
                  <div
                    class="selection-progress-fill"
                    style={{ width: `${Math.round(selectedBuilding.productionProgress * 100)}%` }}
                  />
                </div>
              </div>

              <div class="pipeline-col">
                <span class="pipeline-head">{t('sel.output')}</span>
                {selectedBuilding.outputs.map(out => {
                  const rName = tResourceName(out.resource, locale);
                  return (
                    <span key={out.resource} class="selection-pill pill-output">
                      <ResourceIcon resource={out.resource} size={14} title={rName} />
                      <span>
                        {rName} ×{out.amount}
                        {out.waitingOnGround > 0
                          ? ` (${t('sel.waitingPickup', { count: out.waitingOnGround })})`
                          : ''}
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>

            {selectedBuilding.requiresSettler && (
              <div
                class={`selection-worker-row ${selectedBuilding.assignedSettlers === 0 ? 'worker-missing' : 'worker-ok'}`}
              >
                <SettlerIcon size={14} />
                <span>
                  {t('sel.worker')}: {selectedBuilding.assignedSettlers}/{selectedBuilding.maxSettlers} —{' '}
                  {selectedBuilding.assignedSettlers === 0 ? t('sel.workerWaiting') : t('sel.workerWorking')}
                </span>
              </div>
            )}
            {selectedBuilding.outputs.length > 0 &&
              (selectedBuilding.outputPileCount ?? 0) >= (selectedBuilding.outputLimit ?? 8) && (
                <div
                  class="selection-subnote"
                  style={{ color: '#ffb74d', fontWeight: 600 }}
                  data-testid="output-full-badge"
                >
                  {t('sel.outputFull', {
                    count: selectedBuilding.outputPileCount ?? 8,
                    max: selectedBuilding.outputLimit ?? 8,
                  })}
                </div>
              )}
          </div>
        )}

        {/* Completed Mine: Surveyed Ore Vein Richness & Remaining Reserves */}
        {isComplete && selectedBuilding.mineVein && (
          <div class="selection-section" data-testid="mine-vein-section">
            <div class="selection-section-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <ResourceIcon
                resource={selectedBuilding.mineVein.resource}
                size={14}
                title={tResourceName(selectedBuilding.mineVein.resource, locale)}
              />
              <strong>{t('sel.oreVein')}</strong>
              <span class="selection-owner">
                ({tResourceName(selectedBuilding.mineVein.resource, locale)})
              </span>
            </div>
            <div class="selection-progress-track">
              <div
                class="selection-progress-fill"
                style={{
                  width: `${Math.round(
                    (selectedBuilding.mineVein.remaining / Math.max(1, selectedBuilding.mineVein.maxAmount)) * 100,
                  )}%`,
                }}
              />
            </div>
            <div
              class="selection-subnote"
              style={selectedBuilding.mineVein.remaining <= 0 ? { color: '#ff8b85', fontWeight: 600 } : undefined}
            >
              {selectedBuilding.mineVein.remaining <= 0
                ? t('sel.veinDepleted')
                : t('sel.veinRemaining', {
                    rem: selectedBuilding.mineVein.remaining,
                    max: selectedBuilding.mineVein.maxAmount,
                    pct: Math.round(
                      (selectedBuilding.mineVein.remaining / Math.max(1, selectedBuilding.mineVein.maxAmount)) * 100,
                    ),
                  })}
            </div>
          </div>
        )}

        {/* Completed Storage Yard: Live Inventory Overview & Per-Resource Allow/Block Controls */}
        {isComplete && isStorage && (
          <div class="selection-section" data-testid="storage-section">
            <div class="storage-header-row">
              <div>
                <div class="selection-section-label" style={{ marginBottom: '2px' }}>
                  <strong>{t('sel.storageTitle')}</strong>
                </div>
                <div class="selection-subnote" style={{ marginTop: 0 }}>
                  {t('sel.storageSummary', {
                    stored: totalStored,
                    cap: selectedBuilding.storageCapacityBonus ?? 50,
                  })}
                </div>
              </div>
              {isOwned && (
                <div class="storage-bulk-actions">
                  <button
                    class="btn btn-xs"
                    data-testid="storage-allow-all"
                    onClick={() => commands.setAllStorageResources(selectedBuilding.index, true)}
                  >
                    ✓ {t('sel.storageAllowAll')}
                  </button>
                  <button
                    class="btn btn-xs"
                    data-testid="storage-block-all"
                    onClick={() => commands.setAllStorageResources(selectedBuilding.index, false)}
                  >
                    ✕ {t('sel.storageBlockAll')}
                  </button>
                </div>
              )}
            </div>

            <div class="storage-grid" data-testid="storage-grid">
              {selectedBuilding.storageItems!.map(item => {
                const rName = tResourceName(item.resource, locale);
                return (
                  <button
                    key={item.resource}
                    type="button"
                    class={`storage-cell ${item.allowed ? 'storage-allowed' : 'storage-blocked'} ${item.stored > 0 ? 'storage-has-stock' : ''}`}
                    data-testid={`storage-toggle-${item.resource}`}
                    disabled={!isOwned}
                    title={`${rName}: ${item.allowed ? t('sel.storageAllowed') : t('sel.storageBlocked')}`}
                    onClick={() => commands.toggleStorageResource(selectedBuilding.index, item.resource)}
                  >
                    <ResourceIcon resource={item.resource} size={14} title={rName} />
                    <span class="storage-cell-name">{rName}</span>
                    <span class="storage-cell-count">{item.stored}</span>
                    <span class="storage-cell-flag">{item.allowed ? '✓' : '✕'}</span>
                  </button>
                );
              })}
            </div>
            {isOwned && <div class="selection-subnote">{t('sel.storageHint')}</div>}
          </div>
        )}

        {/* Completed Residence: Housing Capacity Info */}
        {isComplete && selectedBuilding.housingBonus !== undefined && (
          <div class="selection-section">
            <div class="selection-section-label">
              🏠 <strong>{t('sel.housingTitle')}</strong>:{' '}
              <span class="selection-pill pill-done" style={{ marginLeft: '4px' }}>
                {t('sel.housingBonus', { cap: selectedBuilding.housingBonus })}
              </span>
            </div>
            <div class="selection-subnote">
              {t('sel.housingNote', { pop: snapshot.population, max: snapshot.housingCap })}
            </div>
          </div>
        )}

        {/* Completed Castle / Garrison Info */}
        {isComplete &&
          (selectedBuilding.kind === BuildingType.Castle || (selectedBuilding.maxGarrison ?? 0) > 0) && (
            <div class="selection-section">
              {selectedBuilding.kind === BuildingType.Castle && (
                <div class="selection-subnote" style={{ marginTop: 0, marginBottom: '4px' }}>
                  🏰 {t('sel.castleNote')}
                </div>
              )}
              {(selectedBuilding.maxGarrison ?? 0) > 0 && (
                <div class="selection-section-label" style={{ marginBottom: 0 }}>
                  🛡️ <strong>{t('sel.garrisonTitle')}</strong>:{' '}
                  {t('sel.garrisonInfo', {
                    count: selectedBuilding.garrisonCount ?? 0,
                    max: selectedBuilding.maxGarrison ?? 0,
                  })}
                </div>
              )}
            </div>
          )}

        {/* Completed Barracks: Rally Point Info & Training Queue */}
        {isComplete && selectedBuilding.kind === BuildingType.Barracks && (
          <div class="selection-section">
            {selectedBuilding.workCenterX !== undefined && selectedBuilding.workCenterY !== undefined && (
              <div class="selection-subnote" style={{ marginTop: 0, marginBottom: '6px' }}>
                ⚑ {t('sel.rallyAt', { x: selectedBuilding.workCenterX, y: selectedBuilding.workCenterY })}
              </div>
            )}
            {isOwned && (
              <>
                <div class="selection-section-label">
                  ⚔️ {t('sel.trainingQueue')} ({snapshot.trainingQueue.length}/10)
                </div>
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginBottom: '6px' }}>
                  <button
                    type="button"
                    class="btn btn-sm"
                    data-testid="btn-queue-swordsman"
                    onClick={() => commands.enqueueTraining(UnitKind.Swordsman)}
                  >
                    +⚔️ {t('census.swordsmen')}
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    data-testid="btn-queue-bowman"
                    onClick={() => commands.enqueueTraining(UnitKind.Bowman)}
                  >
                    +🏹 {t('census.bowmen')}
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    data-testid="btn-queue-leader"
                    onClick={() => commands.enqueueTraining(UnitKind.SquadLeader)}
                  >
                    +🎖️ {t('census.squadLeaders')}
                  </button>
                </div>
                {snapshot.trainingQueue.length > 0 && (
                  <div
                    data-testid="training-queue-list"
                    style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}
                  >
                    {snapshot.trainingQueue.map((kind, idx) => (
                      <button
                        key={`${idx}-${kind}`}
                        type="button"
                        class="btn btn-sm"
                        title={t('sel.cancelQueued')}
                        style={{ padding: '2px 6px', fontSize: '0.7rem' }}
                        onClick={() => commands.cancelTrainingAt(idx)}
                      >
                        {kind === UnitKind.Swordsman ? '⚔️' : kind === UnitKind.Bowman ? '🏹' : '🎖️'} ✕
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {isOwned && (
          <div class="selection-actions">
            {isComplete && selectedBuilding.repairCost && selectedBuilding.repairCost.length > 0 && (
              <button
                type="button"
                class="btn btn-sm"
                data-testid="btn-repair-building"
                style={{ borderColor: '#81c784', color: '#c8e6c9' }}
                onClick={() => commands.repairBuilding(selectedBuilding.index)}
              >
                🔧 {t('sel.repair')} (
                {selectedBuilding.repairCost
                  .map((c) => `${c.amount} ${tResourceName(c.resource, locale)}`)
                  .join(', ')}
                )
              </button>
            )}
            {isComplete && (isProducer || isStorage) && (
              <button
                class="btn btn-sm"
                onClick={() => commands.toggleBuildingPause(selectedBuilding.index)}
              >
                {selectedBuilding.isActive ? t('sel.pauseProd') : t('sel.resumeProd')}
              </button>
            )}
            {isComplete && WORK_AREA_BUILDINGS.has(selectedBuilding.kind) && (
              <button
                class="btn btn-sm"
                onClick={() => commands.relocateWorkArea(selectedBuilding.index)}
              >
                {t('sel.setWorkArea')}
              </button>
            )}
            {isComplete && selectedBuilding.kind === BuildingType.Barracks && (
              <button
                class="btn btn-sm"
                data-testid="btn-set-rally-point"
                onClick={() => commands.relocateWorkArea(selectedBuilding.index)}
              >
                {t('sel.setRallyPoint')}
              </button>
            )}
            {isComplete && (selectedBuilding.maxGarrison ?? 0) > 0 && (
              <>
                <button
                  class="btn btn-sm"
                  onClick={() => commands.garrisonBuilding(selectedBuilding.index)}
                >
                  {t('sel.garrison', {
                    count: selectedBuilding.garrisonCount ?? 0,
                    max: selectedBuilding.maxGarrison ?? 0,
                  })}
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
            {isComplete &&
              (selectedBuilding.kind === BuildingType.Marketplace ||
                selectedBuilding.kind === BuildingType.LandingDock) && (
                <button
                  class="btn btn-sm btn-primary"
                  data-testid="btn-open-trade"
                  onClick={() => commands.openTradePanel()}
                >
                  ⚖️ {t('sel.openTrade')}
                </button>
              )}
            {isComplete &&
              (selectedBuilding.kind === BuildingType.Shipyard ||
                selectedBuilding.kind === BuildingType.LandingDock) && (
                <>
                  <button
                    class="btn btn-sm"
                    data-testid="btn-commission-warship"
                    onClick={() => commands.commissionVessel(selectedBuilding.index, 'warship')}
                  >
                    {t('sel.commissionWarship')}
                  </button>
                  <button
                    class="btn btn-sm"
                    data-testid="btn-commission-ferry"
                    onClick={() => commands.commissionVessel(selectedBuilding.index, 'ferry')}
                  >
                    {t('sel.commissionFerry')}
                  </button>
                </>
              )}
            <button
              class={`btn btn-sm btn-danger ${confirmDemolishIdx === selectedBuilding.index ? 'btn-active' : ''}`}
              disabled={selectedBuilding.canDemolish === false}
              title={
                selectedBuilding.canDemolish === false
                  ? t('sel.cannotDemolishCastle')
                  : t('sel.demolishRefundHint')
              }
              onClick={() => {
                if (selectedBuilding.canDemolish === false) return;
                if (confirmDemolishIdx === selectedBuilding.index) {
                  setConfirmDemolishIdx(null);
                  commands.demolishBuilding(selectedBuilding.index);
                } else {
                  setConfirmDemolishIdx(selectedBuilding.index);
                }
              }}
            >
              {confirmDemolishIdx === selectedBuilding.index
                ? t('sel.confirmDemolish')
                : t('sel.demolish')}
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
    const hasGeologists = selectedUnits.some(u => u.kind === UnitKind.Geologist);
    const hasThieves = selectedUnits.some(u => u.kind === UnitKind.Thief);
    const hasGardeners = selectedUnits.some(u => u.kind === UnitKind.Gardener);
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
    const hpPct =
      first.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((first.hp / first.maxHp) * 100))) : 100;

    const title = isSingle
      ? `${tUnitName(first.kind, locale)} #${first.id}`
      : t('sel.unitsSelected', { count: selectedUnits.length });

    return (
      <div class="selection-card" data-testid="selection-panel">
        <div class="selection-header-row">
          <h3 class="selection-title">{title}</h3>
          {isSingle && <span class="selection-badge badge-role">{tUnitRole(first.role, locale)}</span>}
        </div>

        {isSingle ? (
          <div class="selection-hp-row">
            <div class="selection-hp-track">
              <div
                class={`selection-hp-fill ${hpPct < 35 ? 'hp-low' : hpPct < 70 ? 'hp-mid' : ''}`}
                style={{ width: `${hpPct}%` }}
              />
            </div>
            <span class="selection-meta-inline">
              {t('sel.hp')}: {Math.round(first.hp)}/{first.maxHp}
              {hasSoldiers && (
                <span style={{ color: '#ffd54f', marginLeft: '5px', fontWeight: 700 }}>
                  {'★'.repeat(Math.min(MAX_SOLDIER_RANK, first.rank))}
                  {'☆'.repeat(Math.max(0, MAX_SOLDIER_RANK - first.rank))}
                </span>
              )}
              {' · '}
              {tUnitState(first.state, locale)} · {t('sel.tile')} ({first.x}, {first.y})
            </span>
          </div>
        ) : (
          <div class="selection-meta">{t('sel.moveAttackHint')}</div>
        )}

        {/* Settler / Worker / Pioneer / Soldier task & cargo readout */}
        {isSingle && (
          <div class="selection-section">
            {first.carrying && (
              <div class="selection-pills" style={{ marginBottom: '4px' }}>
                <span class="selection-pill pill-output">
                  <ResourceIcon
                    resource={first.carrying.resource}
                    size={14}
                    title={tResourceName(first.carrying.resource, locale)}
                  />
                  <span>
                    {t('sel.carrying')}: {first.carrying.amount}× {tResourceName(first.carrying.resource, locale)}
                  </span>
                </span>
              </div>
            )}
            <div class="selection-subnote" style={{ marginTop: 0 }}>
              {formatUnitTask(first.taskDescriptor, first.taskSummary, locale, t)}
            </div>
          </div>
        )}

        {/* Pioneer-specific territory expansion menu */}
        {hasPioneers && (
          <div class="selection-actions">
            <button
              class="btn btn-sm btn-primary"
              onClick={() => commands.pioneerExpandHere()}
              title={t('sel.expandHereTitle')}
            >
              {t('sel.expandHere')}
            </button>
          </div>
        )}

        {/* Geologist-specific ore surveying menu */}
        {hasGeologists && (
          <div class="selection-actions">
            <button
              class="btn btn-sm btn-primary"
              data-testid="btn-geologist-survey"
              onClick={() => commands.geologistSurveyHere()}
              title={t('sel.geologistSurveyTitle')}
            >
              ⛏️ {t('sel.geologistSurvey')}
            </button>
          </div>
        )}

        {/* Thief-specific infiltration & gold stealing menu */}
        {hasThieves && (
          <div class="selection-actions">
            <button
              class="btn btn-sm btn-primary"
              data-testid="btn-thief-steal"
              onClick={() => commands.thiefInfiltrate()}
              title={t('sel.thiefStealTitle')}
            >
              🗡️ {t('sel.thiefSteal')}
            </button>
          </div>
        )}

        {/* Gardener-specific Dark Land & swamp purification menu */}
        {hasGardeners && (
          <div class="selection-actions">
            <button
              class="btn btn-sm btn-primary"
              data-testid="btn-gardener-purify"
              onClick={() => commands.gardenerPurify()}
              title={t('sel.gardenerPurifyTitle')}
            >
              🌿 {t('sel.gardenerPurify')}
            </button>
          </div>
        )}

        {/* Military-specific combat stances & Lv.1->3 Promotion */}
        {hasSoldiers && (
          <div class="selection-actions">
            {hasPromotable && (() => {
              const cost = isSingle ? getPromotionCost(first.rank) : null;
              return (
                <button
                  class="btn btn-sm btn-primary"
                  data-testid="btn-promote-soldier"
                  onClick={() => commands.promoteSelectedUnits()}
                  title={t('sel.promoteTitle')}
                >
                  {t('sel.promote')}
                  {cost ? ` (${cost.gold}🪙·${cost.weapons}⚔️)` : ''}
                </button>
              );
            })()}
            <button
              class={`btn btn-sm ${first.stance === UnitStance.Aggressive ? 'btn-active' : ''}`}
              onClick={() => commands.setSelectedUnitsStance(UnitStance.Aggressive)}
            >
              {t('sel.stance.aggressive')}
            </button>
            <button
              class={`btn btn-sm ${first.stance === UnitStance.StandGround ? 'btn-active' : ''}`}
              onClick={() => commands.setSelectedUnitsStance(UnitStance.StandGround)}
            >
              {t('sel.stance.standGround')}
            </button>
            <button
              class={`btn btn-sm ${first.stance === UnitStance.Passive ? 'btn-active' : ''}`}
              onClick={() => commands.setSelectedUnitsStance(UnitStance.Passive)}
            >
              {t('sel.stance.passive')}
            </button>
            <button
              class={`btn btn-sm ${snapshot.tacticalOrderMode === 'patrol' ? 'btn-active' : ''}`}
              data-testid="btn-order-patrol"
              title={t('sel.patrolHint')}
              onClick={() => commands.startPatrolOrder()}
            >
              🔁 {t('sel.orderPatrol')}
            </button>
            <button
              class={`btn btn-sm ${snapshot.tacticalOrderMode === 'attack_move' ? 'btn-active' : ''}`}
              data-testid="btn-order-attack-move"
              title={t('sel.attackMoveHint')}
              onClick={() => commands.startAttackMoveOrder()}
            >
              ⚔️ {t('sel.orderAttackMove')}
            </button>
            <button
              class="btn btn-sm"
              data-testid="btn-order-stop"
              title={t('sel.stopHint')}
              onClick={() => commands.stopSelectedUnits()}
            >
              ✋ {t('sel.orderStop')}
            </button>
          </div>
        )}
      </div>
    );
  }

  return null;
}
