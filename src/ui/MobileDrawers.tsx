import { GameStore, GameStoreState } from '../app/GameStore';
import { BuildingType, ResourceType } from '../economy/types';
import { ResourceIcon } from './ResourceIcon';
import { Minimap } from './Minimap';

const QUICK_CHATS = ['Need Planks!', 'Attacking!', 'Defend here!', 'On my way!'];

export function SettlersDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { army } = state;
  return (
    <section class="m-drawer" data-testid="settlers-drawer">
      <div class="m-drawer-row">
        <div>
          <strong>Settlement Population</strong>
          <div class="m-muted">
            Free Carriers: <b>{army.freeSettlers}</b> · Housing: <b>{army.housingUsed}/{army.housingCap}</b>
          </div>
        </div>
        <button type="button" class="m-action-btn" onClick={() => store.commands.focusCastle()}>
          🏰 Castle
        </button>
      </div>
      <div class="m-action-grid-2">
        <button type="button" class="m-action-btn primary" onClick={() => store.commands.recruitQuickUnit('pioneer')}>
          🚩 Train Pioneer
        </button>
        <button type="button" class="m-action-btn primary" onClick={() => store.commands.recruitQuickUnit('geologist')}>
          ⛏️ Train Geologist
        </button>
        <button type="button" class="m-action-btn" onClick={() => store.commands.selectUnitGroup('pioneers')}>
          Select Pioneers ({army.pioneers})
        </button>
        <button type="button" class="m-action-btn" onClick={() => store.commands.selectUnitGroup('geologists')}>
          Select Geologists ({army.geologists})
        </button>
      </div>
    </section>
  );
}

export function EconomyDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const pairs: Array<{ label: string; resource: ResourceType; building: BuildingType }> = [
    { label: 'Coal → Iron Smelter', resource: ResourceType.Coal, building: BuildingType.IronSmelter },
    { label: 'Coal → Gold Smelter', resource: ResourceType.Coal, building: BuildingType.GoldSmelter },
    { label: 'Iron → Toolsmith', resource: ResourceType.IronIngots, building: BuildingType.Toolsmith },
    { label: 'Iron → Weaponsmith', resource: ResourceType.IronIngots, building: BuildingType.Weaponsmith },
  ];
  const current = store.commands.getDistributionSnapshot();
  const getWeight = (r: ResourceType, b: BuildingType) =>
    current.find((x) => x.resource === r && x.building === b)?.weight ?? 3;

  return (
    <section class="m-drawer" data-testid="economy-drawer">
      <div class="m-drawer-title">Settlers IV Goods Priority</div>
      <div class="m-dist-list">
        {pairs.map((p) => {
          const w = getWeight(p.resource, p.building);
          return (
            <div class="m-dist-row" key={`${p.resource}-${p.building}`}>
              <span class="m-dist-label">
                <ResourceIcon resource={p.resource} size={15} /> {p.label}
              </span>
              <div class="m-seg-group">
                {[1, 3, 5].map((val) => (
                  <button
                    type="button"
                    key={val}
                    class={`m-seg-btn ${w === val ? 'active' : ''}`}
                    onClick={() => store.commands.setDistributionPriority(p.resource, p.building, val)}
                  >
                    {val === 1 ? 'Low' : val === 3 ? 'Med' : 'High'}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div class="m-muted" style={{ marginTop: '6px' }}>
        Weapons: <b>{state.resources[ResourceType.Weapons] ?? 0}</b> · Tools: <b>{state.resources[ResourceType.Tools] ?? 0}</b> · Bread: <b>{state.resources[ResourceType.Bread] ?? 0}</b>
      </div>
    </section>
  );
}

export function ArmyDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { army } = state;
  return (
    <section class="m-drawer" data-testid="army-drawer">
      <div class="m-drawer-row">
        <strong>⚔️ Army ({army.totalSoldiers})</strong>
        <span class="m-status-pill">Strength {army.combatStrength}%</span>
      </div>
      <div class="m-action-grid-2">
        <button type="button" class="m-action-btn primary" onClick={() => store.commands.selectUnitGroup('all_army')}>
          Select All ({army.totalSoldiers})
        </button>
        <button type="button" class="m-action-btn" onClick={() => store.commands.selectUnitGroup('swordsmen')}>
          ⚔️ Swords ({army.swordsmen})
        </button>
        <button type="button" class="m-action-btn" onClick={() => store.commands.selectUnitGroup('archers')}>
          🏹 Archers ({army.archers})
        </button>
        <button type="button" class="m-action-btn" onClick={() => store.commands.recruitQuickUnit('swordsman')}>
          + Train Sword (1 ⚔️)
        </button>
        <button type="button" class="m-action-btn" onClick={() => store.commands.recruitQuickUnit('archer')}>
          + Train Archer (1 ⚔️)
        </button>
      </div>
    </section>
  );
}

export function MapDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  return (
    <section class="m-drawer m-map-drawer" data-testid="map-drawer">
      <div class="m-map-layout">
        <Minimap store={store} />
        <div class="m-map-side">
          <button
            type="button"
            class={`m-action-btn ${state.pingMode ? 'primary' : ''}`}
            onClick={() => store.commands.togglePingMode()}
          >
            📍 {state.pingMode ? 'Tap Map to Ping' : 'Ping Ally'}
          </button>

          {state.mpConnected && (
            <div class="m-quick-chat">
              {QUICK_CHATS.map((msg) => (
                <button
                  type="button"
                  key={msg}
                  class="m-chip-btn"
                  onClick={() => store.commands.sendCouchChat(msg)}
                >
                  {msg}
                </button>
              ))}
            </div>
          )}

          <div class="m-alert-list">
            {state.alerts.length === 0 ? (
              <div class="m-muted">All quiet in your realm.</div>
            ) : (
              state.alerts.slice(0, 3).map((a) => (
                <button
                  type="button"
                  key={a.id}
                  class="m-alert-item"
                  onClick={() => {
                    store.commands.focusTile(a.x, a.y);
                    store.update({ activeTab: 'none' });
                  }}
                >
                  <b>{a.title}</b>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
