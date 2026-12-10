import { BuildSubTab, GameStore, GameStoreState } from '../app/GameStore';
import { BuildingType, ResourceType, buildCost } from '../economy/types';
import { getDecorationsForNation } from '../game/Decorations';
import { ResourceIcon } from './ResourceIcon';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName } from '../i18n/gameNames';

interface BuildingOption {
  kind: BuildingType;
  icon: string;
}

const RAW_BUILDINGS: BuildingOption[] = [
  { kind: BuildingType.Woodcutter, icon: '🪓' },
  { kind: BuildingType.Forester, icon: '🌲' },
  { kind: BuildingType.Sawmill, icon: '🪚' },
  { kind: BuildingType.Stonecutter, icon: '⛏️' },
  { kind: BuildingType.CoalMine, icon: '⚫' },
  { kind: BuildingType.IronOreMine, icon: '🪨' },
  { kind: BuildingType.GoldMine, icon: '✨' },
];

const FOOD_CRAFT_BUILDINGS: BuildingOption[] = [
  { kind: BuildingType.Fisherman, icon: '🐟' },
  { kind: BuildingType.Waterworks, icon: '💧' },
  { kind: BuildingType.Farm, icon: '🌾' },
  { kind: BuildingType.Mill, icon: '🌬️' },
  { kind: BuildingType.Bakery, icon: '🍞' },
  { kind: BuildingType.Butcher, icon: '🥩' },
  { kind: BuildingType.IronSmelter, icon: '🔥' },
  { kind: BuildingType.GoldSmelter, icon: '🪙' },
  { kind: BuildingType.Toolsmith, icon: '🔨' },
  { kind: BuildingType.Weaponsmith, icon: '⚔️' },
];

const TOWN_WAR_BUILDINGS: BuildingOption[] = [
  { kind: BuildingType.SmallResidence, icon: '🏠' },
  { kind: BuildingType.MediumResidence, icon: '🏘️' },
  { kind: BuildingType.StorageYard, icon: '📦' },
  { kind: BuildingType.GuardTower, icon: '🗼' },
  { kind: BuildingType.Fortress, icon: '🏰' },
  { kind: BuildingType.Barracks, icon: '🛡️' },
  { kind: BuildingType.Healer, icon: '💚' },
];

const SUBTABS: Array<{ id: BuildSubTab; label: string }> = [
  { id: 'raw', label: 'Raw' },
  { id: 'food', label: 'Food & Craft' },
  { id: 'settlement', label: 'Town & War' },
  { id: 'decor', label: 'Decor & Road' },
];

export function BuildPanel({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale } = useTranslation();
  const sub = state.buildSubTab;

  const canAfford = (kind: BuildingType) =>
    buildCost(kind).every((c) => (state.resources[c.resource] ?? 0) >= c.amount);

  const list =
    sub === 'raw' ? RAW_BUILDINGS : sub === 'food' ? FOOD_CRAFT_BUILDINGS : TOWN_WAR_BUILDINGS;

  const decorList = getDecorationsForNation(state.nation);

  return (
    <section class="m-drawer" data-testid="build-drawer">
      <div class="m-subtabs">
        {SUBTABS.map((t) => (
          <button
            type="button"
            key={t.id}
            class={`m-pill-tab ${sub === t.id ? 'active' : ''}`}
            onClick={() => store.update({ buildSubTab: t.id })}
          >
            {t.label}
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
          <button
            type="button"
            class="m-build-card"
            data-testid="build-btn-road"
            onClick={() => store.commands.startPaveRoad()}
          >
            <div class="m-build-head">
              <span class="m-build-emoji">🛣️</span>
              <span class="m-build-name">Stone Road</span>
            </div>
            <div class="m-cost-row">
              <span class="m-cost-chip">+25% speed · Drag</span>
            </div>
          </button>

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
