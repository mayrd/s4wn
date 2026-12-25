import { useState } from 'preact/hooks';
import { GameStore, GameStoreState } from '../app/GameStore';
import { getPlayerColor } from '../app/AssetManifest';
import { BuildingType, ResourceType } from '../economy/types';
import { getLivestockRanchForNation } from '../economy/buildCategories';
import { GIFT_BUNDLES, PING_INTENT_META } from '../game/CouchCoopActions';
import type { PingIntent } from '../core/MultiplayerNetcode';
import { UnitKind } from '../game/types';
import { ResourceIcon } from './ResourceIcon';
import { RankBadge } from './MenuIcons';
import { Minimap } from './Minimap';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName, tGameAlert, tResourceName, tSoldierRank, tUnitName } from '../i18n/gameNames';
import type { TranslationKey } from '../i18n/translations';

const QUICK_CHAT_KEYS: TranslationKey[] = [
  'm.drawer.chatNeedPlanks',
  'm.drawer.chatAttacking',
  'm.drawer.chatDefendHere',
  'm.drawer.chatOnMyWay',
];

const PING_INTENTS: Array<{ id: PingIntent; shortKey: TranslationKey }> = [
  { id: 'look', shortKey: 'm.ping.lookShort' },
  { id: 'attack', shortKey: 'm.ping.attackShort' },
  { id: 'defend', shortKey: 'm.ping.defendShort' },
  { id: 'goods', shortKey: 'm.ping.goodsShort' },
];

