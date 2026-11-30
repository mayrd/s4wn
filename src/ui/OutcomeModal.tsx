import { GameCommands, GameSnapshot } from '../app/GameStore';
import { MatchTimelinePoint } from '../game/MatchStats';
import { useTranslation } from '../i18n/i18n';
import { TranslationKey } from '../i18n/translations';

interface OutcomeModalProps {
  snapshot: GameSnapshot;
  commands: GameCommands;
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function buildPolyline(
  pts: MatchTimelinePoint[],
  pick: (p: MatchTimelinePoint) => number,
  w: number,
  h: number,
): string {
  if (pts.length === 0) return '';
  const data = pts.length >= 2 ? pts : [pts[0], pts[0]];
  const max = Math.max(1, ...data.map(pick));
  return data
    .map((p, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - (pick(p) / max) * (h - 10) - 5;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export function OutcomeModal({ snapshot, commands }: OutcomeModalProps) {
  const { t } = useTranslation();
  if (snapshot.outcome === 'playing') return null;

  const isVictory = snapshot.outcome === 'victory';
  const nationKey = `nation.${snapshot.nation}` as TranslationKey;
  const nationLabel = t(nationKey);
  const stats = snapshot.matchStats;
  const timeline = stats?.timeline ?? [];

  const isCampaign = Boolean(snapshot.campaignProgress);
  const isFinalCampaignWin = isVictory && isCampaign && !snapshot.nextCampaignMission;

  const chartW = 460;
  const chartH = 110;

  return (
    <div class="outcome-backdrop" data-testid="outcome-modal">
      <div class="outcome-card outcome-summary-card">
        <div class={`outcome-banner ${isVictory ? 'outcome-banner-win' : 'outcome-banner-loss'}`}>
          <h2 class="selection-title" style={{ margin: 0, fontSize: '22px' }}>
            {isVictory
              ? `🏆 ${t('outcome.victoryTitle', { nation: nationLabel })}`
              : `💀 ${t('outcome.defeatTitle')}`}
          </h2>
          <p class="selection-meta" style={{ margin: '4px 0 0' }}>
            {isVictory ? t('outcome.victoryDesc') : t('outcome.defeatDesc')}
          </p>
          {isFinalCampaignWin && (
            <div class="outcome-campaign-badge" data-testid="campaign-complete-badge">
              👑 {t('outcome.campaignComplete')}
            </div>
          )}
        </div>

        <div class="outcome-kpi-grid" data-testid="outcome-stats-grid">
          <div class="outcome-kpi">
            <span class="outcome-kpi-label">{t('outcome.statTime')}</span>
            <span class="outcome-kpi-val">{formatDuration(snapshot.gameTime)}</span>
          </div>
          <div class="outcome-kpi">
            <span class="outcome-kpi-label">{t('outcome.statTerritory')}</span>
            <span class="outcome-kpi-val">{(stats?.territoryPercent ?? 0).toFixed(1)}%</span>
          </div>
          <div class="outcome-kpi">
            <span class="outcome-kpi-label">{t('outcome.statPeakPop')}</span>
            <span class="outcome-kpi-val">{Math.max(snapshot.population, stats?.peakPopulation ?? 0)}</span>
          </div>
          <div class="outcome-kpi">
            <span class="outcome-kpi-label">{t('outcome.statPeakMil')}</span>
            <span class="outcome-kpi-val">{Math.max(snapshot.militaryCount, stats?.peakMilitary ?? 0)}</span>
          </div>
          <div class="outcome-kpi">
            <span class="outcome-kpi-label">{t('outcome.statBuildings')}</span>
            <span class="outcome-kpi-val">
              {stats?.buildingsConstructed ?? 0} / {stats?.buildingsLost ?? 0}
            </span>
          </div>
          <div class="outcome-kpi">
            <span class="outcome-kpi-label">{t('outcome.statDefeated')}</span>
            <span class="outcome-kpi-val">{stats?.enemyUnitsDefeated ?? 0}</span>
          </div>
          <div class="outcome-kpi">
            <span class="outcome-kpi-label">{t('outcome.statVeins')}</span>
            <span class="outcome-kpi-val">{stats?.veinsDiscovered ?? 0}</span>
          </div>
          <div class="outcome-kpi">
            <span class="outcome-kpi-label">{t('outcome.statPurified')}</span>
            <span class="outcome-kpi-val">{stats?.tilesPurified ?? 0}</span>
          </div>
        </div>

        {timeline.length > 0 && (
          <div class="outcome-chart-wrap" data-testid="outcome-timeline-chart">
            <div class="outcome-chart-header">
              <span>{t('outcome.chartTitle')}</span>
              <div class="outcome-chart-legend">
                <span><i style={{ background: '#4fc3f7' }} /> {t('outcome.legendPop')}</span>
                <span><i style={{ background: '#ef5350' }} /> {t('outcome.legendMil')}</span>
                <span><i style={{ background: '#81c784' }} /> {t('outcome.legendTerr')}</span>
                <span><i style={{ background: '#e6b85c' }} /> {t('outcome.legendStock')}</span>
              </div>
            </div>
            <svg viewBox={`0 0 ${chartW} ${chartH}`} class="outcome-chart-svg">
              <line x1="0" y1={chartH * 0.25} x2={chartW} y2={chartH * 0.25} stroke="rgba(255,255,255,0.08)" />
              <line x1="0" y1={chartH * 0.5} x2={chartW} y2={chartH * 0.5} stroke="rgba(255,255,255,0.08)" />
              <line x1="0" y1={chartH * 0.75} x2={chartW} y2={chartH * 0.75} stroke="rgba(255,255,255,0.08)" />
              <polyline
                fill="none"
                stroke="#4fc3f7"
                strokeWidth="2"
                points={buildPolyline(timeline, (p) => p.population, chartW, chartH)}
              />
              <polyline
                fill="none"
                stroke="#ef5350"
                strokeWidth="2"
                points={buildPolyline(timeline, (p) => p.military, chartW, chartH)}
              />
              <polyline
                fill="none"
                stroke="#81c784"
                strokeWidth="2"
                points={buildPolyline(timeline, (p) => p.territoryTiles, chartW, chartH)}
              />
              <polyline
                fill="none"
                stroke="#e6b85c"
                strokeWidth="2"
                points={buildPolyline(timeline, (p) => p.stockpileTotal, chartW, chartH)}
              />
            </svg>
          </div>
        )}

        <div class="outcome-actions">
          {isVictory && snapshot.nextCampaignMission && (
            <button
              class="btn btn-primary"
              data-testid="btn-next-campaign"
              onClick={() => commands.startCampaignMission(snapshot.nextCampaignMission!.id)}
            >
              ▶ {t('outcome.nextMission', { title: snapshot.nextCampaignMission.title })}
            </button>
          )}
          <button
            class={isVictory && snapshot.nextCampaignMission ? 'btn' : 'btn btn-primary'}
            onClick={() => commands.startNewSkirmish(snapshot.nation)}
          >
            {t('outcome.playAgain')}
          </button>
          <button class="btn" onClick={() => commands.exitToMenu()}>
            {t('outcome.returnMenu')}
          </button>
        </div>
      </div>
    </div>
  );
}
