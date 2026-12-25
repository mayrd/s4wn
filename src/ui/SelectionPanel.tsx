import { useEffect, useState } from 'preact/hooks';
import { GameStore, GameStoreState } from '../app/GameStore';
import { BuildingType, ResourceType } from '../economy/types';
import { hasOutdoorWorkArea } from '../game/BuildCapabilities';
import { mineKindForMineral } from '../game/GeologistSystem';
import { buildingHousingCapacity, isResidenceBuilding } from '../game/HousingSystem';
import { useTranslation } from '../i18n/i18n';
import {
  tBuildingName,
  tBuildingStatus,
  tResourceName,
  tSettlerProfession,
  tUnitActivity,
} from '../i18n/gameNames';
import { ResourceIcon, SettlerIcon } from './ResourceIcon';

export function SelectionPanel({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const [confirmDemolish, setConfirmDemolish] = useState(false);

  const b = state.selectedBuilding;
  const u = state.selectedUnits;
  const v = state.selectedVein;
  useEffect(() => {
    setConfirmDemolish(false);
  }, [b?.index]);
  if (!b && !u && !v) return null;

  if (b) {
    const isOwn = b.ownerId === state.localPlayerId;
    const isComplete = b.constructionProgress >= 1.0;
    const hasWorkArea = isOwn && isComplete && hasOutdoorWorkArea(b.kind);
    const isBarracks = isOwn && isComplete && b.kind === BuildingType.Barracks;
    const canGarrison = isOwn && isComplete && b.garrisonCap > 0;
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
      <section class={`m-context-sheet ${storageInv ? 'is-storage' : ''}`} data-testid="selection-sheet">
        <div class="m-sheet-header">
          <div>
            <strong class="m-sheet-title">{tBuildingName(b.kind, locale)}</strong>
            <span class="m-status-pill">
              {isComplete
                ? prodStateLabel ?? tBuildingStatus(b.status, locale)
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

        {isOwn && (
          <div class="m-action-row">
            {isComplete && (
              <button
                type="button"
                class="m-action-btn"
                onClick={() => store.commands.toggleSelectedBuildingPause()}
              >
                {b.isPaused ? `▶ ${t('m.sel.resume')}` : `⏸ ${t('m.sel.pause')}`}
              </button>
            )}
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

        {!isOwn && b.isHostile && (
          <div class="m-action-row">
            <button
              type="button"
              class="m-action-btn danger"
              data-testid="btn-attack-building"
              onClick={() => store.commands.attackSelectedBuilding()}
            >
              ⚔️ {t('m.sel.attackNearest')}
            </button>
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
      const showHp = p.isCommandable || p.hp < p.maxHp;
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

          {u.hasCommandable && (
            <div class="m-action-row">
              <button
                type="button"
                class="m-action-btn primary"
                onClick={() => store.commands.issueUnitStanceOrStop('attack_move_nearest')}
              >
                ⚔️ {t('m.sel.attackNearest')}
              </button>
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
              class="m-action-btn primary"
              onClick={() => store.commands.issueUnitStanceOrStop('attack_move_nearest')}
            >
              ⚔️ {t('m.sel.attackNearest')}
            </button>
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

        {canBuildMine && (
          <div class="m-action-row">
            <button
              type="button"
              class="m-action-btn primary"
              data-testid="btn-build-vein-mine"
              onClick={() => store.commands.startPlaceBuilding(mineKind)}
            >
              ⛏️ {t('m.sel.buildMine', { mine: tBuildingName(mineKind, locale) })}
            </button>
          </div>
        )}
      </section>
    );
  }

  return null;
}
