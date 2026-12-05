import { useState } from 'preact/hooks';
import { GameSnapshot, GameCommands } from '../app/GameStore';
import { NATION_META } from '../app/AssetManifest';
import {
  BuildingType,
  buildCost,
  buildingInputs,
  buildingOutputs,
  buildingName,
  ResourceType,
} from '../economy/types';
import { getSpellsForNation } from '../game/MagicSystem';
import { getWarMachineLabel } from '../game/MilitaryWarfare';
import { getDecorationsForNation } from '../game/Decorations';
import { countBuildingsByKind } from '../game/OverviewFilter';
import { UnitKind } from '../game/types';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName, tResourceName } from '../i18n/gameNames';
import { ResourceIcon, SettlerIcon } from './ResourceIcon';

type TabId = 'basic' | 'food' | 'mining' | 'military' | 'divine' | 'decor' | 'recruit';

const BUILDING_TABS: Record<Exclude<TabId, 'recruit' | 'divine' | 'decor'>, BuildingType[]> = {
  basic: [
    BuildingType.Woodcutter,
    BuildingType.Sawmill,
    BuildingType.Stonecutter,
    BuildingType.StorageYard,
    BuildingType.Marketplace,
    BuildingType.SmallResidence,
    BuildingType.LandingDock,
    BuildingType.Shipyard,
  ],
  food: [
    BuildingType.Farm,
    BuildingType.Mill,
    BuildingType.Bakery,
    BuildingType.Fisherman,
  ],
  mining: [
    BuildingType.CoalMine,
    BuildingType.IronOreMine,
    BuildingType.GoldMine,
    BuildingType.IronSmelter,
    BuildingType.GoldSmelter,
  ],
  military: [
    BuildingType.Toolsmith,
    BuildingType.Weaponsmith,
    BuildingType.Barracks,
    BuildingType.GuardTower,
    BuildingType.Fortress,
  ],
};

interface BuildPanelProps {
  snapshot: GameSnapshot;
  commands: GameCommands;
}

