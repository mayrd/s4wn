import { GameStore, GameStoreState } from '../app/GameStore';
import { getPlayerColor } from '../app/AssetManifest';
import { useTranslation } from '../i18n/i18n';
import type { TranslationKey } from '../i18n/translations';
import { CrossedSwordsIcon, FactionEmblem, PlayIcon, TrophyIcon } from './MenuIcons';

const NATION_NAME_KEYS: Record<string, TranslationKey> = {
  romans: 'nation.romans',
  vikings: 'nation.vikings',
  mayans: 'nation.mayans',
};

export function OutcomeModal({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { t } = useTranslation();
  if (state.outcome === 'playing') return null;
  const win = state.outcome === 'victory';
  const mins = Math.floor(state.gameTime / 60);
  const secs = Math.floor(state.gameTime % 60);
  const isCouchRoom = Boolean(state.mpConnected && state.mpRoom);
  const isHost = state.localPlayerId === 1;

  return (
    <div class="m-modal-backdrop">
      <div
        class={`m-modal-card m-outcome-card ${win ? 'is-victory' : 'is-defeat'}`}
        data-testid="outcome-modal"
      >
        <div class="m-outcome-head">
          <div class={`m-outcome-crest ${win ? 'is-victory' : 'is-defeat'}`} aria-hidden="true">
            {win ? <TrophyIcon size={32} /> : <CrossedSwordsIcon size={32} />}
          </div>
          <h2>{win ? t('outcome.victory') : t('m.outcome.defeatTitle')}</h2>
        </div>

        <div class="m-ornament-rule" aria-hidden="true" />

        {win && state.campaign && (
          <p class="m-campaign-victory-desc">{t('m.campaign.victoryDesc')}</p>
        )}

        <div class="m-outcome-summary">
          <span class="m-outcome-pill">
            <small>{t('m.outcome.matchTime')}</small>
            <b>
              {mins}m {secs}s
            </b>
          </span>
          <span class="m-outcome-pill">
            <small>{t('m.top.soldiers')}</small>
            <b>{state.army.totalSoldiers}</b>
          </span>
          <span class="m-outcome-pill">
            <small>{t('m.outcome.strength')}</small>
            <b>{state.army.combatStrength}%</b>
          </span>
        </div>

        {state.matchStandings && state.matchStandings.length > 1 && (
          <div class="m-standings-list" data-testid="outcome-standings">
            <div class="m-standings-title">{t('m.outcome.standings')}</div>
            {state.matchStandings.map((row) => (
              <div
                key={row.playerId}
                class={`m-standings-row ${row.isWinner ? 'is-winner' : ''} ${row.playerId === state.localPlayerId ? 'is-me' : ''}`}
              >
                <span class="m-dot" style={{ background: getPlayerColor(row.playerId).hex }} />
                <FactionEmblem nation={row.nation} size={18} />
                <b class="m-standings-name">
                  P{row.playerId}{' '}
                  <small>
                    {t(NATION_NAME_KEYS[row.nation] ?? 'nation.romans')} ·{' '}
                    {t('m.outcome.teamShort', { team: row.team })}
                    {!row.isHuman ? ` · ${t('m.outcome.aiTag')}` : ''}
                  </small>
                </b>
                <span class="m-standings-stat">
                  {t('m.outcome.buildingsShort')} {row.buildings} · {t('m.outcome.soldiersShort')} {row.soldiers}
                </span>
                {row.isWinner && <span class="m-win-badge">🏆</span>}
              </div>
            ))}
          </div>
        )}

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
        {win && state.campaign && !state.campaign.nextMissionId && (
          <div class="m-campaign-all-done" data-testid="campaign-all-done">
            {t('m.campaign.allDone')}
          </div>
        )}
        <div class="m-modal-actions">
          {win && state.campaign?.nextMissionId && (
            <button
              type="button"
              class="m-cta-btn"
              data-testid="btn-next-campaign"
              onClick={() => store.commands.startCampaignMission(state.campaign!.nextMissionId!)}
            >
              <PlayIcon size={15} />
              <span>{t('m.campaign.nextChapter')}</span>
            </button>
          )}
          {isCouchRoom && (
            <>
              <button
                type="button"
                class="m-cta-btn"
                data-testid="btn-couch-rematch"
                onClick={() => store.commands.requestCouchRematch()}
              >
                <PlayIcon size={15} />
                <span>{t('m.outcome.rematch')}</span>
              </button>
              {isHost && (
                <button
                  type="button"
                  class="m-secondary-btn"
                  data-testid="btn-couch-lobby"
                  onClick={() => store.commands.returnToCouchLobby()}
                >
                  {t('m.outcome.returnLobby')}
                </button>
              )}
            </>
          )}
          <button
            type="button"
            class={win && state.campaign?.nextMissionId || isCouchRoom ? 'm-secondary-btn' : 'm-cta-btn'}
            onClick={() => store.commands.returnToMenu()}
          >
            {t('outcome.returnMenu')}
          </button>
        </div>
      </div>
    </div>
  );
}
