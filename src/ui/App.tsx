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

export function App({ store }: { store: GameStore }) {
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
    state.pavingRoadMode ||
    state.settingWorkArea ||
    state.pingMode;

  const canConfirm =
    (state.pavingRoadMode && state.pendingRoadCount > 0) ||
    Boolean(state.pendingPlacementTile?.valid);

  return (
    <div class="m-root m-playing">
      <TopBar state={state} store={store} />

      {/* Right-Edge One-Handed Zoom & Castle Focus Rail */}
      <div class="m-zoom-rail" aria-label="Camera Zoom Controls">
        <button
          type="button"
          class="m-rail-btn"
          aria-label="Zoom In"
          onClick={() => store.commands.setZoom(state.zoom * 1.2)}
        >
          +
        </button>
        <button
          type="button"
          class="m-rail-btn"
          aria-label="Zoom Out"
          onClick={() => store.commands.setZoom(state.zoom / 1.2)}
        >
          −
        </button>
        <button
          type="button"
          class="m-rail-btn"
          aria-label="Center on Castle"
          onClick={() => store.commands.focusCastle()}
        >
          🏰
        </button>
      </div>

      {/* Floating Alert Jump Pill */}
      {state.alerts.length > 0 && !isPlacing && (
        <button
          type="button"
          class="m-alert-pill"
          onClick={() => store.commands.focusTile(state.alerts[0].x, state.alerts[0].y)}
        >
          🔔 {state.alerts[0].title}
        </button>
      )}

      {/* Floating Toast Notification */}
      {state.toast && <div class="m-toast">{state.toast}</div>}

      {/* Floating Confirm / Cancel Bar for Placement & Road Paving */}
      {isPlacing && (
        <div class="m-confirm-bar" data-testid="placement-bar">
          <span class="m-confirm-hint">
            {state.pavingRoadMode
              ? state.pendingRoadCount > 0
                ? `Road: ${state.pendingRoadCount} tiles`
                : 'Drag across land to pave'
              : state.settingWorkArea
                ? 'Tap map to set Work Flag'
                : state.pingMode
                  ? 'Tap map to Ping Allies'
                  : state.pendingPlacementTile
                    ? state.pendingPlacementTile.valid
                      ? 'Spot ready — tap ✓ to build'
                      : 'Invalid spot — tap a green badge'
                    : 'Tap a green spot to place'}
          </span>
          <div class="m-confirm-btns">
            {(state.placingBuilding !== null || state.placingDecoration !== null || state.pavingRoadMode) && (
              <button
                type="button"
                class="m-action-btn primary"
                disabled={!canConfirm}
                data-testid="btn-confirm-place"
                onClick={() => store.commands.confirmPlacement()}
              >
                ✓ Build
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
