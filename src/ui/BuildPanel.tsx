import { BuildSubTab, GameStore, GameStoreState } from '../app/GameStore';
import { BuildingType, ResourceType, buildCost } from '../economy/types';
import { BUILD_SUBTAB_ORDER, getBuildMenuItems } from '../economy/buildCategories';
import { getDecorationsForNation } from '../game/Decorations';
import { getBuildingUnlockStage } from '../game/CampaignMissions';
import { buildingHousingCapacity } from '../game/HousingSystem';
import { ResourceIcon, SettlerIcon } from './ResourceIcon';
import { useTranslation } from '../i18n/i18n';
import type { TranslationKey } from '../i18n/translations';
import { tBuildingName } from '../i18n/gameNames';

const SUBTAB_LABEL_KEYS: Record<BuildSubTab, TranslationKey> = {
  raw: 'm.build.tab.raw',
  food: 'm.build.tab.food',
  smiths: 'm.build.tab.smiths',
  settlement: 'm.build.tab.settlement',
  military: 'm.build.tab.military',
  decor: 'm.build.tab.decor',
};

const SUBTABS: Array<{ id: BuildSubTab; labelKey: TranslationKey }> = BUILD_SUBTAB_ORDER.map(
  (id) => ({ id, labelKey: SUBTAB_LABEL_KEYS[id] }),
);

export function BuildPanel({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const sub = state.buildSubTab;
  const unlockedSet =
    state.campaign && state.campaign.unlockedBuildings !== null
      ? new Set(state.campaign.unlockedBuildings)
      : null;
  const decorLocked = Boolean(state.campaign && !state.campaign.decorationsUnlocked);

  const isBuildingLocked = (kind: BuildingType) =>
    unlockedSet !== null && !unlockedSet.has(kind);

  const isTabLocked = (id: BuildSubTab) => {
    if (!unlockedSet) return false;
    if (id === 'decor') return decorLocked;
    return getBuildMenuItems(id, state.nation).every((item) => !unlockedSet.has(item.kind));
  };

  const list = sub === 'decor' ? [] : getBuildMenuItems(sub, state.nation);

  const decorList = getDecorationsForNation(state.nation);

  return (
    <section class="m-drawer" data-testid="build-drawer">
      <div class="m-subtabs">
        {SUBTABS.map((tab) => {
          const locked = isTabLocked(tab.id);
          return (
            <button
              type="button"
              key={tab.id}
              class={`m-pill-tab ${sub === tab.id ? 'active' : ''} ${locked ? 'locked' : ''}`}
              data-testid={`build-subtab-${tab.id}`}
              onClick={() => store.update({ buildSubTab: tab.id })}
            >
              {locked ? '🔒 ' : ''}
              {t(tab.labelKey)}
            </button>
          );
        })}
      </div>

      {sub !== 'decor' ? (
        <div class="m-build-grid">
          {list.map((opt) => {
            const locked = isBuildingLocked(opt.kind);
            const unlockStage =
              locked && state.campaign
                ? getBuildingUnlockStage(opt.kind, state.campaign.missionId)
                : 1;
            const costs = buildCost(opt.kind);
            const housingBonus = buildingHousingCapacity(opt.kind);
            return (
              <button
                type="button"
                key={opt.kind}
                class={`m-build-card ${locked ? 'locked' : ''}`}
                data-testid={`build-btn-${opt.kind}`}
                data-locked={locked ? 'true' : 'false'}
                onClick={() => {
                  if (locked) {
                    store.showToast(t('m.campaign.lockedToast', { stage: unlockStage }));
                  } else {
                    store.commands.startPlaceBuilding(opt.kind);
                  }
                }}
              >
                <div class="m-build-head">
                  <span class="m-build-emoji">{locked ? '🔒' : opt.icon}</span>
                  <span class="m-build-name">{tBuildingName(opt.kind, locale)}</span>
                </div>
                {locked ? (
                  <div class="m-cost-row">
                    <span class="m-lock-chip">
                      {t('m.campaign.lockedStage', { stage: unlockStage })}
                    </span>
                  </div>
                ) : (
                  <div class="m-cost-row">
                    {costs.map((c) => {
                      const missing = (state.resources[c.resource] ?? 0) < c.amount;
                      return (
                        <span
                          class={`m-cost-chip ${missing ? 'missing' : ''}`}
                          key={c.resource}
                        >
                          <ResourceIcon resource={c.resource} size={13} />
                          <span>{c.amount}</span>
                        </span>
                      );
                    })}
                    {housingBonus > 0 && (
                      <span
                        class="m-cost-chip m-housing-chip"
                        data-testid={`build-housing-${opt.kind}`}
                      >
                        <SettlerIcon size={12} />
                        <span>+{housingBonus}</span>
                      </span>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div class="m-build-grid">
          {decorList.map((d) => {
            const ok =
              !decorLocked &&
              (state.resources[ResourceType.Planks] ?? 0) >= d.cost.planks &&
              (state.resources[ResourceType.Stone] ?? 0) >= d.cost.stone &&
              (state.resources[ResourceType.Gold] ?? 0) >= d.cost.gold;
            return (
              <button
                type="button"
                key={d.tier}
                class={`m-build-card ${decorLocked ? 'locked' : ok ? '' : 'dim'}`}
                data-locked={decorLocked ? 'true' : 'false'}
                onClick={() => {
                  if (decorLocked) {
                    store.showToast(t('m.campaign.lockedToast', { stage: 5 }));
                  } else {
                    store.commands.startPlaceDecoration(d.tier);
                  }
                }}
              >
                <div class="m-build-head">
                  <span class="m-build-emoji">
                    {decorLocked
                      ? '🔒'
                      : d.tier === 'small'
                        ? '🌸'
                        : d.tier === 'medium'
                          ? '⛲'
                          : '🏛️'}
                  </span>
                  <span class="m-build-name">{d.names[locale] ?? d.names.en}</span>
                </div>
                {decorLocked ? (
                  <div class="m-cost-row">
                    <span class="m-lock-chip">{t('m.campaign.lockedStage', { stage: 5 })}</span>
                  </div>
                ) : (
                  <div class="m-cost-row">
                    <span class="m-cost-chip">+{d.combatBonus}% ⚔️</span>
                    <span class="m-cost-chip">
                      <ResourceIcon resource={ResourceType.Stone} size={12} />
                      {d.cost.stone}
                    </span>
                    <span class="m-cost-chip">
                      <ResourceIcon resource={ResourceType.Gold} size={12} />
                      {d.cost.gold}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
