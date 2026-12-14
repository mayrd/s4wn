import { BuildSubTab, GameStore, GameStoreState } from '../app/GameStore';
import { BuildingType, ResourceType, buildCost } from '../economy/types';
import { BUILD_MENU_ITEMS, BUILD_SUBTAB_ORDER } from '../economy/buildCategories';
import { getDecorationsForNation } from '../game/Decorations';
import { ResourceIcon } from './ResourceIcon';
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

  const canAfford = (kind: BuildingType) =>
    buildCost(kind).every((c) => (state.resources[c.resource] ?? 0) >= c.amount);

  const list = sub === 'decor' ? [] : BUILD_MENU_ITEMS[sub];

  const decorList = getDecorationsForNation(state.nation);

  return (
    <section class="m-drawer" data-testid="build-drawer">
      <div class="m-subtabs">
        {SUBTABS.map((tab) => (
          <button
            type="button"
            key={tab.id}
            class={`m-pill-tab ${sub === tab.id ? 'active' : ''}`}
            data-testid={`build-subtab-${tab.id}`}
            onClick={() => store.update({ buildSubTab: tab.id })}
          >
            {t(tab.labelKey)}
          </button>
        ))}
      </div>

      {sub !== 'decor' ? (
        <div class="m-build-grid">
          {list.map((opt) => {
            const costs = buildCost(opt.kind);
            const affordable = canAfford(opt.kind);
            return (
              <button
                type="button"
                key={opt.kind}
                class={`m-build-card ${affordable ? '' : 'dim'}`}
                data-testid={`build-btn-${opt.kind}`}
                onClick={() => store.commands.startPlaceBuilding(opt.kind)}
              >
                <div class="m-build-head">
                  <span class="m-build-emoji">{opt.icon}</span>
                  <span class="m-build-name">{tBuildingName(opt.kind, locale)}</span>
                </div>
                <div class="m-cost-row">
                  {costs.map((c) => (
                    <span class="m-cost-chip" key={c.resource}>
                      <ResourceIcon resource={c.resource} size={13} />
                      <span>{c.amount}</span>
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div class="m-build-grid">
          {decorList.map((d) => {
            const ok =
              (state.resources[ResourceType.Planks] ?? 0) >= d.cost.planks &&
              (state.resources[ResourceType.Stone] ?? 0) >= d.cost.stone &&
              (state.resources[ResourceType.Gold] ?? 0) >= d.cost.gold;
            return (
              <button
                type="button"
                key={d.tier}
                class={`m-build-card ${ok ? '' : 'dim'}`}
                onClick={() => store.commands.startPlaceDecoration(d.tier)}
              >
                <div class="m-build-head">
                  <span class="m-build-emoji">
                    {d.tier === 'small' ? '🌸' : d.tier === 'medium' ? '⛲' : '🏛️'}
                  </span>
                  <span class="m-build-name">{d.names[locale] ?? d.names.en}</span>
                </div>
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
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
