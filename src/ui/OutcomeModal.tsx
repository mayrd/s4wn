import { GameStore, GameStoreState } from '../app/GameStore';

export function OutcomeModal({ state, store }: { state: GameStoreState; store: GameStore }) {
  if (state.outcome === 'playing') return null;
  const win = state.outcome === 'victory';
  const mins = Math.floor(state.gameTime / 60);
  const secs = Math.floor(state.gameTime % 60);

  return (
    <div class="m-modal-backdrop">
      <div class="m-modal-card" data-testid="outcome-modal">
        <h2>{win ? '🏆 Victory!' : '⚔️ Settlement Fallen'}</h2>
        <p class="m-muted">
          Match Time: <b>{mins}m {secs}s</b> · Soldiers: <b>{state.army.totalSoldiers}</b> · Strength: <b>{state.army.combatStrength}%</b>
        </p>
        {state.matchStats && (
          <div class="m-stats-grid">
            <div class="m-stat-box">
              <small>Buildings</small>
              <b>{state.matchStats.buildingsConstructed}</b>
            </div>
            <div class="m-stat-box">
              <small>Trails</small>
              <b>{state.matchStats.stoneRoadsBuilt}</b>
            </div>
            <div class="m-stat-box">
              <small>Foes Defeated</small>
              <b>{state.matchStats.enemyUnitsDefeated}</b>
            </div>
            <div class="m-stat-box">
              <small>Veins Found</small>
              <b>{state.matchStats.veinsDiscovered}</b>
            </div>
          </div>
        )}
        <button
          type="button"
          class="m-cta-btn"
          onClick={() => store.commands.returnToMenu()}
        >
          Back to Menu
        </button>
      </div>
    </div>
  );
}