export function SettlersDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const { army } = state;
  const statusLabel = (s: 'ready' | 'active' | 'returning' | 'missing') => {
    switch (s) {
      case 'ready':
        return t('m.hq.status.ready');
      case 'active':
        return t('m.hq.status.active');
      case 'returning':
        return t('m.hq.status.returning');
      case 'missing':
        return t('m.hq.status.missing');
    }
  };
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
      <div class="m-prod-card" data-testid="hq-specialists-card">
        <div class="m-prod-lbl" style={{ marginBottom: '6px' }}>
          {t('m.hq.specialistsTitle')}
        </div>
        <div class="m-unit-row" data-testid="hq-geologist-row">
          <div>
            <b>⛏️ {tUnitName(UnitKind.Geologist, locale)}</b>
            <div class="m-muted">{t('m.hq.geologistHint')}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span class="m-status-pill" data-testid="hq-geologist-status">
              {statusLabel(army.geologistStatus)}
            </span>
            {army.geologistStatus === 'active' && (
              <button
                type="button"
                class="m-chip-btn"
                data-testid="btn-drawer-recall-geologist"
                onClick={() => store.commands.recallHQSpecialist('geologist')}
              >
                {t('m.hq.recall')}
              </button>
            )}
          </div>
        </div>
        <div class="m-unit-row" data-testid="hq-scout-row" style={{ marginTop: '6px' }}>
          <div>
            <b>🧭 {tUnitName(UnitKind.Scout, locale)}</b>
            <div class="m-muted">{t('m.hq.scoutHint')}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span class="m-status-pill" data-testid="hq-scout-status">
              {statusLabel(army.scoutStatus)}
            </span>
            {army.scoutStatus === 'active' && (
              <button
                type="button"
                class="m-chip-btn"
                data-testid="btn-drawer-recall-scout"
                onClick={() => store.commands.recallHQSpecialist('scout')}
              >
                {t('m.hq.recall')}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export function EconomyDrawer({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const [targetAlly, setTargetAlly] = useState<number>(state.allyIds[0] ?? 0);
  const effectiveAlly = state.allyIds.includes(targetAlly) ? targetAlly : (state.allyIds[0] ?? 0);
  const ranchKind = getLivestockRanchForNation(state.nation).kind;
  const pairs: Array<{ resource: ResourceType; building: BuildingType }> = [
    { resource: ResourceType.Coal, building: BuildingType.IronSmelter },
    { resource: ResourceType.Coal, building: BuildingType.GoldSmelter },
    { resource: ResourceType.IronIngots, building: BuildingType.Toolsmith },
    { resource: ResourceType.IronIngots, building: BuildingType.Weaponsmith },
    { resource: ResourceType.Grain, building: BuildingType.Mill },
    { resource: ResourceType.Grain, building: ranchKind },
    { resource: ResourceType.Grain, building: BuildingType.Brewery },
    { resource: ResourceType.Water, building: BuildingType.Brewery },
  ];
  const current = store.commands.getDistributionSnapshot();
  const getWeight = (r: ResourceType, b: BuildingType) =>
    current.find((x) => x.resource === r && x.building === b)?.weight ?? 3;

  return (
    <section class="m-drawer" data-testid="economy-drawer">
      {state.allyIds.length > 0 && effectiveAlly > 0 && (
        <div class="m-gift-section" data-testid="ally-gift-section">
          <div class="m-gift-head">
            <span>{t('m.couch.giftTitle')}</span>
            <div class="m-gift-allies">
              {state.allyIds.map((aid) => (
                <button
                  type="button"
                  key={aid}
                  class={`m-chip-btn ${effectiveAlly === aid ? 'active' : ''}`}
                  data-testid={`gift-ally-${aid}`}
                  onClick={() => setTargetAlly(aid)}
                >
                  <span class="m-dot" style={{ background: getPlayerColor(aid).hex }} />
                  {t('m.couch.giftTo', { player: aid })}
                </button>
              ))}
            </div>
          </div>
          <div class="m-gift-grid">
            {GIFT_BUNDLES.map((b) => {
              const stock = state.resources[b.resource] ?? 0;
              return (
                <button
                  type="button"
                  key={b.resource}
                  class="m-gift-btn"
                  disabled={stock < b.amount}
                  data-testid={`btn-gift-${b.resource}`}
                  onClick={() => store.commands.giftResourceToAlly(effectiveAlly, b.resource, b.amount)}
                >
                  <ResourceIcon resource={b.resource} size={15} />
                  <span>{b.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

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
        · {tResourceName(ResourceType.Meat, locale)}: <b>{state.resources[ResourceType.Meat] ?? 0}</b>{' '}
        · {tResourceName(ResourceType.Beer, locale)}: <b>{state.resources[ResourceType.Beer] ?? 0}</b>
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
        <span class="m-status-pill m-army-rank-pill">
          <RankBadge rank={army.highestRank} size={15} />
          {tSoldierRank(army.highestRank, locale)} · {t('m.drawer.combatStrength', { pct: army.combatStrength })}
        </span>
      </div>
      <div class="m-army-summary-grid">
        <div class="m-army-stat">
          <span>🏰 {t('m.army.inCastle')}</span>
          <b>{army.inCastle}</b>
        </div>
        <div class="m-army-stat">
          <span>🗼 {t('m.army.inTowers', { count: army.towerCount })}</span>
          <b>{army.inTowers}</b>
        </div>
        <div class="m-army-stat">
          <span>⚔️ {t('m.drawer.selectSwords')}</span>
          <b>{army.swordsmen}</b>
        </div>
        <div class="m-army-stat">
          <span>🏹 {t('m.drawer.selectArchers')}</span>
          <b>{army.archers}</b>
        </div>
      </div>
      <div class="m-action-grid-2">
        <button
          type="button"
          class="m-action-btn primary"
          data-testid="btn-focus-castle"
          onClick={() => store.commands.focusCastle()}
        >
          🏰 {tBuildingName(BuildingType.Castle, locale)} ({army.inCastle})
        </button>
        <button
          type="button"
          class="m-action-btn"
          data-testid="btn-focus-tower"
          disabled={army.towerCount === 0}
          onClick={() => store.commands.focusTower()}
        >
          🗼 {t('m.army.focusTowers')} ({army.towerCount})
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
      <div class="m-muted" style={{ marginTop: '6px' }}>
        {t('m.army.doctrineHint')}
      </div>
      {army.barracksCount === 0 && (
        <div class="m-muted" data-testid="army-need-barracks" style={{ marginTop: '4px' }}>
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
          <div class="m-ping-grid">
            {PING_INTENTS.map(({ id, shortKey }) => {
              const meta = PING_INTENT_META[id];
              const active = state.pingMode && state.pingIntent === id;
              return (
                <button
                  type="button"
                  key={id}
                  class={`m-ping-btn intent-${id} ${active ? 'active' : ''}`}
                  data-testid={`ping-intent-${id}`}
                  onClick={() => store.commands.setPingIntent(id)}
                >
                  <span>{meta.icon}</span>
                  <span>{t(shortKey)}</span>
                </button>
              );
            })}
          </div>

          {state.mpConnected && (
            <>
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
              <div class="m-chat-log" data-testid="couch-chat-log">
                {state.mpChatLog.length === 0 ? (
                  <small class="m-muted">{t('m.couch.chatLogEmpty')}</small>
                ) : (
                  state.mpChatLog.slice(-4).map((m, i) => (
                    <div class="m-chat-line" key={`${m.from}-${i}`}>
                      <span class="m-dot" style={{ background: getPlayerColor(m.from).hex }} />
                      <b>P{m.from}:</b> <span>{m.text}</span>
                    </div>
                  ))
                )}
              </div>
            </>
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
