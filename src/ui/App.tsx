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

      {/* Floating Toast Notification */}
      {state.toast && <div class="m-toast">{state.toast}</div>}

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
