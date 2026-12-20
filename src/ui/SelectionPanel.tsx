import { useEffect, useState } from 'preact/hooks';
import { GameStore, GameStoreState } from '../app/GameStore';
import { BuildingType } from '../economy/types';
import { getBuildingInfluenceRadius } from '../game/BuildCapabilities';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName, tBuildingStatus, tResourceName } from '../i18n/gameNames';
import { ResourceIcon } from './ResourceIcon';

export function SelectionPanel({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const [confirmDemolish, setConfirmDemolish] = useState(false);

  const b = state.selectedBuilding;
  const u = state.selectedUnits;
  useEffect(() => {
    setConfirmDemolish(false);
  }, [b?.index]);
  if (!b && !u) return null;

  if (b) {
    const isOwn = b.ownerId === state.localPlayerId;
    const isComplete = b.constructionProgress >= 1.0;
    const hasWorkArea = isOwn && isComplete && getBuildingInfluenceRadius(b.kind) > 0;
    const isBarracks = isOwn && isComplete && b.kind === BuildingType.Barracks;
    const canGarrison = isOwn && isComplete && b.garrisonCap > 0;
    const canDemolish = isOwn && b.kind !== BuildingType.Castle;
    const hpPct = Math.round((b.hp / Math.max(1, b.maxHp)) * 100);
    const prod = isOwn ? b.production : null;
    const prodStateLabel = prod
      ? prod.activityState === 'producing'
        ? t('m.sel.prodProducing')
        : prod.activityState === 'idle'
          ? t('m.sel.prodIdle')
          : tBuildingStatus(prod.status, locale)
      : null;

    return (
      <section class="m-context-sheet" data-testid="selection-sheet">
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
    return (
      <section class="m-context-sheet" data-testid="selection-sheet">
        <div class="m-sheet-header">
          <div>
            <strong class="m-sheet-title">{t('m.sel.squadTitle', { count: u.count })}</strong>
            <span class="m-status-pill">{t('m.sel.squadHint')}</span>
          </div>
          <button
            type="button"
            class="m-close-btn"
            data-testid="btn-close-selection"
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
      </section>
    );
  }

  return null;
}
