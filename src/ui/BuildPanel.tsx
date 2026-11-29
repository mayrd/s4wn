import { useState } from 'preact/hooks';
import { GameSnapshot, GameCommands } from '../app/GameStore';
import { NATION_META } from '../app/AssetManifest';
import { BuildingType, buildCost, buildingName, resourceName, ResourceType } from '../economy/types';
import { getSpellsForNation } from '../game/MagicSystem';
import { UnitKind } from '../game/types';

type TabId = 'basic' | 'food' | 'mining' | 'military' | 'divine' | 'recruit';

const BUILDING_TABS: Record<Exclude<TabId, 'recruit' | 'divine'>, BuildingType[]> = {
  basic: [
    BuildingType.Woodcutter,
    BuildingType.Sawmill,
    BuildingType.Stonecutter,
    BuildingType.StorageYard,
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
  const [tab, setTab] = useState<TabId>('basic');

  const canAfford = (kind: BuildingType): boolean => {
    for (const c of buildCost(kind)) {
      if ((snapshot.resources[c.resource] ?? 0) < c.amount) return false;
    }
    return true;
  };

  const formatCost = (kind: BuildingType): string => {
    const costs = buildCost(kind);
    if (costs.length === 0) return 'Free';
    return costs.map((c) => `${c.amount} ${resourceName(c.resource)}`).join(' · ');
  };

  const buildingsForTab = (t: Exclude<TabId, 'recruit' | 'divine'>): BuildingType[] => {
    if (t === 'food') {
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
    return BUILDING_TABS[t];
  };

  const divineBuildings: BuildingType[] = [
    BuildingType.SmallTemple,
    BuildingType.LargeTemple,
    BuildingType.Healer,
    ...(snapshot.nation === 'romans' ? [BuildingType.Vineyard] : []),
  ];

  const spells = getSpellsForNation(snapshot.nation);
  const nationMeta = NATION_META[snapshot.nation];
  const shortLabel = nationMeta.label.replace(' Tribe', '');

  return (
    <aside class="build-panel" data-testid="build-panel">
      <div class="tab-row">
        {(['basic', 'food', 'mining', 'military', 'divine', 'recruit'] as TabId[]).map((id) => (
          <button
            key={id}
            class={`tab-btn ${tab === id ? 'active' : ''}`}
            data-testid={`tab-${id}`}
            onClick={() => setTab(id)}
          >
            {id.charAt(0).toUpperCase() + id.slice(1)}
          </button>
        ))}
      </div>

      <div class="build-list">
        {tab === 'recruit' ? (
          <>
            <button
              class="build-item"
              data-testid="recruit-swordsman"
              disabled={(snapshot.resources[ResourceType.Weapons] ?? 0) < 1}
              onClick={() => commands.recruitUnit(UnitKind.Swordsman)}
            >
              <span class="build-name">{nationMeta.warriorName}</span>
              <span class="build-cost">Cost: 1 Weapon</span>
            </button>
            <button
              class="build-item"
              data-testid="recruit-bowman"
              disabled={(snapshot.resources[ResourceType.Weapons] ?? 0) < 1}
              onClick={() => commands.recruitUnit(UnitKind.Bowman)}
            >
              <span class="build-name">{shortLabel} Bowman</span>
              <span class="build-cost">Cost: 1 Weapon</span>
            </button>
            <button
              class="build-item"
              data-testid="recruit-pioneer"
              onClick={() => commands.recruitUnit(UnitKind.Pioneer)}
            >
              <span class="build-name">Pioneer (Expand Border)</span>
              <span class="build-cost">Free</span>
            </button>
            <button
              class="build-item"
              data-testid="recruit-geologist"
              disabled={(snapshot.resources[ResourceType.Tools] ?? 0) < 1}
              onClick={() => commands.recruitUnit(UnitKind.Geologist)}
            >
              <span class="build-name">Geologist (Find Mountain Ores)</span>
              <span class="build-cost">Cost: 1 Tool</span>
            </button>
            <button
              class="build-item"
              data-testid="recruit-thief"
              onClick={() => commands.recruitUnit(UnitKind.Thief)}
            >
              <span class="build-name">Thief (Scout &amp; Steal)</span>
              <span class="build-cost">Free</span>
            </button>
            <button
              class="build-item"
              data-testid="recruit-gardener"
              onClick={() => commands.recruitUnit(UnitKind.Gardener)}
            >
              <span class="build-name">Gardener (Reclaim Wasteland)</span>
              <span class="build-cost">Free</span>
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
                style={{ borderLeft: '3px solid #a876ff' }}
                onClick={() => commands.castSpell(sp.id)}
              >
                <span class="build-name">{sp.name}</span>
                <span class="build-cost">{sp.manaCost} Mana · {sp.description}</span>
              </button>
            ))}
            {divineBuildings.map((kind) => {
              const selected = snapshot.placingBuilding === kind;
              return (
                <button
                  key={kind}
                  class={`build-item ${selected ? 'selected' : ''}`}
                  data-testid={`build-${BuildingType[kind]}`}
                  disabled={!canAfford(kind)}
                  onClick={() => commands.setPlacingBuilding(selected ? null : kind)}
                >
                  <span class="build-name">{buildingName(kind)}</span>
                  <span class="build-cost">{formatCost(kind)}</span>
                </button>
              );
            })}
          </>
        ) : (
          buildingsForTab(tab).map((kind) => {
            const selected = snapshot.placingBuilding === kind;
            return (
              <button
                key={kind}
                class={`build-item ${selected ? 'selected' : ''}`}
                data-testid={`build-${BuildingType[kind]}`}
                disabled={!canAfford(kind)}
                onClick={() => commands.setPlacingBuilding(selected ? null : kind)}
              >
                <span class="build-name">{buildingName(kind)}</span>
                <span class="build-cost">{formatCost(kind)}</span>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
