import { GameCommands, GameSnapshot } from '../app/GameStore';
import { DiplomacyManager, TRIBUTE_OFFERS } from '../game/Diplomacy';
import { ResourceType } from '../economy/types';
import { useTranslation } from '../i18n/i18n';
import { tResourceName } from '../i18n/gameNames';
import { ResourceIcon } from './ResourceIcon';

interface DiplomacyPanelProps {
  snap: GameSnapshot;
  commands: GameCommands;
}

const STANCE_STYLE: Record<
  string,
  { color: string; bg: string; icon: string }
> = {
  war: { color: '#ef9a9a', bg: 'rgba(180, 40, 40, 0.25)', icon: '⚔️' },
  ceasefire: { color: '#ffe082', bg: 'rgba(212, 160, 40, 0.25)', icon: '⏳' },
  peace: { color: '#81d4fa', bg: 'rgba(40, 120, 180, 0.25)', icon: '🕊️' },
  allied: { color: '#a5d6a7', bg: 'rgba(46, 125, 50, 0.28)', icon: '🤝' },
};

export function DiplomacyPanel({ snap, commands }: DiplomacyPanelProps) {
  const { locale, t } = useTranslation();
  const dip = snap.diplomacy;
  const st = STANCE_STYLE[dip.stance] ?? STANCE_STYLE.war;
  const gold = snap.resources[ResourceType.Gold] ?? 0;

  const canCeasefire =
    dip.stance === 'war' &&
    (dip.relation >= DiplomacyManager.CEASEFIRE_FREE_TRUST || gold >= DiplomacyManager.CEASEFIRE_GOLD_COST);
  const canPeace =
    (dip.stance === 'war' || dip.stance === 'ceasefire') &&
    dip.relation >= DiplomacyManager.PEACE_MIN_TRUST;
  const canAlly =
    dip.stance === 'peace' &&
    dip.relation >= DiplomacyManager.ALLIANCE_MIN_TRUST;

  const stanceLabel =
    dip.stance === 'ceasefire'
      ? `${t('dip.stance.ceasefire')} (${dip.ceasefireSeconds}s)`
      : dip.stance === 'peace'
      ? t('dip.stance.peace')
      : dip.stance === 'allied'
      ? t('dip.stance.allied')
      : t('dip.stance.war');

  return (
    <div class="outcome-backdrop" data-testid="diplomacy-panel">
      <div class="outcome-card" style={{ width: '540px', maxHeight: '85vh', overflowY: 'auto', textAlign: 'left' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h2 class="selection-title" style={{ margin: 0 }}>
            🕊️ {t('dip.title')}
          </h2>
          <button
            type="button"
            class="btn btn-sm"
            data-testid="btn-close-diplomacy"
            onClick={() => commands.toggleDiplomacyPanel()}
          >
            ✕
          </button>
        </div>

        <div
          style={{
            padding: '10px 12px',
            borderRadius: '8px',
            background: st.bg,
            border: `1px solid ${st.color}55`,
            marginBottom: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <strong style={{ color: st.color, fontSize: '0.95rem' }}>
              {st.icon} {stanceLabel}
            </strong>
            <span style={{ fontSize: '0.78rem', color: '#f3e5c3' }}>
              {t('dip.trust')}: <strong>{dip.relation}/100</strong>
            </span>
          </div>
          <div style={{ height: '6px', background: 'rgba(0,0,0,0.35)', borderRadius: '3px', overflow: 'hidden' }}>
            <div
              style={{
                width: `${dip.relation}%`,
                height: '100%',
                background: dip.relation >= 80 ? '#81c784' : dip.relation >= 55 ? '#4fc3f7' : '#e6b85c',
              }}
            />
          </div>
          {dip.sharedVision && (
            <div style={{ marginTop: '6px', fontSize: '0.74rem', color: '#a5d6a7' }}>
              👁️ {t('dip.sharedVisionActive')}
            </div>
          )}
        </div>

        <div style={{ marginBottom: '12px' }}>
          <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#f3e5c3', marginBottom: '6px' }}>
            📜 {t('dip.treatiesTitle')}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <button
              class="btn btn-sm"
              data-testid="btn-dip-ceasefire"
              disabled={!canCeasefire}
              onClick={() => commands.proposeCeasefire()}
            >
              ⏳ {t('dip.proposeCeasefire')}
            </button>
            <button
              class="btn btn-sm"
              data-testid="btn-dip-peace"
              disabled={!canPeace}
              onClick={() => commands.proposePeace()}
            >
              🕊️ {t('dip.proposePeace')}
            </button>
            <button
              class="btn btn-sm btn-primary"
              data-testid="btn-dip-ally"
              disabled={!canAlly}
              onClick={() => commands.proposeAlliance()}
            >
              🤝 {t('dip.proposeAlliance')}
            </button>
            {dip.stance !== 'war' && (
              <button
                class="btn btn-sm btn-danger"
                data-testid="btn-dip-war"
                onClick={() => commands.declareWar()}
              >
                ⚔️ {t('dip.declareWar')}
              </button>
            )}
          </div>
        </div>

        <div style={{ marginBottom: '12px' }}>
          <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#f3e5c3', marginBottom: '6px' }}>
            🎁 {t('dip.tributesTitle')}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            {TRIBUTE_OFFERS.map((offer) => {
              const have = snap.resources[offer.resource] ?? 0;
              const affordable = have >= offer.amount;
              return (
                <div
                  key={offer.resource}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr auto auto',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '5px 8px',
                    borderRadius: '5px',
                    background: 'rgba(255,255,255,0.04)',
                    fontSize: '0.78rem',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <ResourceIcon resource={offer.resource} size={15} />
                    {offer.amount}× {tResourceName(offer.resource, locale)}
                    <span style={{ color: '#9c8c72' }}>({have})</span>
                  </span>
                  <span style={{ color: '#81c784', fontWeight: 600 }}>+{offer.trustGain}</span>
                  <button
                    class="btn btn-sm"
                    data-testid={`btn-tribute-${offer.resource}`}
                    disabled={!affordable}
                    onClick={() => commands.sendTribute(offer.resource)}
                  >
                    {t('dip.sendGift')}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {dip.history.length > 0 && (
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '8px' }}>
            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#cbb99a', marginBottom: '4px' }}>
              {t('dip.logTitle')}
            </div>
            <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '0.72rem', color: '#d9ccb2' }}>
              {dip.history.slice(0, 5).map((entry, idx) => (
                <li key={idx}>{entry}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
