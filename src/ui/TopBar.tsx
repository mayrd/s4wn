import { GameStore, GameStoreState } from '../app/GameStore';
import { ResourceType } from '../economy/types';
import { ResourceIcon, SettlerIcon } from './ResourceIcon';
import { GearIcon } from './MenuIcons';
import { useTranslation } from '../i18n/i18n';
import { tResourceName } from '../i18n/gameNames';
import { getMedicineChainResourcesForNation } from '../game/TowerMedicine';

const BASE_EXPANDED_RESOURCES: ResourceType[] = [
  ResourceType.Wood,
  ResourceType.Planks,
  ResourceType.Stone,
  ResourceType.Coal,
  ResourceType.IronOre,
  ResourceType.IronIngots,
  ResourceType.Gold,
  ResourceType.Grain,
  ResourceType.Flour,
  ResourceType.Bread,
  ResourceType.Fish,
  ResourceType.Livestock,
  ResourceType.Meat,
  ResourceType.Water,
  ResourceType.Beer,
  ResourceType.Tools,
  ResourceType.Weapons,
];

export function TopBar({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, t } = useTranslation();
  const res = state.resources;
  const expandedResources: ResourceType[] = [
    ...BASE_EXPANDED_RESOURCES,
    ...getMedicineChainResourcesForNation(state.nation),
  ];
  const toggleDrawer = () => store.update({ resourceDrawerOpen: !state.resourceDrawerOpen });

  return (
    <>
      <header class="m-topbar">
        <button
          type="button"
          class="m-res-strip"
          onClick={toggleDrawer}
          aria-label={t('m.top.toggleStockpile')}
          data-testid="topbar-resources"
        >
          <span class="m-res-chip">
            <ResourceIcon resource={ResourceType.Planks} size={16} />
            <b>{res[ResourceType.Planks] ?? 0}</b>
          </span>
          <span class="m-res-chip">
            <ResourceIcon resource={ResourceType.Stone} size={16} />
            <b>{res[ResourceType.Stone] ?? 0}</b>
          </span>
          <span class="m-res-chip">
            <ResourceIcon resource={ResourceType.Gold} size={16} />
            <b>{res[ResourceType.Gold] ?? 0}</b>
          </span>
          <span
            class="m-res-chip m-res-settlers"
            data-testid="free-settlers-badge"
            title={`${t('m.top.freeSettlers')}: ${state.army.freeSettlers} · ${t('m.top.pop')}: ${state.army.housingUsed}/${state.army.housingCap}`}
          >
            <SettlerIcon size={16} />
            <b>{state.army.freeSettlers}</b>
            <small>/{state.army.housingCap}</small>
          </span>
        </button>

        <div class="m-top-actions">
          <button
            type="button"
            class={`m-icon-btn ${state.isFullscreen ? 'active' : ''}`}
            onClick={() => void store.commands.toggleFullscreen()}
            title={t(state.isFullscreen ? 'm.top.exitFullscreen' : 'm.top.fullscreen')}
            aria-label={t(state.isFullscreen ? 'm.top.exitFullscreen' : 'm.top.fullscreen')}
            aria-pressed={state.isFullscreen}
            data-testid="btn-fullscreen"
          >
            {state.isFullscreen ? (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M6 2.5 V6 H2.5" />
                <path d="M10 2.5 V6 H13.5" />
                <path d="M6 13.5 V10 H2.5" />
                <path d="M10 13.5 V10 H13.5" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2.5 6 V2.5 H6" />
                <path d="M10 2.5 H13.5 V6" />
                <path d="M2.5 10 V13.5 H6" />
                <path d="M10 13.5 H13.5 V10" />
              </svg>
            )}
          </button>
          <button
            type="button"
            class="m-icon-btn"
            onClick={() => store.commands.cycleGameSpeed()}
            title={t('m.top.speed')}
          >
            {state.isPaused ? '⏸' : `${state.gameSpeed}×`}
          </button>
          <button
            type="button"
            class="m-icon-btn"
            onClick={() => store.update({ pauseMenuOpen: true })}
            aria-label={t('top.menu')}
            data-testid="btn-menu"
          >
            <GearIcon size={18} />
          </button>
        </div>
      </header>

      {state.resourceDrawerOpen && (
        <div class="m-res-popover" onClick={toggleDrawer}>
          <div class="m-res-grid" onClick={(e) => e.stopPropagation()}>
            {expandedResources.map((r) => (
              <div class="m-res-cell" key={r}>
                <ResourceIcon resource={r} size={16} />
                <span class="m-res-label">{tResourceName(r, locale)}</span>
                <b>{res[r] ?? 0}</b>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