export function BuildPanel({ snapshot, commands }: BuildPanelProps) {
  const { locale, t } = useTranslation();
  const [tab, setTab] = useState<TabId>('basic');

  const hasRes = (res: ResourceType, amount: number): boolean =>
    (snapshot.resources[res] ?? 0) >= amount;

  const canAfford = (kind: BuildingType): boolean => {
    for (const c of buildCost(kind)) {
      if (!hasRes(c.resource, c.amount)) return false;
    }
    return true;
  };

  const renderBuildingCosts = (kind: BuildingType) => {
    const costs = buildCost(kind);
    if (costs.length === 0) {
      return <span class="build-cost">{t('recruit.free')}</span>;
    }
    return (
      <span class="build-cost build-cost-row">
        {costs.map((c) => {
          const ok = hasRes(c.resource, c.amount);
          const rName = tResourceName(c.resource, locale);
          return (
            <span key={c.resource} class={`cost-chip ${ok ? '' : 'cost-missing'}`} title={rName}>
              <ResourceIcon resource={c.resource} size={12} title={rName} />
              <span>{c.amount}</span>
            </span>
          );
        })}
      </span>
    );
  };

  const buildTooltip = (kind: BuildingType): string => {
    const parts: string[] = [tBuildingName(kind, locale)];
    const ins = buildingInputs(kind);
    const outs = buildingOutputs(kind);
    if (ins.length > 0 || outs.length > 0) {
      const inStr = ins.length > 0
        ? ins.map((i) => `${i.amount} ${tResourceName(i.resource, locale)}`).join(' + ')
        : t('sel.naturalNone');
      const outStr = outs.map((o) => `${o.amount} ${tResourceName(o.resource, locale)}`).join(' + ');
      parts.push(`${inStr} → ${outStr}`);
    }
    if (kind === BuildingType.StorageYard || kind === BuildingType.Storehouse) {
      parts.push(t('sel.storageSummary', { stored: 0, cap: 50 }));
    } else if (kind === BuildingType.SmallResidence) {
      parts.push(t('sel.housingBonus', { cap: 8 }));
    } else if (kind === BuildingType.MediumResidence) {
      parts.push(t('sel.housingBonus', { cap: 14 }));
    } else if (kind === BuildingType.LargeResidence) {
      parts.push(t('sel.housingBonus', { cap: 24 }));
    } else if (kind === BuildingType.GuardTower) {
      parts.push(t('sel.garrisonInfo', { count: 0, max: 4 }));
    } else if (kind === BuildingType.Fortress) {
      parts.push(t('sel.garrisonInfo', { count: 0, max: 8 }));
    }
    return parts.join(' · ');
  };

  const renderCostChips = (
    items: Array<{ resource: ResourceType; amount: number }>,
    needsSettler = false,
  ) => (
    <span class="build-cost build-cost-row">
      {needsSettler && (
        <span
          class={`cost-chip ${snapshot.freeSettlers >= 1 ? '' : 'cost-missing'}`}
          title={t('recruit.needsSettler')}
        >
          <SettlerIcon size={12} />
          <span>1</span>
        </span>
      )}
      {items.map((it) => {
        const ok = hasRes(it.resource, it.amount);
        const rName = tResourceName(it.resource, locale);
        return (
          <span key={it.resource} class={`cost-chip ${ok ? '' : 'cost-missing'}`} title={rName}>
            <ResourceIcon resource={it.resource} size={12} title={rName} />
            <span>{it.amount}</span>
          </span>
        );
      })}
    </span>
  );

  const buildingsForTab = (tId: Exclude<TabId, 'recruit' | 'divine' | 'decor'>): BuildingType[] => {
    if (tId === 'food') {
      if (snapshot.nation === 'vikings') {
        return [BuildingType.Farm, BuildingType.Apiary, BuildingType.MeadMaker, BuildingType.Fisherman];
      }
      if (snapshot.nation === 'mayans') {
        return [BuildingType.Farm, BuildingType.AgaveFarm, BuildingType.Distillery, BuildingType.Fisherman];
      }
      if (snapshot.nation === 'trojans') {
        return [BuildingType.TrojanFarm, BuildingType.OilPress, BuildingType.PowderMill, BuildingType.Fisherman];
      }
      if (snapshot.nation === 'dark') {
        return [BuildingType.MushroomFarm, BuildingType.DarkGarden, BuildingType.DarkTemple];
      }
    }
    return BUILDING_TABS[tId];
  };

  const divineBuildings: BuildingType[] = [
    BuildingType.SmallTemple,
    BuildingType.LargeTemple,
    BuildingType.Healer,
    ...(snapshot.nation === 'romans' ? [BuildingType.Vineyard] : []),
  ];

  const spells = getSpellsForNation(snapshot.nation);
  const decorations = getDecorationsForNation(snapshot.nation);
  const nationMeta = NATION_META[snapshot.nation];
  const shortLabel = nationMeta.label.replace(' Tribe', '');
  const hasFreeSettler = snapshot.freeSettlers >= 1;
  const ownedCounts = countBuildingsByKind(snapshot.buildingOverview);

  return (
    <aside class="build-panel" data-testid="build-panel">
      <div class="tab-row">
        {(['basic', 'food', 'mining', 'military', 'divine', 'decor', 'recruit'] as TabId[]).map((id) => (
          <button
            key={id}
            class={`tab-btn ${tab === id ? 'active' : ''}`}
            data-testid={`tab-${id}`}
            onClick={() => setTab(id)}
          >
            {t(`tab.${id}`)}
          </button>
        ))}
      </div>

      <div class="build-list">
        {tab === 'recruit' ? (
          <>
            <button
              class="build-item"
              data-testid="recruit-swordsman"
              disabled={!hasFreeSettler || !hasRes(ResourceType.Weapons, 1)}
              title={!hasFreeSettler ? t('recruit.needsSettler') : t('recruit.costWeapon')}
              onClick={() => commands.recruitUnit(UnitKind.Swordsman)}
            >
              <span class="build-name">{nationMeta.warriorName}</span>
              {renderCostChips([{ resource: ResourceType.Weapons, amount: 1 }], true)}
            </button>
            <button
              class="build-item"
              data-testid="recruit-bowman"
              disabled={!hasFreeSettler || !hasRes(ResourceType.Weapons, 1)}
              title={!hasFreeSettler ? t('recruit.needsSettler') : t('recruit.costWeapon')}
              onClick={() => commands.recruitUnit(UnitKind.Bowman)}
            >
              <span class="build-name">{t('recruit.bowman', { nation: shortLabel })}</span>
              {renderCostChips([{ resource: ResourceType.Weapons, amount: 1 }], true)}
            </button>
            <button
              class="build-item"
              data-testid="recruit-pioneer"
              onClick={() => commands.recruitUnit(UnitKind.Pioneer)}
            >
              <span class="build-name">{t('recruit.pioneer')}</span>
              <span class="build-cost">{t('recruit.free')}</span>
            </button>
            <button
              class="build-item"
              data-testid="recruit-geologist"
              disabled={!hasFreeSettler || !hasRes(ResourceType.Tools, 1)}
              title={!hasFreeSettler ? t('recruit.needsSettler') : t('recruit.costTool')}
              onClick={() => commands.recruitUnit(UnitKind.Geologist)}
            >
              <span class="build-name">{t('recruit.geologist')}</span>
              {renderCostChips([{ resource: ResourceType.Tools, amount: 1 }], true)}
            </button>
            <button
              class="build-item"
              data-testid="recruit-thief"
              disabled={!hasFreeSettler || !hasRes(ResourceType.Tools, 1)}
              title={!hasFreeSettler ? t('recruit.needsSettler') : t('recruit.costTool')}
              onClick={() => commands.recruitUnit(UnitKind.Thief)}
            >
              <span class="build-name">{t('recruit.thief')}</span>
              {renderCostChips([{ resource: ResourceType.Tools, amount: 1 }], true)}
            </button>
            <button
              class="build-item"
              data-testid="recruit-gardener"
              disabled={!hasFreeSettler || !hasRes(ResourceType.Tools, 1)}
              title={!hasFreeSettler ? t('recruit.needsSettler') : t('recruit.costTool')}
              onClick={() => commands.recruitUnit(UnitKind.Gardener)}
            >
              <span class="build-name">{t('recruit.gardener')}</span>
              {renderCostChips([{ resource: ResourceType.Tools, amount: 1 }], true)}
            </button>
            <button
              class="build-item"
              data-testid="recruit-squad-leader"
              disabled={!hasFreeSettler || !hasRes(ResourceType.Gold, 1) || !hasRes(ResourceType.Weapons, 1)}
              title={!hasFreeSettler ? t('recruit.needsSettler') : undefined}
              onClick={() => commands.recruitUnit(UnitKind.SquadLeader)}
            >
              <span class="build-name">{t('recruit.squadLeader')}</span>
              {renderCostChips(
                [
                  { resource: ResourceType.Gold, amount: 1 },
                  { resource: ResourceType.Weapons, amount: 1 },
                ],
                true,
              )}
            </button>
            <button
              class="build-item"
              data-testid="recruit-war-machine"
              disabled={!hasRes(ResourceType.Planks, 3) || !hasRes(ResourceType.IronIngots, 2)}
              onClick={() => commands.recruitUnit(UnitKind.WarMachine)}
            >
              <span class="build-name">🏹 {getWarMachineLabel(snapshot.nation)}</span>
              {renderCostChips([
                { resource: ResourceType.Planks, amount: 3 },
                { resource: ResourceType.IronIngots, amount: 2 },
              ])}
            </button>
            <button
              class="build-item"
              data-testid="recruit-donkey-cart"
              disabled={!hasRes(ResourceType.Planks, 2) || !hasRes(ResourceType.Tools, 1)}
              onClick={() => commands.recruitUnit(UnitKind.DonkeyCart)}
            >
              <span class="build-name">{t('recruit.donkeyCart')}</span>
              {renderCostChips([
                { resource: ResourceType.Planks, amount: 2 },
                { resource: ResourceType.Tools, amount: 1 },
              ])}
            </button>
          </>
        ) : tab === 'divine' ? (
          <>
            {spells.map((sp) => (
              <button
                key={sp.id}
                class="build-item"
                data-testid={`spell-${sp.id}`}
                disabled={snapshot.mana < sp.manaCost}
                onClick={() => commands.castSpell(sp.id)}
              >
                <span class="build-name">{sp.name}</span>
                <span class="build-cost" style={{ color: '#d8b4ff' }}>
                  {sp.manaCost} {t('top.mana')} · {sp.description}
                </span>
              </button>
            ))}
            {divineBuildings.map((kind) => {
              const selected = snapshot.placingBuilding === kind;
              const affordable = canAfford(kind);
              const owned = ownedCounts[kind] ?? 0;
              return (
                <button
                  key={kind}
                  class={`build-item ${selected ? 'selected' : ''}`}
                  data-testid={`build-${buildingName(kind)}`}
                  disabled={!affordable}
                  title={buildTooltip(kind)}
                  onClick={() => commands.setPlacingBuilding(selected ? null : kind)}
                >
                  <span class="build-name">
                    {tBuildingName(kind, locale)}
                    {owned > 0 && (
                      <small
                        data-testid={`build-count-${buildingName(kind)}`}
                        style={{
                          marginLeft: '5px',
                          padding: '0 4px',
                          borderRadius: '4px',
                          background: 'rgba(212, 169, 92, 0.22)',
                          color: '#ffe082',
                          fontSize: '0.66rem',
                          fontWeight: 700,
                        }}
                      >
                        ×{owned}
                      </small>
                    )}
                  </span>
                  {renderBuildingCosts(kind)}
                </button>
              );
            })}
          </>
        ) : tab === 'decor' ? (
          decorations.map((spec) => {
            const selected = snapshot.placingDecoration === spec.tier;
            const affordable =
              hasRes(ResourceType.Planks, spec.cost.planks) &&
              hasRes(ResourceType.Stone, spec.cost.stone) &&
              hasRes(ResourceType.Gold, spec.cost.gold);
            return (
              <button
                key={spec.tier}
                class={`build-item ${selected ? 'selected' : ''}`}
                data-testid={`decor-${spec.tier}`}
                disabled={!affordable}
                title={t('decor.combatBonusHint', { bonus: spec.combatBonus })}
                onClick={() => commands.setPlacingDecoration(selected ? null : spec.tier)}
              >
                <span class="build-name">
                  🏛️ {spec.names[locale]} <small style={{ color: '#f6d57a' }}>+{spec.combatBonus}⚔️</small>
                </span>
                {renderCostChips([
                  { resource: ResourceType.Planks, amount: spec.cost.planks },
                  { resource: ResourceType.Stone, amount: spec.cost.stone },
                  { resource: ResourceType.Gold, amount: spec.cost.gold },
                ])}
              </button>
            );
          })
        ) : (
          buildingsForTab(tab).map((kind) => {
            const selected = snapshot.placingBuilding === kind;
            const affordable = canAfford(kind);
            const owned = ownedCounts[kind] ?? 0;
            return (
              <button
                key={kind}
                class={`build-item ${selected ? 'selected' : ''}`}
                data-testid={`build-${buildingName(kind)}`}
                disabled={!affordable}
                title={buildTooltip(kind)}
                onClick={() => commands.setPlacingBuilding(selected ? null : kind)}
              >
                <span class="build-name">
                  {tBuildingName(kind, locale)}
                  {owned > 0 && (
                    <small
                      data-testid={`build-count-${buildingName(kind)}`}
                      style={{
                        marginLeft: '5px',
                        padding: '0 4px',
                        borderRadius: '4px',
                        background: 'rgba(212, 169, 92, 0.22)',
                        color: '#ffe082',
                        fontSize: '0.66rem',
                        fontWeight: 700,
                      }}
                    >
                      ×{owned}
                    </small>
                  )}
                </span>
                {renderBuildingCosts(kind)}
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
