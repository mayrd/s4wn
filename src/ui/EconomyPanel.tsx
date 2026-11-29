import { GameCommands, GameSnapshot } from '../app/GameStore';
import { ResourceType, resourceName } from '../economy/types';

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

export function EconomyPanel({ snap, commands }: EconomyPanelProps) {
  return (
    <div class="outcome-backdrop" data-testid="economy-panel">
      <div class="outcome-card" style={{ width: '540px', maxHeight: '85vh', overflowY: 'auto', textAlign: 'left' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <h2 class="selection-title" style={{ margin: 0 }}>
            📊 Economy &amp; Goods Distribution
          </h2>
          <button class="btn btn-sm" onClick={() => commands.toggleEconomyPanel()}>
            ✕ Close
          </button>
        </div>

        <div style={{ fontSize: '0.74rem', color: '#f2d394', marginBottom: '6px', fontWeight: 600 }}>
          Global Stockpile ({snap.storageCapacity} max capacity)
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
              <span style={{ color: '#d8c9ab' }}>{resourceName(rt)}</span>
              <strong style={{ color: '#ffe082' }}>{snap.resources[rt as number] ?? 0}</strong>
            </div>
          ))}
        </div>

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
      </div>
    </div>
  );
}
