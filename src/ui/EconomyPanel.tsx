import { useState } from 'preact/hooks';
import { GameCommands, GameSnapshot } from '../app/GameStore';
import { BuildingType, ResourceType } from '../economy/types';
import { UnitKind } from '../game/types';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName, tResourceName } from '../i18n/gameNames';
import { getChainsForNation } from '../game/ProductionChains';
import { MARKET_OFFERS } from '../game/MarketExchange';
import { countBuildingIssues, filterBuildingOverview, OverviewFilterId } from '../game/OverviewFilter';
import { evaluateSettlementAdvisor } from '../game/SettlementAdvisor';
import { ResourceIcon } from './ResourceIcon';

interface EconomyPanelProps {
  snap: GameSnapshot;
  commands: GameCommands;
}

const ALL_RESOURCE_TYPES: ResourceType[] = [
  ResourceType.Wood,
  ResourceType.Planks,
  ResourceType.Stone,
  ResourceType.Coal,
  ResourceType.IronOre,
  ResourceType.IronIngots,
  ResourceType.Gold,
  ResourceType.Sulfur,
  ResourceType.Grain,
  ResourceType.Flour,
  ResourceType.Bread,
  ResourceType.Fish,
  ResourceType.Meat,
  ResourceType.Water,
  ResourceType.Honey,
  ResourceType.Mead,
  ResourceType.Wine,
  ResourceType.Tools,
  ResourceType.Weapons,
];

const CHART_RESOURCES: ResourceType[] = [
  ResourceType.Wood,
  ResourceType.Planks,
  ResourceType.Stone,
  ResourceType.Bread,
  ResourceType.IronIngots,
  ResourceType.Gold,
  ResourceType.Weapons,
];

function Sparkline({ data }: { data: number[] }) {
  const pts = data.length >= 2 ? data : [data[0] ?? 0, data[0] ?? 0];
  const max = Math.max(1, ...pts);
  const w = 120;
  const h = 24;
  const coords = pts
    .map((v, i) => `${((i / (pts.length - 1)) * w).toFixed(1)},${(h - (v / max) * (h - 4) - 2).toFixed(1)}`)
    .join(' ');
  return (
    <svg width={w} height={h} style={{ display: 'block' }}>
      <polyline fill="none" stroke="#e6b85c" strokeWidth="1.6" points={coords} />
    </svg>
  );
}

const STATUS_BADGE: Record<
  string,
  {
    key:
      | 'eco.status.working'
      | 'eco.status.full'
      | 'eco.status.targetMet'
      | 'eco.status.noInputs'
      | 'eco.status.paused'
      | 'eco.status.noWorker'
      | 'eco.status.noTool'
      | 'eco.status.noGarrison'
      | 'eco.status.building';
    color: string;
  }
> = {
  working: { key: 'eco.status.working', color: '#81c784' },
  full: { key: 'eco.status.full', color: '#ffb74d' },
  target_met: { key: 'eco.status.targetMet', color: '#4fc3f7' },
  no_inputs: { key: 'eco.status.noInputs', color: '#ce93d8' },
  paused: { key: 'eco.status.paused', color: '#90a4ae' },
  no_worker: { key: 'eco.status.noWorker', color: '#ef9a9a' },
  no_tool: { key: 'eco.status.noTool', color: '#ff8a65' },
  no_garrison: { key: 'eco.status.noGarrison', color: '#ef9a9a' },
  building: { key: 'eco.status.building', color: '#64b5f6' },
};

