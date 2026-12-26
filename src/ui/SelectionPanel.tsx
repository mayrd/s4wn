import { useEffect, useState } from 'preact/hooks';
import { GameStore, GameStoreState } from '../app/GameStore';
import { BuildingType, ResourceType } from '../economy/types';
import { hasOutdoorWorkArea } from '../game/BuildCapabilities';
import { mineKindForMineral } from '../game/GeologistSystem';
import { buildingHousingCapacity, isResidenceBuilding } from '../game/HousingSystem';
import { isMilitaryGarrisonBuilding, isTowerBuilding } from '../game/TowerWarfare';
import { UnitKind } from '../game/types';
import { useTranslation } from '../i18n/i18n';
import {
  tBuildingName,
  tBuildingStatus,
  tResourceName,
  tSettlerProfession,
  tSoldierRank,
  tSoldierRankAbility,
  tUnitActivity,
} from '../i18n/gameNames';
import { ResourceIcon, SettlerIcon } from './ResourceIcon';
import { RankBadge } from './MenuIcons';

export function SelectionPanel({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const [confirmDemolish, setConfirmDemolish] = useState(false);
  const [attackCount, setAttackCount] = useState(1);
  const [reserveFilter, setReserveFilter] = useState<'all' | 'swordsman' | 'bowman'>('all');

  const b = state.selectedBuilding;
  const u = state.selectedUnits;
  const v = state.selectedVein;
  const mtn = state.selectedMountain;
  const stone = state.selectedBorderStone;
  useEffect(() => {
    setConfirmDemolish(false);
    setReserveFilter('all');
    if (b?.assaultPlan && b.assaultPlan.maxAttackers > 0) {
      setAttackCount(b.assaultPlan.maxAttackers);
    } else {
      setAttackCount(1);
    }
  }, [b?.index]);
  useEffect(() => {
    if (b?.assaultPlan && b.assaultPlan.maxAttackers > 0) {
      setAttackCount((prev) =>
        prev > b.assaultPlan!.maxAttackers ? b.assaultPlan!.maxAttackers : Math.max(1, prev),
      );
    } else {
      setAttackCount(1);
    }
  }, [b?.assaultPlan?.maxAttackers]);
  if (!b && !u && !v && !mtn && !stone) return null;

  if (b) {
    const isOwn = b.ownerId === state.localPlayerId;
    const isComplete = b.constructionProgress >= 1.0;
    const hasWorkArea = isOwn && isComplete && hasOutdoorWorkArea(b.kind);
    const isBarracks = isOwn && isComplete && b.kind === BuildingType.Barracks;
    const isCastle = isOwn && isComplete && b.kind === BuildingType.Castle;
    const isTower = isOwn && isComplete && isTowerBuilding(b.kind);
    const isMilitaryHeader = isMilitaryGarrisonBuilding(b.kind);
    const canGarrison = isOwn && isComplete && b.garrisonCap > 0 && !isTower && !isCastle;
    const canDemolish = isOwn && b.kind !== BuildingType.Castle;
    const housingBonus = isOwn ? buildingHousingCapacity(b.kind) : 0;
    const hpPct = Math.round((b.hp / Math.max(1, b.maxHp)) * 100);
    const storageInv = isOwn && isComplete ? b.storageInventory : null;
    const totalStored = storageInv ? storageInv.reduce((sum, e) => sum + e.stored, 0) : 0;
    const stockedEntries = storageInv ? storageInv.filter((e) => e.stored > 0) : [];
    const prod = isOwn ? b.production : null;
    const prodStateLabel = prod
      ? prod.activityState === 'producing'
        ? t('m.sel.prodProducing')
        : prod.activityState === 'idle'
          ? t('m.sel.prodIdle')
          : tBuildingStatus(prod.status, locale)
      : null;

    return (
      <section class={`m-context-sheet ${storageInv ? 'is-storage' : ''} ${isTower ? 'is-tower' : ''}`} data-testid="selection-sheet">
        <div class="m-sheet-header">
          <div>
            <strong class="m-sheet-title">{tBuildingName(b.kind, locale)}</strong>
            <span class="m-status-pill">
              {isComplete
                ? isMilitaryHeader
                  ? `🛡 ${b.garrisonCount}/${b.garrisonCap}`
                  : prodStateLabel ?? tBuildingStatus(b.status, locale)
                : b.isPaused
                  ? `⏸ ${t('m.sel.buildPausedPct', { pct: Math.round(b.constructionProgress * 100) })}`
                  : t('m.sel.buildingPct', { pct: Math.round(b.constructionProgress * 100) })}
            </span>
          </div>
          <button
            type="button"
            class="m-close-btn"
            data-testid="btn-close-selection"
            aria-label={t('m.sel.close')}
            onClick={() => {
              setConfirmDemolish(false);
              store.commands.clearSelection();
            }}
          >
            ✕
          </button>
        </div>

        <div class="m-hp-row">
          <div class="m-hp-track">
            <div class="m-hp-fill" style={{ width: `${hpPct}%` }} />
          </div>
          <small>
            {b.hp}/{b.maxHp} {t('m.sel.hp')}
          </small>
          {b.garrisonCap > 0 && (
            <small>
              · 🛡 {b.garrisonCount}/{b.garrisonCap}
            </small>
          )}
          {b.veinMax !== null && b.veinRemaining !== null && (
            <small>
              · ⛏ {b.veinRemaining}/{b.veinMax}
            </small>
          )}
        </div>

        {!isComplete && isOwn && b.constructionMaterials.length > 0 && (
          <div class="m-prod-card" data-testid="construction-materials">
            <div class="m-prod-store">
              <span class="m-prod-lbl">{t('m.sel.buildMaterials')}:</span>
              {b.constructionMaterials.map((mat) => {
                const missing = mat.delivered < mat.required;
                return (
                  <span
                    key={mat.resource}
                    class={`m-prod-chip ${missing ? 'missing' : ''}`}
                    title={tResourceName(mat.resource, locale)}
                  >
                    <ResourceIcon resource={mat.resource} size={13} />
                    <b>
                      {mat.delivered}/{mat.required}
                    </b>
                  </span>
                );
              })}
            </div>
            {b.isPaused && (
              <div class="m-vein-hint" data-testid="construction-paused-hint">
                {t('m.sel.buildPausedHint')}
              </div>
            )}
          </div>
        )}

        {prod && (
          <div class="m-prod-card" data-testid="prod-info">
            <div class="m-prod-top">
              <span class={`m-prod-state is-${prod.activityState}`} data-testid="prod-state">
                {prodStateLabel}
              </span>
              <span class="m-prod-eta" data-testid="prod-eta">
                {prod.nextReadySeconds !== null
                  ? t('m.sel.nextReady', { sec: prod.nextReadySeconds })
                  : '—'}
              </span>
            </div>
            <div class="m-prod-track">
              <div
                class={`m-prod-fill is-${prod.activityState}`}
                style={{ width: `${Math.round(prod.progress * 100)}%` }}
              />
            </div>
            {(prod.inputs.length > 0 || prod.outputs.length > 0) && (
              <div class="m-prod-stores">
                {prod.inputs.length > 0 && (
                  <div class="m-prod-store" data-testid="prod-inputs">
                    <span class="m-prod-lbl">{t('m.sel.inputStorage')}:</span>
                    {prod.inputs.map((slot) => (
                      <span
                        key={slot.resource}
                        class="m-prod-chip"
                        title={tResourceName(slot.resource, locale)}
                      >
                        <ResourceIcon resource={slot.resource} size={13} />
                        <b>
                          {slot.stored}/{slot.capacity}
                        </b>
                      </span>
                    ))}
                  </div>
                )}
                {prod.outputs.length > 0 && (
                  <div class="m-prod-store" data-testid="prod-outputs">
                    <span class="m-prod-lbl">{t('m.sel.outputStorage')}:</span>
                    {prod.outputs.map((slot) => (
                      <span
                        key={slot.resource}
                        class="m-prod-chip"
                        title={tResourceName(slot.resource, locale)}
                      >
                        <ResourceIcon resource={slot.resource} size={13} />
                        <b>
                          {slot.stored}/{slot.capacity}
                        </b>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {housingBonus > 0 && (
          <div class="m-prod-card" data-testid="housing-info">
            <div class="m-prod-top">
              <span class="m-prod-lbl">{t('sel.housingTitle')}</span>
              <span class="m-prod-chip m-housing-chip">
                <SettlerIcon size={13} />
                <b>{t('sel.housingBonus', { cap: housingBonus })}</b>
              </span>
            </div>
            <div class="m-vein-hint">
              {isResidenceBuilding(b.kind)
                ? t('sel.housingNote', {
                    pop: state.army.housingUsed,
                    max: state.army.housingCap,
                  })
                : `${t('sel.castleNote')} (${state.army.housingUsed}/${state.army.housingCap})`}
            </div>
          </div>
        )}

        {storageInv && (
          <div class="m-prod-card m-storage-card" data-testid="storage-inventory-card">
            <div class="m-storage-head">
              <div class="m-storage-head-info">
                <span class="m-prod-lbl">{t('sel.storageTitle')}</span>
                <small class="m-storage-summary" data-testid="storage-summary">
                  {t('sel.storageSummary', { stored: totalStored, cap: b.storageCapacityBonus })}
                </small>
              </div>
              <div class="m-storage-bulk">
                <button
                  type="button"
                  class="m-storage-bulk-btn"
                  data-testid="btn-storage-allow-all"
                  onClick={() => store.commands.setSelectedStorageAllAllowed(true)}
                >
                  {t('sel.storageAllowAll')}
                </button>
                <button
                  type="button"
                  class="m-storage-bulk-btn"
                  data-testid="btn-storage-block-all"
                  onClick={() => store.commands.setSelectedStorageAllAllowed(false)}
                >
                  {t('sel.storageBlockAll')}
                </button>
              </div>
            </div>
            {stockedEntries.length > 0 && (
              <div class="m-storage-stocked" data-testid="storage-stocked-chips">
                {stockedEntries.map((entry) => (
                  <span
                    key={entry.resource}
                    class="m-prod-chip m-storage-stocked-chip"
                    title={tResourceName(entry.resource, locale)}
                  >
                    <ResourceIcon resource={entry.resource} size={13} />
                    <span>{tResourceName(entry.resource, locale)}</span>
                    <b>{entry.stored}</b>
                  </span>
                ))}
              </div>
            )}
            <div class="m-vein-hint">{t('sel.storageHint')}</div>
            <div class="m-storage-grid" data-testid="storage-inventory-grid">
              {storageInv.map((entry) => (
                <button
                  key={entry.resource}
                  type="button"
                  class={`m-storage-item ${entry.stored > 0 ? 'has-stock' : ''} ${entry.allowed ? 'is-allowed' : 'is-blocked'}`}
                  data-testid={`storage-row-${entry.resource}`}
                  data-stored={entry.stored}
                  data-allowed={entry.allowed ? 'true' : 'false'}
                  title={`${tResourceName(entry.resource, locale)} · ${entry.allowed ? t('sel.storageAllowed') : t('sel.storageBlocked')}`}
                  onClick={() => store.commands.toggleSelectedStorageResource(entry.resource)}
                >
                  <ResourceIcon resource={entry.resource} size={14} />
                  <span class="m-storage-name">{tResourceName(entry.resource, locale)}</span>
                  <b class="m-storage-count">{entry.stored}</b>
                  <span class="m-storage-flag" aria-hidden="true">
                    {entry.allowed ? '✓' : '✕'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {isCastle && (
          <div class="m-prod-card m-war-card" data-testid="castle-promotion-card">
            <div class="m-prod-top">
              <span class="m-prod-lbl">{t('m.castle.promoTitle')}</span>
              <span class="m-war-stock">
                <span class="m-prod-chip">
                  <ResourceIcon resource={ResourceType.Gold} size={13} />
                  <b>{state.resources[ResourceType.Gold] ?? 0}</b>
                </span>
                <span class="m-prod-chip">
                  <ResourceIcon resource={ResourceType.Beer} size={13} />
                  <b>{state.resources[ResourceType.Beer] ?? 0}</b>
                </span>
              </span>
            </div>
            {b.castlePromotionGroups.length === 0 ? (
              <div class="m-vein-hint">{t('m.castle.noSoldiers')}</div>
            ) : (
              <div class="m-promo-list">
                {b.castlePromotionGroups.map((g) => {
                  const isMax = g.nextRank === null;
                  const roleLabel = g.kind === 'swordsman' ? '⚔️' : '🏹';
                  const unitKind = g.kind === 'swordsman' ? UnitKind.Swordsman : UnitKind.Bowman;
                  return (
                    <div class="m-promo-row" key={`${g.kind}-${g.rank}`}>
                      <div class="m-promo-info">
                        <RankBadge rank={g.rank} size={22} />
                        <div>
                          <div class="m-promo-title">
                            {roleLabel} {tSoldierRank(g.rank, locale)}{' '}
                            <small class="m-muted">×{g.count}</small>
                          </div>
                          <div class="m-promo-sub">
                            {tSoldierRankAbility(g.rank, unitKind, locale)}
                          </div>
                        </div>
                      </div>
                      {isMax ? (
                        <span class="m-promo-max">{t('m.castle.maxRank')}</span>
                      ) : (
                        <button
                          type="button"
                          class="m-action-btn primary m-promo-btn"
                          data-testid={`btn-promote-${g.kind}-${g.rank}`}
                          disabled={!g.canAfford}
                          onClick={() => store.commands.promoteCastleSoldier(g.kind, g.rank)}
                        >
                          ↑{' '}
                          <ResourceIcon resource={ResourceType.Gold} size={12} />
                          {g.goldCost}{' '}
                          <ResourceIcon resource={ResourceType.Beer} size={12} />
                          {g.beerCost}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {isTower && (
          <div class="m-prod-card m-war-card" data-testid="tower-garrison-card">
            <div class="m-prod-top">
              <span class="m-prod-lbl">{t('m.tower.garrisonTitle')}</span>
              <span class="m-status-pill">
                {b.garrisonSwordsmen + b.garrisonBowmen}/{b.maxSwordsmen + b.maxBowmen}
              </span>
            </div>
            <div class="m-tower-stepper-row">
              <span class="m-tower-role">
                ⚔️ {t('m.tower.swordsmen')} <b>{b.garrisonSwordsmen}/{b.maxSwordsmen}</b>
                {b.enRouteSwordsmen > 0 && (
                  <small class="m-enroute-pill">+{b.enRouteSwordsmen}</small>
                )}
              </span>
              <div class="m-stepper">
                <button
                  type="button"
                  class="m-step-btn"
                  data-testid="btn-tower-sword-minus"
                  disabled={b.desiredSwordsmen <= 0}
                  onClick={() =>
                    store.commands.setTowerGarrisonTarget(
                      Math.max(0, b.desiredSwordsmen - 1),
                      b.desiredBowmen,
                    )
                  }
                >
                  −
                </button>
                <span class="m-step-val" data-testid="tower-sword-target">
                  {b.desiredSwordsmen}
                </span>
                <button
                  type="button"
                  class="m-step-btn"
                  data-testid="btn-tower-sword-plus"
                  disabled={b.desiredSwordsmen >= b.maxSwordsmen}
                  onClick={() =>
                    store.commands.setTowerGarrisonTarget(
                      Math.min(b.maxSwordsmen, b.desiredSwordsmen + 1),
                      b.desiredBowmen,
                    )
                  }
                >
                  +
                </button>
              </div>
            </div>
            <div class="m-tower-stepper-row">
              <span class="m-tower-role">
                🏹 {t('m.tower.bowmen')} <b>{b.garrisonBowmen}/{b.maxBowmen}</b>
                {b.enRouteBowmen > 0 && (
                  <small class="m-enroute-pill">+{b.enRouteBowmen}</small>
                )}
              </span>
              <div class="m-stepper">
                <button
                  type="button"
                  class="m-step-btn"
                  data-testid="btn-tower-bow-minus"
                  disabled={b.desiredBowmen <= 0}
                  onClick={() =>
                    store.commands.setTowerGarrisonTarget(
                      b.desiredSwordsmen,
                      Math.max(0, b.desiredBowmen - 1),
                    )
                  }
                >
                  −
                </button>
                <span class="m-step-val" data-testid="tower-bow-target">
                  {b.desiredBowmen}
                </span>
                <button
                  type="button"
                  class="m-step-btn"
                  data-testid="btn-tower-bow-plus"
                  disabled={b.desiredBowmen >= b.maxBowmen}
                  onClick={() =>
                    store.commands.setTowerGarrisonTarget(
                      b.desiredSwordsmen,
                      Math.min(b.maxBowmen, b.desiredBowmen + 1),
                    )
                  }
                >
                  +
                </button>
              </div>
            </div>
            {(() => {
              const totalCommitted =
                b.garrisonSwordsmen + b.garrisonBowmen + b.enRouteSwordsmen + b.enRouteBowmen;
              const maxTotal = b.maxSwordsmen + b.maxBowmen;
              const canCallSword =
                totalCommitted < maxTotal &&
                b.garrisonSwordsmen + b.enRouteSwordsmen < b.maxSwordsmen;
              const canCallBow =
                totalCommitted < maxTotal &&
                b.garrisonBowmen + b.enRouteBowmen < b.maxBowmen;
              const hasReserveSword = b.castleReserveSoldiers.some((s) => s.kind === 'swordsman');
              const hasReserveBow = b.castleReserveSoldiers.some((s) => s.kind === 'bowman');
              const showRoleFilters = hasReserveSword && hasReserveBow;
              const visibleReserve = showRoleFilters && reserveFilter !== 'all'
                ? b.castleReserveSoldiers.filter((s) => s.kind === reserveFilter)
                : b.castleReserveSoldiers;

              return (
                <>
                  <div class="m-soldier-section" data-testid="tower-stationed-list">
                    <div class="m-soldier-section-head">
                      <span class="m-soldier-section-title">
                        🛡 {t('m.tower.stationedSection')}
                      </span>
                      <span class="m-status-pill">{b.towerSoldiers.length}</span>
                    </div>
                    {b.towerSoldiers.length === 0 ? (
                      <div class="m-vein-hint">{t('m.tower.noneStationed')}</div>
                    ) : (
                      <div class="m-soldier-pick-list">
                        {b.towerSoldiers.map((s) => (
                          <div
                            class={`m-soldier-pick-row ${s.enRoute ? 'is-enroute' : ''}`}
                            key={s.id}
                            data-testid={`tower-soldier-row-${s.id}`}
                          >
                            <div class="m-promo-info">
                              <RankBadge rank={s.rank} size={20} />
                              <div style={{ minWidth: 0 }}>
                                <div class="m-promo-title">
                                  {s.kind === 'swordsman' ? '⚔️' : '🏹'} {tSoldierRank(s.rank, locale)}{' '}
                                  <small class="m-muted">#{s.id}</small>
                                  {s.enRoute && (
                                    <span class="m-enroute-pill" style={{ marginLeft: '4px' }}>
                                      {t('m.tower.enRoute')}
                                    </span>
                                  )}
                                </div>
                                <div class="m-promo-sub">
                                  <span class={s.hp < s.maxHp ? 'm-hp-wounded' : ''}>
                                    ♥ {s.hp}/{s.maxHp}
                                  </span>{' '}
                                  · ⚔ {s.attack}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              class="m-action-btn m-soldier-transfer-btn"
                              data-testid={`btn-tower-send-castle-${s.id}`}
                              disabled={!b.hasCastleSpace}
                              onClick={() => store.commands.sendTowerSoldierToCastle(s.id)}
                            >
                              🏰 {t('m.tower.sendToCastle')}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div class="m-soldier-section" data-testid="tower-castle-reserve-list">
                    <div class="m-soldier-section-head">
                      <span class="m-soldier-section-title">
                        🏰 {t('m.tower.castleReserveSection')}
                      </span>
                      <div class="m-soldier-filter-group">
                        {showRoleFilters && (
                          <>
                            <button
                              type="button"
                              class={`m-soldier-filter-btn ${reserveFilter === 'all' ? 'active' : ''}`}
                              data-testid="btn-reserve-filter-all"
                              onClick={() => setReserveFilter('all')}
                            >
                              {t('m.tower.filterAll')}
                            </button>
                            <button
                              type="button"
                              class={`m-soldier-filter-btn ${reserveFilter === 'swordsman' ? 'active' : ''}`}
                              data-testid="btn-reserve-filter-swordsman"
                              onClick={() => setReserveFilter('swordsman')}
                            >
                              ⚔️
                            </button>
                            <button
                              type="button"
                              class={`m-soldier-filter-btn ${reserveFilter === 'bowman' ? 'active' : ''}`}
                              data-testid="btn-reserve-filter-bowman"
                              onClick={() => setReserveFilter('bowman')}
                            >
                              🏹
                            </button>
                          </>
                        )}
                        <span class="m-status-pill">{b.castleReserveSoldiers.length}</span>
                      </div>
                    </div>
                    {visibleReserve.length === 0 ? (
                      <div class="m-vein-hint">{t('m.tower.noCastleReserve')}</div>
                    ) : (
                      <div class="m-soldier-pick-list">
                        {visibleReserve.map((s) => (
                          <div
                            class="m-soldier-pick-row"
                            key={s.id}
                            data-testid={`castle-reserve-row-${s.id}`}
                          >
                            <div class="m-promo-info">
                              <RankBadge rank={s.rank} size={20} />
                              <div style={{ minWidth: 0 }}>
                                <div class="m-promo-title">
                                  {s.kind === 'swordsman' ? '⚔️' : '🏹'} {tSoldierRank(s.rank, locale)}{' '}
                                  <small class="m-muted">#{s.id}</small>
                                </div>
                                <div class="m-promo-sub">
                                  <span class={s.hp < s.maxHp ? 'm-hp-wounded' : ''}>
                                    ♥ {s.hp}/{s.maxHp}
                                  </span>{' '}
                                  · ⚔ {s.attack}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              class="m-action-btn primary m-soldier-transfer-btn"
                              data-testid={`btn-tower-call-soldier-${s.id}`}
                              disabled={s.kind === 'swordsman' ? !canCallSword : !canCallBow}
                              onClick={() => store.commands.callCastleSoldierToTower(s.id)}
                            >
                              🛡 {t('m.tower.callFromCastle')}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
            <div class="m-vein-hint">{t('m.tower.autoStaffHint')}</div>
          </div>
        )}

        {isOwn && (
          <div class="m-action-row">
            <button
              type="button"
              class={`m-action-btn ${!isComplete && b.isPaused ? 'primary' : ''}`}
              data-testid="btn-toggle-building-pause"
              onClick={() => store.commands.toggleSelectedBuildingPause()}
            >
              {isComplete
                ? b.isPaused
                  ? `▶ ${t('m.sel.resume')}`
                  : `⏸ ${t('m.sel.pause')}`
                : b.isPaused
                  ? `▶ ${t('m.sel.resumeBuild')}`
                  : `⏸ ${t('m.sel.pauseBuild')}`}
            </button>
            {hasWorkArea && (
              <button
                type="button"
                class={`m-action-btn ${state.settingWorkArea ? 'active' : ''}`}
                data-testid="btn-work-area"
                onClick={() => store.commands.startSetWorkArea()}
              >
                🚩 {t('m.sel.workFlag')}
              </button>
            )}
            {isBarracks && (
              <button
                type="button"
                class="m-action-btn primary"
                data-testid="btn-train-swordsman"
                onClick={() => store.commands.recruitFromSelected('swordsman')}
              >
                ⚔️ {t('m.sel.trainSword')}
              </button>
            )}
            {isBarracks && (
              <button
                type="button"
                class="m-action-btn primary"
                data-testid="btn-train-archer"
                onClick={() => store.commands.recruitFromSelected('archer')}
              >
                🏹 {t('m.sel.trainBow')}
              </button>
            )}
            {canGarrison && b.garrisonCount < b.garrisonCap && (
              <button
                type="button"
                class="m-action-btn primary"
                data-testid="btn-garrison"
                onClick={() => store.commands.garrisonSelectedTower()}
              >
                🛡 {t('m.sel.garrison')}
              </button>
            )}
            {canGarrison && b.garrisonCount > 0 && (
              <button
                type="button"
                class="m-action-btn"
                data-testid="btn-ungarrison"
                onClick={() => store.commands.ungarrisonSelectedTower()}
              >
                🚪 {t('m.sel.ungarrison')}
              </button>
            )}
            {canDemolish && (
              <button
                type="button"
                class="m-action-btn danger"
                onClick={() => {
                  if (!confirmDemolish) {
                    setConfirmDemolish(true);
                  } else {
                    setConfirmDemolish(false);
                    store.commands.demolishSelectedBuilding();
                  }
                }}
              >
                {confirmDemolish ? t('m.sel.confirmDemolish') : `🗑 ${t('m.sel.demolish')}`}
              </button>
            )}
          </div>
        )}

        {!isOwn && b.isHostile && isMilitaryGarrisonBuilding(b.kind) && b.assaultPlan && (
          <div class="m-prod-card m-war-card m-attack-card" data-testid="tower-attack-card">
            <div class="m-prod-top">
              <span class="m-prod-lbl">⚔️ {t('m.attack.title')}</span>
              <span class="m-status-pill">
                {t('m.attack.sources', {
                  towers: b.assaultPlan.sourceTowerCount,
                  max: b.assaultPlan.maxAttackers,
                })}
              </span>
            </div>
            {b.assaultPlan.maxAttackers > 0 ? (
              <div class="m-tower-stepper-row">
                <div class="m-stepper">
                  <button
                    type="button"
                    class="m-step-btn"
                    data-testid="btn-attack-minus"
                    disabled={attackCount <= 1}
                    onClick={() => setAttackCount((c) => Math.max(1, c - 1))}
                  >
                    −
                  </button>
                  <span class="m-step-val" data-testid="attack-count-val">
                    {attackCount}
                  </span>
                  <button
                    type="button"
                    class="m-step-btn"
                    data-testid="btn-attack-plus"
                    disabled={attackCount >= b.assaultPlan.maxAttackers}
                    onClick={() =>
                      setAttackCount((c) => Math.min(b.assaultPlan!.maxAttackers, c + 1))
                    }
                  >
                    +
                  </button>
                </div>
                <button
                  type="button"
                  class="m-action-btn danger m-attack-launch-btn"
                  data-testid="btn-attack-building"
                  onClick={() => store.commands.attackSelectedBuilding(attackCount)}
                >
                  ⚔️ {t('m.attack.launch', { count: attackCount })}
                </button>
              </div>
            ) : (
              <div class="m-vein-hint">{t('m.attack.noSources')}</div>
            )}
            <div class="m-vein-hint">{t('m.attack.keepOneHint')}</div>
          </div>
        )}
      </section>
    );
  }

  if (u) {
    if (u.count === 1 && u.primary) {
      const p = u.primary;
      const isOwn = p.ownerId === state.localPlayerId;
      const hpPct = Math.round((p.hp / Math.max(1, p.maxHp)) * 100);
      const showHp =
        p.profession === 'swordsman' ||
        p.profession === 'archer' ||
        p.isCommandable ||
        p.hp < p.maxHp;
      const pillLabel = !isOwn
        ? p.isHostile
          ? t('m.sel.unitEnemy')
          : t('m.sel.unitAlly')
        : p.isCommandable
          ? t('m.sel.squadHint')
          : null;

      return (
        <section class="m-context-sheet" data-testid="selection-sheet">
          <div class="m-sheet-header">
            <div>
              <strong class="m-sheet-title" data-testid="unit-profession">
                {tSettlerProfession(p.profession, locale)}
              </strong>
              {pillLabel && (
                <span class={`m-status-pill ${!isOwn && p.isHostile ? 'is-hostile' : ''}`}>
                  {pillLabel}
                </span>
              )}
            </div>
            <button
              type="button"
              class="m-close-btn"
              data-testid="btn-close-selection"
              aria-label={t('m.sel.close')}
              onClick={() => store.commands.clearSelection()}
            >
              ✕
            </button>
          </div>

          {showHp && (
            <div class="m-hp-row">
              <div class="m-hp-track">
                <div class="m-hp-fill" style={{ width: `${hpPct}%` }} />
              </div>
              <small>
                {p.hp}/{p.maxHp} {t('m.sel.hp')}
              </small>
            </div>
          )}

          <div class="m-prod-card" data-testid="unit-inspector-card">
            {(p.profession === 'swordsman' || p.profession === 'archer') && (
              <div class="m-unit-row m-rank-row" data-testid="unit-rank-row">
                <span class="m-unit-rank-head">
                  <RankBadge rank={p.rank} size={20} />
                  <b>{tSoldierRank(p.rank, locale)}</b>
                </span>
                <span class="m-unit-stats">
                  {t('m.sel.dmg')} <b>{p.attackDamage}</b> · {t('m.sel.armor')}{' '}
                  <b>{p.armorPct}%</b>
                </span>
              </div>
            )}
            {(p.profession === 'swordsman' || p.profession === 'archer') && (
              <div class="m-vein-hint" data-testid="unit-rank-ability">
                {tSoldierRankAbility(p.rank, p.profession === 'swordsman' ? UnitKind.Swordsman : UnitKind.Bowman, locale)}
              </div>
            )}
            <div class="m-unit-row" data-testid="unit-type">
              <span class="m-prod-lbl">{t('m.sel.unitType')}</span>
              <span class="m-unit-val">
                <b>{tSettlerProfession(p.profession, locale)}</b>
                {p.workplaceKind !== null && (
                  <small class="m-muted">· {tBuildingName(p.workplaceKind, locale)}</small>
                )}
              </span>
            </div>
            <div class="m-unit-row" data-testid="unit-carrying">
              <span class="m-prod-lbl">{t('m.sel.unitCarrying')}</span>
              <span class="m-unit-val">
                {p.carrying !== null ? (
                  <span class="m-prod-chip" title={tResourceName(p.carrying, locale)}>
                    <ResourceIcon resource={p.carrying} size={13} />
                    <b>{tResourceName(p.carrying, locale)}</b>
                  </span>
                ) : (
                  <span class="m-unit-empty">{t('m.sel.carryingNothing')}</span>
                )}
              </span>
            </div>
            <div class="m-unit-row" data-testid="unit-activity">
              <span class="m-prod-lbl">{t('m.sel.unitActivity')}</span>
              <span class="m-unit-val">
                <b>{tUnitActivity(p.activity, locale)}</b>
              </span>
            </div>
          </div>

          {(u.hasCommandable ||
            ((p.kind === UnitKind.Geologist || p.kind === UnitKind.Scout) && !p.isHostile)) && (
            <div class="m-action-row">
              {u.hasCommandable && (
                <button
                  type="button"
                  class="m-action-btn"
                  onClick={() => store.commands.issueUnitStanceOrStop('stop')}
                >
                  ✋ {t('m.sel.stop')}
                </button>
              )}
              {(p.kind === UnitKind.Geologist || p.kind === UnitKind.Scout) && !p.isHostile && (
                <button
                  type="button"
                  class="m-action-btn"
                  data-testid="btn-recall-specialist"
                  onClick={() =>
                    store.commands.recallHQSpecialist(p.kind === UnitKind.Scout ? 'scout' : 'geologist')
                  }
                >
                  🏰 {t('m.sel.returnToCastle')}
                </button>
              )}
            </div>
          )}
        </section>
      );
    }

    return (
      <section class="m-context-sheet" data-testid="selection-sheet">
        <div class="m-sheet-header">
          <div>
            <strong class="m-sheet-title">{t('m.sel.squadTitle', { count: u.count })}</strong>
            {u.hasCommandable && <span class="m-status-pill">{t('m.sel.squadHint')}</span>}
          </div>
          <button
            type="button"
            class="m-close-btn"
            data-testid="btn-close-selection"
            aria-label={t('m.sel.close')}
            onClick={() => store.commands.clearSelection()}
          >
            ✕
          </button>
        </div>
        <div class="m-squad-chips">
          {u.swordsmen > 0 && <span>⚔️ {u.swordsmen}</span>}
          {u.archers > 0 && <span>🏹 {u.archers}</span>}
          {u.geologists > 0 && <span>⛏️ {u.geologists}</span>}
          {u.civilians > 0 && <span>👤 {u.civilians}</span>}
        </div>
        {u.hasCommandable && (
          <div class="m-action-row">
            <button
              type="button"
              class="m-action-btn"
              onClick={() => store.commands.issueUnitStanceOrStop('stop')}
            >
              ✋ {t('m.sel.stop')}
            </button>
          </div>
        )}
      </section>
    );
  }

  if (v) {
    const pct = Math.round((v.remaining / Math.max(1, v.maxAmount)) * 100);
    const isDepleted = v.remaining <= 0;
    const richnessLabel = isDepleted
      ? t('m.sel.veinDepleted')
      : v.richness >= 3
        ? t('m.sel.veinRich')
        : v.richness === 2
          ? t('m.sel.veinMedium')
          : t('m.sel.veinSmall');
    const barColor = isDepleted
      ? '#7e848c'
      : v.resource === ResourceType.Gold
        ? '#f4c44e'
        : v.resource === ResourceType.IronOre
          ? '#89b4e8'
          : v.resource === ResourceType.Sulfur
            ? '#d8d054'
            : '#9aa3ad';
    const mineKind = mineKindForMineral(v.resource);
    const isMineUnlocked =
      !state.campaign ||
      state.campaign.unlockedBuildings === null ||
      state.campaign.unlockedBuildings.includes(mineKind);
    const canBuildMine = v.ownedByLocal && !isDepleted && isMineUnlocked;

    return (
      <section class="m-context-sheet" data-testid="selection-sheet">
        <div class="m-sheet-header">
          <div class="m-vein-header-left">
            <ResourceIcon resource={v.resource} size={18} />
            <strong class="m-sheet-title" data-testid="vein-title">
              {tResourceName(v.resource, locale)} · {t('m.sel.oreVein')}
            </strong>
            <span class={`m-status-pill ${isDepleted ? 'is-depleted' : ''}`} data-testid="vein-richness">
              {richnessLabel}
            </span>
          </div>
          <button
            type="button"
            class="m-close-btn"
            data-testid="btn-close-selection"
            aria-label={t('m.sel.close')}
            onClick={() => store.commands.clearSelection()}
          >
            ✕
          </button>
        </div>

        <div class="m-prod-card" data-testid="vein-info">
          <div class="m-prod-top">
            <span>
              {t('m.sel.veinResource')}: <b>{tResourceName(v.resource, locale)}</b>
            </span>
            <span class="m-prod-eta" data-testid="vein-amount">
              {t('m.sel.veinAmount')}: <b>{v.remaining}/{v.maxAmount}</b> ({pct}%)
            </span>
          </div>
          <div class="m-prod-track">
            <div
              class="m-prod-fill"
              style={{ width: `${pct}%`, background: barColor }}
            />
          </div>
          <div class="m-vein-hint">
            {isDepleted
              ? t('m.sel.veinDepletedHint')
              : !v.ownedByLocal
                ? t('m.sel.veinOutsideTerritory')
                : t('m.sel.veinBonus')}
          </div>
        </div>

        <div class="m-action-row">
          {canBuildMine && (
            <button
              type="button"
              class="m-action-btn primary"
              data-testid="btn-build-vein-mine"
              onClick={() => store.commands.startPlaceBuilding(mineKind)}
            >
              ⛏️ {t('m.sel.buildMine', { mine: tBuildingName(mineKind, locale) })}
            </button>
          )}
          <button
            type="button"
            class="m-action-btn"
            data-testid="btn-send-geologist-vein"
            disabled={state.army.geologistStatus === 'missing'}
            onClick={() => store.commands.sendGeologistToTile(v.x, v.y)}
          >
            ⚒️ {t('m.sel.sendGeologist')}
          </button>
        </div>
      </section>
    );
  }

  const statusLabel = (s: 'ready' | 'active' | 'returning' | 'missing') => {
    switch (s) {
      case 'ready':
        return t('m.hq.status.ready');
      case 'active':
        return t('m.hq.status.active');
      case 'returning':
        return t('m.hq.status.returning');
      case 'missing':
        return t('m.hq.status.missing');
    }
  };

  if (mtn) {
    return (
      <section class="m-context-sheet" data-testid="selection-sheet">
        <div data-testid="mountain-panel">
          <div class="m-sheet-header">
            <div>
              <strong class="m-sheet-title">
                ⛰️ {t('m.sel.mountainTitle')} ({mtn.x}, {mtn.y})
              </strong>
              <span class="m-status-pill" data-testid="mountain-geo-status">
                {statusLabel(mtn.geologistStatus)}
              </span>
            </div>
            <button
              type="button"
              class="m-close-btn"
              data-testid="btn-close-selection"
              aria-label={t('m.sel.close')}
              onClick={() => store.commands.clearSelection()}
            >
              ✕
            </button>
          </div>
          <div class="m-prod-card">
            <div class="m-vein-hint">{t('m.sel.mountainHint')}</div>
          </div>
          <div class="m-action-row">
            <button
              type="button"
              class="m-action-btn primary"
              data-testid="btn-send-geologist"
              disabled={mtn.geologistStatus === 'missing'}
              onClick={() => store.commands.sendGeologistToSelectedMountain()}
            >
              ⛏️ {t('m.sel.sendGeologist')}
            </button>
            {mtn.geologistStatus === 'active' && (
              <button
                type="button"
                class="m-action-btn"
                data-testid="btn-recall-geologist"
                onClick={() => store.commands.recallHQSpecialist('geologist')}
              >
                🏰 {t('m.sel.returnToCastle')}
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  if (stone) {
    const canSend = stone.unexploredCount > 0 && stone.scoutStatus !== 'missing';
    return (
      <section class="m-context-sheet" data-testid="selection-sheet">
        <div data-testid="border-stone-panel">
          <div class="m-sheet-header">
            <div>
              <strong class="m-sheet-title">
                🧭 {t('m.sel.borderStoneTitle')} ({stone.x}, {stone.y})
              </strong>
              <span class="m-status-pill" data-testid="border-stone-scout-status">
                {statusLabel(stone.scoutStatus)}
              </span>
            </div>
            <button
              type="button"
              class="m-close-btn"
              data-testid="btn-close-selection"
              aria-label={t('m.sel.close')}
              onClick={() => store.commands.clearSelection()}
            >
              ✕
            </button>
          </div>
          <div class="m-prod-card">
            <div class="m-vein-hint" data-testid="border-stone-info">
              {stone.unexploredCount > 0
                ? t('m.sel.borderStoneInfo', {
                    radius: stone.radius,
                    count: stone.unexploredCount,
                  })
                : t('m.sel.borderStoneExplored')}
            </div>
          </div>
          <div class="m-action-row">
            <button
              type="button"
              class="m-action-btn primary"
              data-testid="btn-send-scout"
              disabled={!canSend}
              onClick={() => store.commands.sendScoutToSelectedBorderStone()}
            >
              🧭 {t('m.sel.sendScout')}
            </button>
            {stone.scoutStatus === 'active' && (
              <button
                type="button"
                class="m-action-btn"
                data-testid="btn-recall-scout"
                onClick={() => store.commands.recallHQSpecialist('scout')}
              >
                🏰 {t('m.sel.returnToCastle')}
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  return null;
}
