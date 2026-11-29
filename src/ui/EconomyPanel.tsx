import { useState } from 'preact/hooks';
import { GameCommands, GameSnapshot } from '../app/GameStore';
import { ResourceType } from '../economy/types';
import { useTranslation } from '../i18n/i18n';
import { tBuildingName, tResourceName } from '../i18n/gameNames';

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

const STATUS_BADGE: Record<string, { label: string; color: string }> = {
  working: { label: 'Working', color: '#81c784' },
  full: { label: 'Full 8/8', color: '#ffb74d' },
  target_met: { label: 'Target Met', color: '#4fc3f7' },
  no_inputs: { label: 'No Inputs', color: '#ce93d8' },
  paused: { label: 'Paused', color: '#90a4ae' },
  no_worker: { label: 'No Worker', color: '#ef9a9a' },
  building: { label: 'Building', color: '#64b5f6' },
};

export function EconomyPanel({ snap, commands }: EconomyPanelProps) {
  const { locale } = useTranslation();
  const [tab, setTab] = useState<'stockpile' | 'overview'>('stockpile');

  return (
    <div class="outcome-backdrop" data-testid="economy-panel">
      <div class="outcome-card" style={{ width: '560px', maxHeight: '85vh', overflowY: 'auto', textAlign: 'left' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <h2 class="selection-title" style={{ margin: 0 }}>
            📊 Economy &amp; Settlement Overview
          </h2>
          <button class="btn btn-sm" onClick={() => commands.toggleEconomyPanel()}>
            ✕
          </button>
        </div>

        <div style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
          <button
            class={`btn btn-sm ${tab === 'stockpile' ? 'btn-active' : ''}`}
            onClick={() => setTab('stockpile')}
          >
            📦 Stockpile &amp; Priorities
          </button>
          <button
            class={`btn btn-sm ${tab === 'overview' ? 'btn-active' : ''}`}
            data-testid="eco-tab-overview"
            onClick={() => setTab('overview')}
          >
            🏘️ Buildings ({snap.buildingOverview.length}) &amp; Charts
          </button>
        </div>

        {tab === 'stockpile' ? (
          <>
            <div style={{ fontSize: '0.74rem', color: '#f2d394', marginBottom: '6px', fontWeight: 600 }}>
              Global Stockpile ({snap.storageCapacity} max) · ⚔️ Combat Bonus: +{snap.combatStrength}%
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
                  <strong style={{ color: '#ffe082' }}>{snap.resources[rt as number] ?? 0}</strong>
                </div>
              ))}
            </div>

            {snap.targetQuantities.length > 0 && (
              <>
                <div style={{ fontSize: '0.74rem', color: '#f2d394', marginBottom: '6px', fontWeight: 600 }}>
                  Target Stock Caps (auto-pause producers when reached · ∞ = unlimited)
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
                              title="Reset to unlimited"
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
        ) : (
          <>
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

            <div style={{ fontSize: '0.74rem', color: '#f2d394', marginBottom: '6px', fontWeight: 600 }}>
              Settlement Buildings (click to jump camera)
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '220px', overflowY: 'auto' }}>
              {snap.buildingOverview.map((b) => {
                const badge = STATUS_BADGE[b.status] ?? STATUS_BADGE.working;
                return (
                  <button
                    key={b.index}
                    class="btn btn-sm"
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', textAlign: 'left' }}
                    onClick={() => {
                      commands.focusCamera(b.x, b.y);
                      commands.toggleEconomyPanel();
                    }}
                  >
                    <span>
                      {tBuildingName(b.kind, locale)} ({b.x}, {b.y})
                    </span>
                    <span style={{ color: badge.color, fontWeight: 600 }}>{badge.label}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
