import { Component, type ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { GameStore, GameStoreState } from '../app/GameStore';
import { MainMenu } from './MainMenu';
import { TopBar } from './TopBar';
import { BottomDock } from './BottomDock';
import { BuildPanel } from './BuildPanel';
import { SelectionPanel } from './SelectionPanel';
import { ArmyDrawer, EconomyDrawer, MapDrawer, SettlersDrawer } from './MobileDrawers';
import { PauseModal } from './PauseModal';
import { OutcomeModal } from './OutcomeModal';
import { CampaignHud } from './CampaignHud';
import { CastleIcon } from './MenuIcons';
import { i18n, useTranslation } from '../i18n/i18n';
import { tGameAlert } from '../i18n/gameNames';

export class AppErrorBoundary extends Component<
  { store: GameStore; children: ComponentChildren },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(err: unknown): void {
    console.error('SCE UI render error:', err);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div class="m-modal-backdrop" style={{ pointerEvents: 'auto' }}>
          <div class="m-modal-card">
            <h2>Settlers Couch Edition (SCE)</h2>
            <p class="m-muted">{i18n.t('m.toast.loadFailed')}</p>
            <button
              type="button"
              class="m-cta-btn"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.store.commands.returnToMenu();
              }}
            >
              {i18n.t('outcome.returnMenu')}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App({ store }: { store: GameStore }) {
  const { locale, t } = useTranslation();
  const [state, setState] = useState<GameStoreState>(store.state);

  useEffect(() => store.subscribe(setState), [store]);

  if (state.screen === 'menu') {
    return (
      <div class="m-root">
        <MainMenu state={state} store={store} />
        {state.toast && <div class="m-toast">{state.toast}</div>}
      </div>
    );
  }

  const isPlacing =
    state.placingBuilding !== null ||
    state.placingDecoration !== null ||
    state.settingWorkArea ||
    state.pingMode;

  const canConfirm = Boolean(state.pendingPlacementTile?.valid);
  const topAlert = state.alerts[0] ?? null;
  const topAlertText = topAlert ? tGameAlert(topAlert, locale) : null;

  return (
    <div class="m-root m-playing">
      <TopBar state={state} store={store} />

      {/* Right-Edge One-Handed Zoom & Castle Focus Rail */}
      <div class="m-zoom-rail" aria-label={t('m.zoom.controls')}>
        <button
          type="button"
          class="m-rail-btn"
          aria-label={t('m.zoom.in')}
          onClick={() => store.commands.setZoom(state.zoom * 1.2)}
        >
          +
        </button>
        <button
          type="button"
          class="m-rail-btn"
          aria-label={t('m.zoom.out')}
          onClick={() => store.commands.setZoom(state.zoom / 1.2)}
        >
          −
        </button>
        <button
          type="button"
          class="m-rail-btn"
          aria-label={t('m.zoom.centerCastle')}
          onClick={() => store.commands.focusCastle()}
        >
          <CastleIcon size={19} />
        </button>
        <button
          type="button"
          class={`m-rail-btn ${state.wakeLockEnabled ? 'active' : ''}`}
          aria-label={t(state.wakeLockEnabled ? 'm.top.wakeLockOn' : 'm.top.wakeLockOff')}
          title={t(state.wakeLockEnabled ? 'm.top.wakeLockOn' : 'm.top.wakeLockOff')}
          aria-pressed={state.wakeLockEnabled}
          data-testid="btn-wakelock"
          onClick={() => void store.commands.toggleWakeLock()}
        >
          {state.wakeLockEnabled ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" fill="currentColor" fill-opacity="0.28" />
              <line x1="12" y1="2.5" x2="12" y2="5.2" />
              <line x1="12" y1="18.8" x2="12" y2="21.5" />
              <line x1="2.5" y1="12" x2="5.2" y2="12" />
              <line x1="18.8" y1="12" x2="21.5" y2="12" />
              <line x1="5.3" y1="5.3" x2="7.2" y2="7.2" />
              <line x1="16.8" y1="16.8" x2="18.7" y2="18.7" />
              <line x1="18.7" y1="5.3" x2="16.8" y2="7.2" />
              <line x1="7.2" y1="16.8" x2="5.3" y2="18.7" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a7 7 0 1 0 11 11z" />
            </svg>
          )}
        </button>
      </div>

      {/* Collapsible Settlers II Campaign Goal Banner */}
      {state.campaign && !isPlacing && <CampaignHud state={state} store={store} />}

      {/* Floating Alert Jump Pill */}
      {topAlert && topAlertText && !isPlacing && (
        <button
          type="button"
          class={`m-alert-pill ${state.campaign ? 'below-campaign' : ''}`}
          data-testid="alert-pill"
          title={topAlertText.detail}
          onClick={() => store.commands.focusTile(topAlert.x, topAlert.y)}
        >
          🔔 {topAlertText.title}
        </button>
      )}

      {/* Floating Ally Ping Jump Pill */}
      {state.latestPing && !isPlacing && (
        <button
          type="button"
          class={`m-ping-pill intent-${state.latestPing.intent}`}
          data-testid="ping-jump-pill"
          onClick={() => {
            const p = state.latestPing;
            if (!p) return;
            store.commands.focusTile(p.x, p.y);
            store.update({ latestPing: null });
          }}
        >
          <span>{state.latestPing.intent === 'attack' ? '⚔️' : state.latestPing.intent === 'defend' ? '🛡️' : state.latestPing.intent === 'goods' ? '📦' : '📍'}</span>
          <b>P{state.latestPing.from}: {state.latestPing.label}</b>
        </button>
      )}

      {/* Floating Toast Notification */}
      {state.toast && (
        <div
          class={`m-toast ${state.resourceDrawerOpen ? 'm-toast-bottom' : ''}`}
          data-testid="hud-toast"
        >
          {state.toast}
        </div>
      )}

      {/* Floating Confirm / Cancel Bar for Placement */}
      {isPlacing && (
        <div class="m-confirm-bar" data-testid="placement-bar">
          <span class="m-confirm-hint">
            {state.settingWorkArea
              ? t('m.build.setWorkFlag')
              : state.pingMode
                ? t('m.build.pingHint')
                : state.pendingPlacementTile
                  ? state.pendingPlacementTile.valid
                    ? t('m.build.spotReady')
                    : t('m.build.spotInvalid')
                  : t('m.build.tapGreenSpot')}
          </span>
          <div class="m-confirm-btns">
            {(state.placingBuilding !== null || state.placingDecoration !== null) && (
              <button
                type="button"
                class="m-action-btn primary"
                disabled={!canConfirm}
                data-testid="btn-confirm-place"
                onClick={() => store.commands.confirmPlacement()}
              >
                {t('m.build.confirm')}
              </button>
            )}
            <button
              type="button"
              class="m-action-btn"
              data-testid="btn-cancel-mode"
              onClick={() => store.commands.cancelModes()}
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Active Bottom Drawer OR Context Selection Sheet */}
      <div class="m-bottom-stack">
        {!isPlacing && state.activeTab === 'build' && <BuildPanel state={state} store={store} />}
        {!isPlacing && state.activeTab === 'settlers' && <SettlersDrawer state={state} store={store} />}
        {!isPlacing && state.activeTab === 'economy' && <EconomyDrawer state={state} store={store} />}
        {!isPlacing && state.activeTab === 'army' && <ArmyDrawer state={state} store={store} />}
        {!isPlacing && state.activeTab === 'map' && <MapDrawer state={state} store={store} />}
        {!isPlacing && state.activeTab === 'none' && <SelectionPanel state={state} store={store} />}

        <BottomDock state={state} store={store} />
      </div>

      <PauseModal state={state} store={store} />
      <OutcomeModal state={state} store={store} />
    </div>
  );
}
