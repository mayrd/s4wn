import { BottomTab, GameStore, GameStoreState } from '../app/GameStore';

interface DockTab {
  id: Exclude<BottomTab, 'none'>;
  icon: string;
  label: string;
}

const TABS: DockTab[] = [
  { id: 'build', icon: '🔨', label: 'Build' },
  { id: 'settlers', icon: '👥', label: 'Settlers' },
  { id: 'economy', icon: '📦', label: 'Goods' },
  { id: 'army', icon: '⚔️', label: 'Army' },
  { id: 'map', icon: '🗺️', label: 'Map' },
];

export function BottomDock({ state, store }: { state: GameStoreState; store: GameStore }) {
  const toggleTab = (tab: Exclude<BottomTab, 'none'>) => {
    const next = state.activeTab === tab ? 'none' : tab;
    if (next !== 'none') {
      store.commands.cancelModes();
    }
    store.update({ activeTab: next });
  };

  return (
    <nav class="m-bottom-dock" aria-label="Settlement Controls">
      {TABS.map((t) => {
        const active = state.activeTab === t.id;
        let badge: string | null = null;
        if (t.id === 'settlers') badge = String(state.army.freeSettlers);
        if (t.id === 'army' && state.army.totalSoldiers > 0) badge = String(state.army.totalSoldiers);
        if (t.id === 'map' && state.alerts.length > 0) badge = String(state.alerts.length);

        return (
          <button
            type="button"
            key={t.id}
            class={`m-dock-btn ${active ? 'active' : ''}`}
            data-testid={`dock-${t.id}`}
            onClick={() => toggleTab(t.id)}
          >
            <span class="m-dock-icon">{t.icon}</span>
            <span class="m-dock-label">{t.label}</span>
            {badge && <span class="m-dock-badge">{badge}</span>}
          </button>
        );
      })}
    </nav>
  );
}