export function EconomyPanel({ snap, commands }: EconomyPanelProps) {
  const { locale, t } = useTranslation();
  const [tab, setTab] = useState<'stockpile' | 'overview' | 'chains' | 'trade' | 'settlers'>(
    snap.economyInitialTab ?? 'stockpile',
  );
  const [overviewFilter, setOverviewFilter] = useState<OverviewFilterId>('all');

  return (
    <div class="outcome-backdrop" data-testid="economy-panel">
      <div class="outcome-card" style={{ width: '600px', maxHeight: '85vh', overflowY: 'auto', textAlign: 'left' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <h2 class="selection-title" style={{ margin: 0 }}>
            {t('eco.title')}
          </h2>
          <button class="btn btn-sm" data-testid="btn-close-economy" onClick={() => commands.toggleEconomyPanel()}>
            ✕
          </button>
        </div>

        <div style={{ display: 'flex', gap: '6px', marginBottom: '10px', flexWrap: 'wrap' }}>
          <button
            class={`btn btn-sm ${tab === 'stockpile' ? 'btn-active' : ''}`}
            onClick={() => setTab('stockpile')}
          >
            {t('eco.tabStockpile')}
          </button>
          <button
            class={`btn btn-sm ${tab === 'overview' ? 'btn-active' : ''}`}
            data-testid="eco-tab-overview"
            onClick={() => setTab('overview')}
          >
            {t('eco.tabOverview', { count: snap.buildingOverview.length })}
          </button>
          <button
            class={`btn btn-sm ${tab === 'chains' ? 'btn-active' : ''}`}
            data-testid="eco-tab-chains"
            onClick={() => setTab('chains')}
          >
            {t('eco.tabChains')}
          </button>
          <button
            class={`btn btn-sm ${tab === 'trade' ? 'btn-active' : ''}`}
            data-testid="eco-tab-trade"
            onClick={() => setTab('trade')}
          >
            ⚖️ {t('eco.tabTrade')}
          </button>
          <button
            class={`btn btn-sm ${tab === 'settlers' ? 'btn-active' : ''}`}
            data-testid="eco-tab-settlers"
            onClick={() => setTab('settlers')}
          >
            👷 {t('eco.tabSettlers')} ({snap.census.totalPopulation})
          </button>
        </div>

        {tab === 'stockpile' ? (
          <>
            <div style={{ fontSize: '0.74rem', color: '#f2d394', marginBottom: '6px', fontWeight: 600 }}>
              {t('eco.globalStockpile', { max: snap.storageCapacity, bonus: snap.combatStrength })}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '4px',
                marginBottom: '14px',
                fontSize: '0.72rem',
              }}
            >
              {ALL_RESOURCE_TYPES.map((rt) => (
                <div
                  key={rt}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '4px 6px',
                    background: 'rgba(20, 16, 12, 0.72)',
                    border: '1px solid rgba(212, 169, 92, 0.25)',
                    borderRadius: '4px',
                  }}
                >
                  <span style={{ color: '#d8c9ab' }}>{tResourceName(rt, locale)}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    {(() => {
                      const rate = snap.resourceRates[rt as number] ?? 0;
                      if (rate === 0) return null;
                      return (
                        <span
                          style={{
                            fontSize: '0.64rem',
                            color: rate > 0 ? '#6ee787' : '#ff8a80',
                          }}
                        >
                          {rate > 0 ? `+${rate}/m` : `${rate}/m`}
                        </span>
                      );
                    })()}
                    <strong style={{ color: '#ffe082' }}>{snap.resources[rt as number] ?? 0}</strong>
                  </span>
                </div>
              ))}
            </div>

            {snap.targetQuantities.length > 0 && (
              <>
                <div style={{ fontSize: '0.74rem', color: '#f2d394', marginBottom: '6px', fontWeight: 600 }}>
                  {t('eco.targetCaps')}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, 1fr)',
                    gap: '4px',
                    marginBottom: '14px',
                    fontSize: '0.72rem',
                  }}
                >
                  {snap.targetQuantities.map((tq) => {
                    const stock = snap.resources[tq.resource as number] ?? 0;
                    const met = tq.target > 0 && stock >= tq.target;
                    return (
                      <div
                        key={tq.resource}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '4px 6px',
                          background: 'rgba(20, 16, 12, 0.72)',
                          border: `1px solid ${met ? 'rgba(79, 195, 247, 0.6)' : 'rgba(212, 169, 92, 0.25)'}`,
                          borderRadius: '4px',
                        }}
                      >
                        <span style={{ color: met ? '#4fc3f7' : '#e6dcc5' }}>
                          {tResourceName(tq.resource, locale)} ({stock}/{tq.target > 0 ? tq.target : '∞'})
                        </span>
                        <div style={{ display: 'flex', gap: '3px' }}>
                          <button
                            class="btn btn-sm"
                            style={{ padding: '1px 5px', fontSize: '0.68rem' }}
                            onClick={() => commands.setTargetQuantity(tq.resource, Math.max(0, tq.target - 5))}
                          >
                            -5
                          </button>
                          <button
                            class="btn btn-sm"
                            style={{ padding: '1px 5px', fontSize: '0.68rem' }}
                            onClick={() => commands.setTargetQuantity(tq.resource, Math.min(200, tq.target + 5))}
                          >
                            +5
                          </button>
                          {tq.target > 0 && (
                            <button
                              class="btn btn-sm"
                              style={{ padding: '1px 5px', fontSize: '0.68rem' }}
                              onClick={() => commands.setTargetQuantity(tq.resource, 0)}
                              title={t('eco.resetUnlimited')}
                            >
                              ∞
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            <div style={{ fontSize: '0.74rem', color: '#f2d394', marginBottom: '6px', fontWeight: 600 }}>
              Goods Distribution Priorities (1 = Low · 5 = Urgent)
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginBottom: '12px' }}>
              {snap.distributionRules.map((rule) => (
                <div
                  key={`${rule.resource}-${rule.building}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '5px 8px',
                    background: 'rgba(20, 16, 12, 0.72)',
                    border: '1px solid rgba(212, 169, 92, 0.25)',
                    borderRadius: '5px',
                    fontSize: '0.74rem',
                  }}
                >
                  <span style={{ color: '#e6dcc5' }}>{rule.label}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="range"
                      min="1"
                      max="5"
                      step="1"
                      value={rule.priority}
                      onInput={(e) =>
                        commands.setDistributionPriority(
                          rule.resource,
                          rule.building,
                          Number((e.target as HTMLInputElement).value),
                        )
                      }
                    />
                    <strong style={{ color: '#ffe082', minWidth: '18px', textAlign: 'right' }}>{rule.priority}</strong>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : tab === 'overview' ? (
          <>
            {(() => {
              const stalledCount = countBuildingIssues(snap.buildingOverview);
              const adv = evaluateSettlementAdvisor({
                freeSettlers: snap.freeSettlers,
                population: snap.population,
                housingCap: snap.housingCap,
                tools: snap.resources[ResourceType.Tools] ?? 0,
                weapons: snap.resources[ResourceType.Weapons] ?? 0,
                stalledCount,
                hasBarracks: snap.buildingOverview.some((b) => b.kind === BuildingType.Barracks),
              });
              const bg =
                adv.severity === 'danger'
                  ? 'rgba(211, 47, 47, 0.18)'
                  : adv.severity === 'warn'
                    ? 'rgba(212, 169, 92, 0.16)'
                    : 'rgba(46, 125, 50, 0.18)';
              const border =
                adv.severity === 'danger'
                  ? 'rgba(239, 154, 154, 0.48)'
                  : adv.severity === 'warn'
                    ? 'rgba(242, 211, 148, 0.45)'
                    : 'rgba(129, 199, 132, 0.45)';
              const icon = adv.severity === 'danger' ? '🚨' : adv.severity === 'warn' ? '💡' : '✅';
              return (
                <div
                  data-testid="settlement-advisor"
                  style={{
                    padding: '6px 9px',
                    marginBottom: '10px',
                    borderRadius: '6px',
                    background: bg,
                    border: `1px solid ${border}`,
                    fontSize: '0.73rem',
                    color: '#f4e8d1',
                  }}
                >
                  {icon} {t(`advisor.${adv.id}`)}
                </div>
              );
            })()}
            <div style={{ fontSize: '0.74rem', color: '#f2d394', marginBottom: '6px', fontWeight: 600 }}>
              Production History Sparklines
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginBottom: '12px' }}>
              {CHART_RESOURCES.map((rt) => (
                <div
                  key={rt}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '4px 8px',
                    background: 'rgba(20, 16, 12, 0.72)',
                    border: '1px solid rgba(212, 169, 92, 0.25)',
                    borderRadius: '5px',
                    fontSize: '0.72rem',
                  }}
                >
                  <span>
                    {tResourceName(rt, locale)}:{' '}
                    <strong style={{ color: '#ffe082' }}>{snap.resources[rt] ?? 0}</strong>
                  </span>
                  <Sparkline data={snap.resourceHistory[rt] ?? [snap.resources[rt] ?? 0]} />
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '6px' }}>
              <div style={{ fontSize: '0.74rem', color: '#f2d394', fontWeight: 600 }}>
                {t('eco.buildingsHeading')}
              </div>
              <div style={{ display: 'flex', gap: '4px' }}>
                <button
                  type="button"
                  class="btn btn-sm"
                  data-testid="btn-pause-all-workshops"
                  style={{ fontSize: '0.68rem', padding: '2px 6px' }}
                  onClick={() => commands.setAllWorkshopsPaused(true)}
                >
                  ⏸ {t('eco.pauseAll')}
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  data-testid="btn-resume-all-workshops"
                  style={{ fontSize: '0.68rem', padding: '2px 6px' }}
                  onClick={() => commands.setAllWorkshopsPaused(false)}
                >
                  ▶ {t('eco.resumeAll')}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginBottom: '6px' }}>
              {(
                [
                  { id: 'all' as const, label: `${t('eco.filterAll')} (${snap.buildingOverview.length})` },
                  { id: 'issues' as const, label: `⚠️ ${t('eco.filterIssues')} (${countBuildingIssues(snap.buildingOverview)})` },
                  { id: 'working' as const, label: t('eco.filterWorking') },
                  { id: 'paused' as const, label: t('eco.filterPaused') },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  class={`btn btn-sm ${overviewFilter === f.id ? 'btn-active' : ''}`}
                  data-testid={`overview-filter-${f.id}`}
                  style={{ fontSize: '0.68rem', padding: '2px 7px' }}
                  onClick={() => setOverviewFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '220px', overflowY: 'auto' }}>
              {filterBuildingOverview(snap.buildingOverview, overviewFilter).map((b) => {
                const badge = STATUS_BADGE[b.status] ?? STATUS_BADGE.working;
                return (
                  <div
                    key={b.index}
                    style={{ display: 'flex', gap: '4px', alignItems: 'center' }}
                  >
                    <button
                      type="button"
                      class="btn btn-sm"
                      style={{ flex: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center', textAlign: 'left' }}
                      onClick={() => {
                        commands.focusCamera(b.x, b.y);
                        commands.toggleEconomyPanel();
                      }}
                    >
                      <span>
                        {tBuildingName(b.kind, locale)} ({b.x}, {b.y})
                      </span>
                      <span style={{ color: badge.color, fontWeight: 600 }}>{t(badge.key)}</span>
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm"
                      title={b.isActive ? t('sel.pauseProd') : t('sel.resumeProd')}
                      style={{ padding: '2px 7px', fontSize: '0.72rem' }}
                      onClick={() => commands.toggleBuildingPause(b.index)}
                    >
                      {b.isActive ? '⏸' : '▶'}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        ) : tab === 'chains' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="production-chains-view">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.72rem', color: '#cbb99a' }}>
                Click any building step to place it immediately · green badges show active counts
              </span>
              <button
                class={`btn btn-sm ${snap.wareFlowVisible ? 'btn-active' : ''}`}
                onClick={() => commands.toggleWareFlow()}
              >
                ⛓️ 3D Flow: {snap.wareFlowVisible ? 'ON' : 'OFF'}
              </button>
            </div>
            {getChainsForNation(snap.nation).map((chain) => (
              <div
                key={chain.id}
                style={{
                  padding: '8px 10px',
                  borderRadius: '6px',
                  background: 'rgba(20, 16, 12, 0.78)',
                  border: `1px solid ${chain.accent}55`,
                }}
              >
                <div style={{ fontSize: '0.76rem', fontWeight: 700, color: chain.accent, marginBottom: '6px' }}>
                  {chain.icon} {chain.title}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
                  {chain.steps.map((step, idx) => {
                    const ownedCount = snap.buildingOverview.filter((b) => b.kind === step.building).length;
                    const outText = step.outputs.map((r) => tResourceName(r, locale)).join(', ');
                    return (
                      <div key={step.building} style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        {idx > 0 && <span style={{ color: '#9c8c72', fontSize: '0.75rem' }}>→</span>}
                        <button
                          class="btn btn-sm"
                          style={{
                            borderColor: ownedCount > 0 ? 'rgba(129, 199, 132, 0.7)' : 'rgba(212, 169, 92, 0.3)',
                            background: ownedCount > 0 ? 'rgba(38, 62, 42, 0.65)' : 'rgba(28, 22, 16, 0.85)',
                            textAlign: 'left',
                            padding: '4px 7px',
                          }}
                          onClick={() => {
                            commands.setPlacingBuilding(step.building);
                            commands.toggleEconomyPanel();
                          }}
                          title={`Click to build ${tBuildingName(step.building, locale)}`}
                        >
                          <div style={{ fontSize: '0.71rem', fontWeight: 600 }}>
                            {tBuildingName(step.building, locale)}{' '}
                            <span style={{ color: ownedCount > 0 ? '#81c784' : '#9c8c72' }}>×{ownedCount}</span>
                          </div>
                          {outText && (
                            <div style={{ fontSize: '0.62rem', color: '#cbb99a' }}>⇒ {outText}</div>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {tab === 'trade' && (
          <div data-testid="eco-trade-panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div
              style={{
                padding: '8px 10px',
                borderRadius: '6px',
                background: snap.trade.hasTradeHub
                  ? 'rgba(46, 125, 50, 0.18)'
                  : 'rgba(212, 130, 50, 0.18)',
                border: `1px solid ${snap.trade.hasTradeHub ? 'rgba(129, 199, 132, 0.45)' : 'rgba(230, 184, 92, 0.45)'}`,
                fontSize: '0.78rem',
                color: '#f3e5c3',
              }}
            >
              {snap.trade.hasTradeHub
                ? t('trade.hubsSummary', {
                    markets: snap.trade.marketCount,
                    docks: snap.trade.dockCount,
                    gold: snap.resources[ResourceType.Gold] ?? 0,
                  })
                : `⚠️ ${t('trade.needHub')}`}
            </div>

            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#f3e5c3', marginBottom: '6px' }}>
                ⚖️ {t('trade.exchangeTitle')}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {MARKET_OFFERS.map((offer) => {
                  const stock = snap.resources[offer.resource] ?? 0;
                  const gold = snap.resources[ResourceType.Gold] ?? 0;
                  const canSell = snap.trade.hasTradeHub && stock >= offer.lotSize;
                  const canBuy = snap.trade.hasTradeHub && gold >= offer.buyGold;
                  return (
                    <div
                      key={offer.resource}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr auto auto auto',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '4px 8px',
                        borderRadius: '5px',
                        background: 'rgba(255,255,255,0.04)',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem' }}>
                        <ResourceIcon resource={offer.resource} size={15} />
                        {tResourceName(offer.resource, locale)}
                      </span>
                      <span style={{ fontSize: '0.75rem', color: '#cbb99a', minWidth: '36px', textAlign: 'right' }}>
                        {stock}
                      </span>
                      <button
                        class="btn btn-sm"
                        data-testid={`btn-sell-${offer.resource}`}
                        disabled={!canSell}
                        onClick={() => commands.marketSell(offer.resource)}
                      >
                        {t('trade.sell', { lot: offer.lotSize, gold: offer.sellGold })}
                      </button>
                      <button
                        class="btn btn-sm"
                        data-testid={`btn-buy-${offer.resource}`}
                        disabled={!canBuy}
                        onClick={() => commands.marketBuy(offer.resource)}
                      >
                        {t('trade.buy', { lot: offer.lotSize, gold: offer.buyGold })}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '10px' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#f3e5c3', marginBottom: '6px' }}>
                🚢 {t('trade.routesTitle')}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
                <label style={{ fontSize: '0.74rem', color: '#cbb99a', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  {t('trade.landExport')}
                  <select
                    class="btn btn-sm"
                    data-testid="select-land-export"
                    value={snap.trade.landPreferredExport === null ? '' : String(snap.trade.landPreferredExport)}
                    onChange={(e) => {
                      const v = (e.target as HTMLSelectElement).value;
                      commands.setTradePreferredExport('land', v === '' ? null : (Number(v) as ResourceType));
                    }}
                  >
                    <option value="">{t('trade.autoSurplus')}</option>
                    {MARKET_OFFERS.map((o) => (
                      <option key={o.resource} value={o.resource}>
                        {tResourceName(o.resource, locale)}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ fontSize: '0.74rem', color: '#cbb99a', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  {t('trade.seaExport')}
                  <select
                    class="btn btn-sm"
                    data-testid="select-sea-export"
                    value={snap.trade.seaPreferredExport === null ? '' : String(snap.trade.seaPreferredExport)}
                    onChange={(e) => {
                      const v = (e.target as HTMLSelectElement).value;
                      commands.setTradePreferredExport('sea', v === '' ? null : (Number(v) as ResourceType));
                    }}
                  >
                    <option value="">{t('trade.autoSurplus')}</option>
                    {MARKET_OFFERS.map((o) => (
                      <option key={o.resource} value={o.resource}>
                        {tResourceName(o.resource, locale)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {snap.trade.missions.length === 0 ? (
                <div style={{ fontSize: '0.74rem', color: '#9c8c72', fontStyle: 'italic' }}>
                  {t('trade.noMissions')}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  {snap.trade.missions.map((m) => {
                    const pct = Math.round(Math.max(0, Math.min(1, m.progress)) * 100);
                    return (
                      <div
                        key={m.id}
                        style={{
                          padding: '5px 8px',
                          borderRadius: '5px',
                          background: 'rgba(255,255,255,0.04)',
                          fontSize: '0.74rem',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                          <span>
                            {m.kind === 'sea' ? '⛵' : '🫏'} {m.cargoAmount}× {tResourceName(m.exportResource, locale)}
                          </span>
                          <span style={{ color: '#e6b85c' }}>
                            {m.returning ? t('trade.returning') : t('trade.outbound')} ({pct}%)
                          </span>
                        </div>
                        <div style={{ height: '4px', background: 'rgba(255,255,255,0.1)', borderRadius: '2px' }}>
                          <div
                            style={{
                              width: `${pct}%`,
                              height: '100%',
                              background: m.kind === 'sea' ? '#4fc3f7' : '#e6b85c',
                              borderRadius: '2px',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'settlers' && (
          <div data-testid="eco-settlers-panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {snap.census.freeCarriers === 0 && (
              <div
                data-testid="census-no-carriers-warn"
                style={{
                  padding: '8px 10px',
                  borderRadius: '6px',
                  background: 'rgba(211, 47, 47, 0.16)',
                  border: '1px solid rgba(239, 154, 154, 0.45)',
                  fontSize: '0.76rem',
                  color: '#ffcdd2',
                }}
              >
                ⚠️ {t('census.noCarriersWarn')}
              </div>
            )}

            {/* Workforce Breakdown Grid */}
            <div>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#f2d394', marginBottom: '6px' }}>
                👷 {t('census.workforceTitle')} ({snap.census.totalCivilian} / {snap.housingCap})
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', fontSize: '0.74rem' }}>
                {[
                  { label: t('census.freeCarriers'), value: snap.census.freeCarriers, color: snap.census.freeCarriers > 0 ? '#81c784' : '#ef9a9a' },
                  { label: t('census.activeHaulers'), value: snap.census.activeHaulers, color: '#f2d394' },
                  { label: t('census.workshopWorkers'), value: snap.census.workshopWorkers, color: '#90caf9' },
                  { label: t('census.diggers'), value: snap.census.diggers, color: '#ce93d8' },
                  { label: t('census.builders'), value: snap.census.builders, color: '#ffb74d' },
                  { label: t('census.donkeyCarts'), value: snap.census.donkeyCarts, color: '#bcaaa4' },
                ].map((row) => (
                  <div
                    key={row.label}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '6px 8px',
                      background: 'rgba(20, 16, 12, 0.72)',
                      border: '1px solid rgba(212, 169, 92, 0.25)',
                      borderRadius: '5px',
                    }}
                  >
                    <span style={{ color: '#d7c6a7' }}>{row.label}</span>
                    <strong style={{ color: row.color }}>{row.value}</strong>
                  </div>
                ))}
              </div>
            </div>

            {/* Specialists Table with Convert to Carrier + Select */}
            <div>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#f2d394', marginBottom: '6px' }}>
                🧭 {t('census.specialistsTitle')}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '0.74rem' }}>
                {(
                  [
                    { kind: UnitKind.Pioneer, filter: 'pioneer' as const, icon: '🚩', label: t('census.pioneers'), count: snap.census.pioneers },
                    { kind: UnitKind.Geologist, filter: 'geologist' as const, icon: '⛏️', label: t('census.geologists'), count: snap.census.geologists },
                    { kind: UnitKind.Thief, filter: 'thief' as const, icon: '🗡️', label: t('census.thieves'), count: snap.census.thieves },
                    { kind: UnitKind.Gardener, filter: 'gardener' as const, icon: '🌿', label: t('census.gardeners'), count: snap.census.gardeners },
                  ] as const
                ).map((sp) => (
                  <div
                    key={sp.filter}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '5px 8px',
                      background: 'rgba(20, 16, 12, 0.72)',
                      border: '1px solid rgba(212, 169, 92, 0.22)',
                      borderRadius: '5px',
                      gap: '8px',
                    }}
                  >
                    <span>
                      {sp.icon} {sp.label}: <strong style={{ color: '#f2d394' }}>{sp.count}</strong>
                    </span>
                    <div style={{ display: 'flex', gap: '5px' }}>
                      <button
                        type="button"
                        class="btn btn-sm"
                        disabled={sp.count === 0}
                        data-testid={`btn-select-${sp.filter}`}
                        onClick={() => commands.selectUnitsByKind(sp.filter)}
                      >
                        🎯 {t('census.select')}
                      </button>
                      <button
                        type="button"
                        class="btn btn-sm"
                        disabled={sp.count === 0}
                        data-testid={`btn-convert-${sp.filter}`}
                        onClick={() => commands.convertSpecialistToSettler(sp.kind)}
                      >
                        ↩️ {t('census.toCarrier')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Military Summary */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#f2d394' }}>
                  ⚔️ {t('census.militaryTitle')} ({snap.census.totalMilitary})
                </span>
                <button
                  type="button"
                  class="btn btn-sm"
                  disabled={snap.census.totalMilitary === 0}
                  data-testid="btn-select-military"
                  onClick={() => commands.selectUnitsByKind('military')}
                >
                  🎯 {t('census.selectMilitary')}
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', fontSize: '0.74rem' }}>
                {[
                  { label: t('census.swordsmen'), value: snap.census.swordsmen },
                  { label: t('census.bowmen'), value: snap.census.bowmen },
                  { label: t('census.squadLeaders'), value: snap.census.squadLeaders },
                  { label: t('census.warMachines'), value: snap.census.warMachines },
                ].map((row) => (
                  <div
                    key={row.label}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '6px 8px',
                      background: 'rgba(20, 16, 12, 0.72)',
                      border: '1px solid rgba(212, 169, 92, 0.22)',
                      borderRadius: '5px',
                    }}
                  >
                    <span style={{ color: '#d7c6a7' }}>{row.label}</span>
                    <strong style={{ color: '#ffab91' }}>{row.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
