import { GameStore, GameStoreState } from '../app/GameStore';
import { useTranslation } from '../i18n/i18n';

export function OutcomeModal({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { t } = useTranslation();
  if (state.outcome === 'playing') return null;
  const win = state.outcome === 'victory';
  const mins = Math.floor(state.gameTime / 60);
  const secs = Math.floor(state.gameTime % 60);

  return (
    <div class="m-modal-backdrop">
      <div class="m-modal-card" data-testid="outcome-modal">
        <h2>{win ? `🏆 ${t('outcome.victory')}` : `⚔️ ${t('m.outcome.defeatTitle')}`}</h2>
        <p class="m-muted">
          {t('m.outcome.matchTime')}: <b>{mins}m {secs}s</b> · {t('m.top.soldiers')}:{' '}
          <b>{state.army.totalSoldiers}</b> · {t('m.outcome.strength')}:{' '}
          <b>{state.army.combatStrength}%</b>
        </p>
        {state.matchStats && (
          <div class="m-stats-grid">
            <div class="m-stat-box">
              <small>{t('m.outcome.buildings')}</small>
              <b>{state.matchStats.buildingsConstructed}</b>
            </div>
            <div class="m-stat-box">
              <small>{t('m.outcome.trails')}</small>
              <b>{state.matchStats.stoneRoadsBuilt}</b>
            </div>
            <div class="m-stat-box">
              <small>{t('m.outcome.foesDefeated')}</small>
              <b>{state.matchStats.enemyUnitsDefeated}</b>
            </div>
            <div class="m-stat-box">
              <small>{t('m.outcome.veinsFound')}</small>
              <b>{state.matchStats.veinsDiscovered}</b>
            </div>
          </div>
        )}
        <button
          type="button"
          class="m-cta-btn"
          onClick={() => store.commands.returnToMenu()}
        >
          {t('outcome.returnMenu')}
        </button>
      </div>
    </div>
  );
}
