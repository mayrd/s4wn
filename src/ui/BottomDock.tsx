import { BottomTab, GameStore, GameStoreState } from '../app/GameStore';
import { useTranslation } from '../i18n/i18n';
import type { TranslationKey } from '../i18n/translations';

interface DockTab {
  id: Exclude<BottomTab, 'none'>;
  icon: string;
  labelKey: TranslationKey;
}

const TABS: DockTab[] = [
  { id: 'build', icon: '🔨', labelKey: 'm.dock.build' },
  { id: 'settlers', icon: '👥', labelKey: 'm.dock.settlers' },
  { id: 'economy', icon: '📦', labelKey: 'm.dock.economy' },
  { id: 'army', icon: '⚔️', labelKey: 'm.dock.army' },
  { id: 'map', icon: '🗺️', labelKey: 'm.dock.map' },
];

export function BottomDock({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { t } = useTranslation();
  const toggleTab = (tab: Exclude<BottomTab, 'none'>) => {
    const next = state.activeTab === tab ? 'none' : tab;
    if (next !== 'none') {
      store.commands.cancelModes();
    }
    store.update({ activeTab: next });
  };

  return (
    <nav class="m-bottom-dock" aria-label={t('m.dock.ariaLabel')}>
      {TABS.map((tab) => {
        const active = state.activeTab === tab.id;
        let badge: string | null = null;
        if (tab.id === 'settlers') badge = String(state.army.freeSettlers);
        if (tab.id === 'army' && state.army.totalSoldiers > 0) badge = String(state.army.totalSoldiers);
        if (tab.id === 'map' && state.alerts.length > 0) badge = String(state.alerts.length);

        return (
          <button
            type="button"
            key={tab.id}
            class={`m-dock-btn ${active ? 'active' : ''}`}
            data-testid={`dock-${tab.id}`}
            onClick={() => toggleTab(tab.id)}
          >
            <span class="m-dock-icon">{tab.icon}</span>
            <span class="m-dock-label">{t(tab.labelKey)}</span>
            {badge && <span class="m-dock-badge">{badge}</span>}
          </button>
        );
      })}
    </nav>
  );
}
