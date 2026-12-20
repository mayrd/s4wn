import { useState } from 'preact/hooks';
import { GameStore, GameStoreState } from '../app/GameStore';
import { useTranslation } from '../i18n/i18n';
import type { TranslationKey } from '../i18n/translations';

export function CampaignHud({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(false);
  const c = state.campaign;
  if (!c) return null;

  const isEnemyHeld = c.gateOwnerId !== 0 && !c.gateCaptured && c.gateOwnerId !== state.localPlayerId;

  return (
    <aside
      class={`m-campaign-hud ${collapsed ? 'collapsed' : ''}`}
      data-testid="campaign-hud"
    >
      <div class="m-campaign-hud-head">
        <button
          type="button"
          class="m-campaign-toggle"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
        >
          <span class="m-campaign-badge">
            {t('m.campaign.chapterLabel', { n: c.missionOrder })}
            {c.stageCount > 1 ? ` · ${c.stageIndex + 1}/${c.stageCount}` : ''}
          </span>
          <b class="m-campaign-stage-title" data-testid="campaign-stage-title">
            {t(c.stageTitleKey as TranslationKey)}
          </b>
          <span class="m-campaign-caret">{collapsed ? '▾' : '▴'}</span>
        </button>
        <button
          type="button"
          class={`m-gate-btn ${c.gateCaptured ? 'gold' : isEnemyHeld ? 'enemy' : ''}`}
          data-testid="btn-focus-gate"
          onClick={() => store.commands.focusTile(c.gateX, c.gateY)}
          title={t('m.campaign.jumpGate')}
        >
          ⛩️ {t('m.campaign.jumpGate')}
        </button>
      </div>

      {!collapsed && (
        <div class="m-campaign-hud-body">
          <div class="m-campaign-hint">{t(c.hintKey as TranslationKey)}</div>
          <div class="m-campaign-objs">
            {c.objectives.map((obj) => (
              <span
                key={obj.id}
                class={`m-obj-pill ${obj.done ? 'done' : ''}`}
                data-testid={`campaign-obj-${obj.id}`}
              >
                {obj.done ? '✓' : '○'} {t(obj.labelKey as TranslationKey)}{' '}
                <b>
                  {obj.current}/{obj.target}
                </b>
              </span>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
