import { GameStore, GameStoreState } from '../app/GameStore';
import { BuildingType, ResourceType } from '../economy/types';
import { getLivestockRanchForNation } from '../economy/buildCategories';
import { ResourceIcon } from './ResourceIcon';
import { Minimap } from './Minimap';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName, tGameAlert, tResourceName } from '../i18n/gameNames';
import type { TranslationKey } from '../i18n/translations';

const QUICK_CHAT_KEYS: TranslationKey[] = [
  'm.drawer.chatNeedPlanks',
  'm.drawer.chatAttacking',
  'm.drawer.chatDefendHere',
  'm.drawer.chatOnMyWay',
];

export function SettlersDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const { army } = state;
  return (
    <section class="m-drawer" data-testid="settlers-drawer">
      <div class="m-drawer-row">
        <div>
          <strong>{t('m.drawer.settlersTitle')}</strong>
          <div class="m-muted">
            {t('m.drawer.freeCarriers')}: <b>{army.freeSettlers}</b> · {t('m.drawer.housingCap')}:{' '}
            <b data-testid="settlers-housing-summary">
              {army.housingUsed}/{army.housingCap}
            </b>
          </div>
        </div>
        <button type="button" class="m-action-btn" onClick={() => store.commands.focusCastle()}>
          🏰 {tBuildingName(BuildingType.Castle, locale)}
        </button>
      </div>
      <div class="m-action-grid-2">
        <button
          type="button"
          class="m-action-btn primary"
          onClick={() => store.commands.recruitQuickUnit('geologist')}
        >
          ⛏️ {t('m.drawer.recruitGeologist')}
        </button>
        <button
          type="button"
          class="m-action-btn"
          onClick={() => store.commands.selectUnitGroup('geologists')}
        >
          {t('m.drawer.selectGeologists', { count: army.geologists })}
        </button>
      </div>
    </section>
  );
}

export function EconomyDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const ranchKind = getLivestockRanchForNation(state.nation).kind;
  const pairs: Array<{ resource: ResourceType; building: BuildingType }> = [
    { resource: ResourceType.Coal, building: BuildingType.IronSmelter },
    { resource: ResourceType.Coal, building: BuildingType.GoldSmelter },
    { resource: ResourceType.IronIngots, building: BuildingType.Toolsmith },
    { resource: ResourceType.IronIngots, building: BuildingType.Weaponsmith },
    { resource: ResourceType.Grain, building: BuildingType.Mill },
    { resource: ResourceType.Grain, building: ranchKind },
  ];
  const current = store.commands.getDistributionSnapshot();
  const getWeight = (r: ResourceType, b: BuildingType) =>
    current.find((x) => x.resource === r && x.building === b)?.weight ?? 3;

  return (
    <section class="m-drawer" data-testid="economy-drawer">
      <div class="m-drawer-title">{t('m.drawer.goodsPriority')}</div>
      <div class="m-dist-list">
        {pairs.map((p) => {
          const w = getWeight(p.resource, p.building);
          return (
            <div class="m-dist-row" key={`${p.resource}-${p.building}`}>
              <span class="m-dist-label">
                <ResourceIcon resource={p.resource} size={15} />{' '}
                {tResourceName(p.resource, locale)} → {tBuildingName(p.building, locale)}
              </span>
              <div class="m-seg-group">
                {[1, 3, 5].map((val) => (
                  <button
                    type="button"
                    key={val}
                    class={`m-seg-btn ${w === val ? 'active' : ''}`}
                    onClick={() => store.commands.setDistributionPriority(p.resource, p.building, val)}
                  >
                    {val === 1
                      ? t('m.drawer.prioLow')
                      : val === 3
                        ? t('m.drawer.prioMed')
                        : t('m.drawer.prioHigh')}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div class="m-muted" style={{ marginTop: '6px' }}>
        {tResourceName(ResourceType.Weapons, locale)}: <b>{state.resources[ResourceType.Weapons] ?? 0}</b>{' '}
        · {tResourceName(ResourceType.Tools, locale)}: <b>{state.resources[ResourceType.Tools] ?? 0}</b>{' '}
        · {tResourceName(ResourceType.Bread, locale)}: <b>{state.resources[ResourceType.Bread] ?? 0}</b>{' '}
        · {tResourceName(ResourceType.Meat, locale)}: <b>{state.resources[ResourceType.Meat] ?? 0}</b>
      </div>
    </section>
  );
}

export function ArmyDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const { army } = state;
  return (
    <section class="m-drawer" data-testid="army-drawer">
      <div class="m-drawer-row">
        <strong>
          ⚔️ {t('m.dock.army')} ({army.totalSoldiers})
        </strong>
        <span class="m-status-pill">
          {t('m.drawer.combatStrength', { pct: army.combatStrength })}
        </span>
      </div>
      <div class="m-action-grid-2">
        <button
          type="button"
          class="m-action-btn primary"
          onClick={() => store.commands.selectUnitGroup('all_army')}
        >
          {t('m.drawer.selectAllCount', { count: army.totalSoldiers })}
        </button>
        <button
          type="button"
          class="m-action-btn"
          onClick={() => store.commands.selectUnitGroup('swordsmen')}
        >
          ⚔️ {t('m.drawer.selectSwords')} ({army.swordsmen})
        </button>
        <button
          type="button"
          class="m-action-btn"
          onClick={() => store.commands.selectUnitGroup('archers')}
        >
          🏹 {t('m.drawer.selectArchers')} ({army.archers})
        </button>
        {army.barracksCount > 0 && (
          <button
            type="button"
            class="m-action-btn"
            data-testid="btn-focus-barracks"
            onClick={() => store.commands.focusBarracks()}
          >
            🛡️ {tBuildingName(BuildingType.Barracks, locale)} ({army.barracksCount})
          </button>
        )}
      </div>
      {army.barracksCount === 0 && (
        <div class="m-muted" data-testid="army-need-barracks" style={{ marginTop: '6px' }}>
          🛡️ {t('m.drawer.needBarracks')}
        </div>
      )}
    </section>
  );
}

export function MapDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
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
            📍 {state.pingMode ? t('m.drawer.pingActive') : t('m.drawer.pingMap')}
          </button>

          {state.mpConnected && (
            <div class="m-quick-chat">
              {QUICK_CHAT_KEYS.map((key) => {
                const msg = t(key);
                return (
                  <button
                    type="button"
                    key={key}
                    class="m-chip-btn"
                    onClick={() => store.commands.sendCouchChat(msg)}
                  >
                    {msg}
                  </button>
                );
              })}
            </div>
          )}

          <div class="m-alert-list">
            {state.alerts.length === 0 ? (
              <div class="m-muted">{t('m.drawer.allQuiet')}</div>
            ) : (
              state.alerts.slice(0, 3).map((a) => {
                const loc = tGameAlert(a, locale);
                return (
                  <button
                    type="button"
                    key={a.id}
                    class="m-alert-item"
                    data-testid="alert-item"
                    title={loc.detail}
                    onClick={() => {
                      store.commands.focusTile(a.x, a.y);
                      store.update({ activeTab: 'none' });
                    }}
                  >
                    <b>{loc.title}</b>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
