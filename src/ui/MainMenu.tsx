import { useEffect, useState } from 'preact/hooks';
import { GameStore, GameStoreState, MapSizeOption } from '../app/GameStore';
import { CouchNation } from '../game/CouchMatchSetup';
import { CAMPAIGN_MISSION_LIST } from '../game/CampaignMissions';
import { DifficultyLevel } from '../game/EnemyAI';
import { getPlayerColor, NATION_META, UI_ASSETS, versionedAssetUrl } from '../app/AssetManifest';
import { RoomSeatInfo } from '../core/MultiplayerNetcode';
import { QrCodeSvg } from './QrCodeSvg';
import {
  CastleIcon,
  CouchShieldsIcon,
  FactionEmblem,
  PlayIcon,
  SaveIcon,
  ScrollMapIcon,
} from './MenuIcons';
import { useTranslation } from '../i18n/i18n';
import type { TranslationKey } from '../i18n/translations';
import { Locale } from '../i18n/types';

const NATIONS: CouchNation[] = ['romans', 'vikings', 'mayans'];
const NATION_NAME_KEYS: Record<CouchNation, TranslationKey> = {
  romans: 'nation.romans',
  vikings: 'nation.vikings',
  mayans: 'nation.mayans',
};
const NATION_TAG_KEYS: Record<CouchNation, TranslationKey> = {
  romans: 'm.nation.romans.tag',
  vikings: 'm.nation.vikings.tag',
  mayans: 'm.nation.mayans.tag',
};
const DIFF_KEYS: Record<DifficultyLevel, TranslationKey> = {
  easy: 'menu.diff.easy',
  normal: 'menu.diff.normal',
  hard: 'menu.diff.hard',
};
const LOCALES: Array<{ id: Locale; label: string }> = [
  { id: 'en', label: 'EN' },
  { id: 'de', label: 'DE' },
  { id: 'fr', label: 'FR' },
  { id: 'es', label: 'ES' },
];

export function MainMenu({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, setLocale, t } = useTranslation();
  const urlRoom =
    typeof window !== 'undefined'
      ? (new URLSearchParams(window.location.search).get('room') ?? '').toUpperCase()
      : '';

  const [modeTab, setModeTab] = useState<'solo' | 'campaign' | 'couch'>(urlRoom ? 'couch' : 'solo');
  const [nation, setNation] = useState<CouchNation>('romans');
  const [mapSize, setMapSize] = useState<MapSizeOption>(72);
  const [aiCount, setAiCount] = useState<number>(1);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('normal');

  // Couch room state
  const [couchMode, setCouchMode] = useState<'coop' | 'pvp'>('coop');
  const [joinCode, setJoinCode] = useState<string>(urlRoom);
  const [busy, setBusy] = useState(false);

  const [localSeats, setLocalSeats] = useState<RoomSeatInfo[]>([
    { playerId: 1, kind: 'human', nation: 'romans', team: 1, connected: true },
    { playerId: 2, kind: 'human', nation: 'vikings', team: 1, connected: false },
    { playerId: 3, kind: 'ai', nation: 'mayans', team: 2, difficulty: 'normal' },
    { playerId: 4, kind: 'ai', nation: 'romans', team: 2, difficulty: 'normal' },
  ]);

  useEffect(() => {
    if (state.mpRoom?.seats) {
      setLocalSeats(state.mpRoom.seats);
    }
  }, [state.mpRoom]);

  const isHost = state.mpRoom && state.localPlayerId === 1;
  const shareUrl =
    state.mpRoom && typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?room=${state.mpRoom.roomCode}`
      : '';

  const cycleSeatKind = (idx: number) => {
    if (idx === 0 || !isHost) return;
    const next = localSeats.map((s, i) => {
      if (i !== idx) return s;
      const order: Array<'human' | 'ai' | 'empty'> = ['human', 'ai', 'empty'];
      const kind = order[(order.indexOf(s.kind) + 1) % order.length];
      return { ...s, kind, difficulty: kind === 'ai' ? (s.difficulty ?? 'normal') : undefined };
    });
    setLocalSeats(next);
    store.commands.updateCouchSeats(next);
  };

  const cycleSeatNation = (idx: number) => {
    if (!isHost) return;
    const next = localSeats.map((s, i) => {
      if (i !== idx) return s;
      const nat = NATIONS[(NATIONS.indexOf(s.nation) + 1) % NATIONS.length];
      return { ...s, nation: nat };
    });
    setLocalSeats(next);
    store.commands.updateCouchSeats(next);
  };

  const cycleSeatTeam = (idx: number) => {
    if (!isHost) return;
    const next = localSeats.map((s, i) => (i === idx ? { ...s, team: (s.team % 4) + 1 } : s));
    setLocalSeats(next);
    store.commands.updateCouchSeats(next);
  };

  return (
    <div class="m-menu-overlay" data-testid="main-menu">
      <div class="m-menu-card">
        <div class="m-menu-top">
          <div class="m-brand-lockup">
            <img
              class="m-brand-logo"
              src={versionedAssetUrl(UI_ASSETS.logo)}
              alt="Settlers Couch Edition (SCE)"
              width={54}
              height={54}
            />
            <div class="m-brand-text">
              <h1 class="m-brand">Settlers Couch Edition</h1>
              <p class="m-subtitle">{t('m.menu.subtitle')}</p>
            </div>
          </div>
          <div class="m-lang-row">
            {LOCALES.map((l) => (
              <button
                type="button"
                key={l.id}
                class={`m-lang-btn ${locale === l.id ? 'active' : ''}`}
                data-testid={`lang-${l.id}`}
                onClick={() => setLocale(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>

        <div class="m-ornament-rule" aria-hidden="true" />

        <div class="m-mode-tabs">
          <button
            type="button"
            class={`m-mode-tab ${modeTab === 'solo' ? 'active' : ''}`}
            data-testid="tab-solo"
            onClick={() => setModeTab('solo')}
          >
            <span class="m-tab-inner">
              <CastleIcon size={16} />
              <span>{t('m.menu.soloTab')}</span>
            </span>
          </button>
          <button
            type="button"
            class={`m-mode-tab ${modeTab === 'campaign' ? 'active' : ''}`}
            data-testid="tab-campaign"
            onClick={() => setModeTab('campaign')}
          >
            <span class="m-tab-inner">
              <ScrollMapIcon size={16} />
              <span>{t('m.menu.campaignTab')}</span>
            </span>
          </button>
          <button
            type="button"
            class={`m-mode-tab ${modeTab === 'couch' ? 'active' : ''}`}
            data-testid="tab-couch"
            onClick={() => setModeTab('couch')}
          >
            <span class="m-tab-inner">
              <CouchShieldsIcon size={16} />
              <span>{t('m.menu.couchTab')}</span>
            </span>
          </button>
        </div>

        {modeTab === 'campaign' && (
          <div class="m-menu-body">
            <div class="m-campaign-intro">
              <b>{t('m.campaign.header')}</b>
              <small>{t('m.campaign.subtitle')}</small>
            </div>
            <div class="m-campaign-list">
              {CAMPAIGN_MISSION_LIST.map((m) => {
                const done = state.completedCampaigns.includes(m.id);
                const c1Done = state.completedCampaigns.includes('c1_beginning');
                return (
                  <div
                    class={`m-campaign-card ${done ? 'completed' : ''}`}
                    key={m.id}
                    data-testid={`campaign-card-${m.id}`}
                  >
                    <div class="m-campaign-card-head">
                      <div>
                        <div class="m-campaign-title-row">
                          <span class="m-chapter-seal" aria-hidden="true">
                            {m.order === 1 ? 'I' : 'II'}
                          </span>
                          <b>{t(m.titleKey as TranslationKey)}</b>
                          {done && <span class="m-done-pill">{t('m.campaign.completed')}</span>}
                          {!done && !m.hasEnemy && (
                            <span class="m-tut-pill">{t('m.campaign.tutorialBadge')}</span>
                          )}
                        </div>
                        <small class="m-campaign-sub">{t(m.subtitleKey as TranslationKey)}</small>
                      </div>
                      <span class="m-size-chip">
                        {m.mapSize}×{m.mapSize}
                      </span>
                    </div>
                    <p class="m-campaign-desc">{t(m.descKey as TranslationKey)}</p>
                    {m.order === 2 && !c1Done && (
                      <div class="m-campaign-note">{t('m.campaign.recommendedOrder')}</div>
                    )}
                    <button
                      type="button"
                      class="m-cta-btn"
                      data-testid={`btn-start-campaign-${m.id}`}
                      onClick={() => store.commands.startCampaignMission(m.id)}
                    >
                      <PlayIcon size={15} />
                      <span>{t('m.campaign.startMission')}</span>
                    </button>
                  </div>
                );
              })}
            </div>
            {state.hasSave && (
              <button
                type="button"
                class="m-secondary-btn"
                data-testid="btn-continue-save"
                onClick={() => store.commands.continueSavedGame()}
              >
                <SaveIcon size={15} />
                <span>{t('m.menu.continue')}</span>
              </button>
            )}
          </div>
        )}

        {modeTab === 'solo' && (
          <div class="m-menu-body">
            <div>
              <label class="m-field-label">{t('m.menu.faction')}</label>
              <div class="m-nation-grid">
                {NATIONS.map((n) => (
                  <button
                    type="button"
                    key={n}
                    class={`m-nation-btn ${nation === n ? 'active' : ''}`}
                    style={{ '--nation-accent': NATION_META[n].color } as Record<string, string>}
                    data-testid={`nation-${n}`}
                    onClick={() => setNation(n)}
                  >
                    <FactionEmblem nation={n} size={30} />
                    <b>{t(NATION_NAME_KEYS[n])}</b>
                    <small>{t(NATION_TAG_KEYS[n])}</small>
                  </button>
                ))}
              </div>
            </div>

            <div class="m-row-2 m-stack-mobile">
              <div>
                <label class="m-field-label">{t('m.menu.aiOpponents')}</label>
                <div class="m-seg-group full">
                  {[1, 2, 3].map((c) => (
                    <button
                      type="button"
                      key={c}
                      class={`m-seg-btn ${aiCount === c ? 'active' : ''}`}
                      onClick={() => setAiCount(c)}
                    >
                      {t('m.menu.aiCount', { count: c })}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label class="m-field-label">{t('menu.difficulty')}</label>
                <div class="m-seg-group full">
                  {(['easy', 'normal', 'hard'] as DifficultyLevel[]).map((d) => (
                    <button
                      type="button"
                      key={d}
                      class={`m-seg-btn ${difficulty === d ? 'active' : ''}`}
                      onClick={() => setDifficulty(d)}
                    >
                      {t(DIFF_KEYS[d])}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label class="m-field-label">{t('m.menu.mapSize')}</label>
              <div class="m-seg-group full">
                {([
                  [56, 'm.menu.sizeCozy'],
                  [72, 'm.menu.sizeStandard'],
                  [88, 'm.menu.sizeBig'],
                ] as Array<[MapSizeOption, TranslationKey]>).map(([sz, lblKey]) => (
                  <button
                    type="button"
                    key={sz}
                    class={`m-seg-btn ${mapSize === sz ? 'active' : ''}`}
                    onClick={() => setMapSize(sz)}
                  >
                    {t(lblKey)} ({sz})
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              class="m-cta-btn"
              data-testid="btn-start-solo"
              onClick={() => store.commands.startSoloMatch(nation, mapSize, aiCount, difficulty)}
            >
              <PlayIcon size={15} />
              <span>{t('m.menu.startSolo')}</span>
            </button>

            {state.hasSave && (
              <button
                type="button"
                class="m-secondary-btn"
                data-testid="btn-continue-save"
                onClick={() => store.commands.continueSavedGame()}
              >
                <SaveIcon size={15} />
                <span>{t('m.menu.continue')}</span>
              </button>
            )}
          </div>
        )}

        {modeTab === 'couch' && (
          <div class="m-menu-body">
            {state.mpError && (
              <div class="m-error-banner" data-testid="couch-error">
                {state.mpError}
              </div>
            )}

            {!state.mpRoom ? (
              <>
                {state.reconnectOffer && (
                  <div class="m-reconnect-banner" data-testid="couch-reconnect-banner">
                    <div class="m-reconnect-copy">
                      <b>{t('m.couch.reconnectTitle')}</b>
                      <small>{state.reconnectOffer.roomCode} · P{state.reconnectOffer.playerId}</small>
                    </div>
                    <div class="m-reconnect-actions">
                      <button
                        type="button"
                        class="m-action-btn primary"
                        disabled={busy}
                        data-testid="btn-reconnect-couch"
                        onClick={async () => {
                          if (!state.reconnectOffer) return;
                          setBusy(true);
                          try {
                            await store.commands.reconnectCouchRoom(state.reconnectOffer);
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        {t('m.couch.reconnectBtn', {
                          code: state.reconnectOffer.roomCode,
                          player: state.reconnectOffer.playerId,
                        })}
                      </button>
                      <button
                        type="button"
                        class="m-action-btn"
                        aria-label={t('m.couch.dismiss')}
                        data-testid="btn-dismiss-reconnect"
                        onClick={() => store.commands.dismissReconnectOffer()}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label class="m-field-label">{t('m.menu.yourFaction')}</label>
                  <div class="m-nation-grid">
                    {NATIONS.map((n) => (
                      <button
                        type="button"
                        key={n}
                        class={`m-nation-btn ${nation === n ? 'active' : ''}`}
                        style={{ '--nation-accent': NATION_META[n].color } as Record<string, string>}
                        onClick={() => setNation(n)}
                      >
                        <FactionEmblem nation={n} size={30} />
                        <b>{t(NATION_NAME_KEYS[n])}</b>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label class="m-field-label">{t('m.menu.couchMode')}</label>
                  <div class="m-seg-group full">
                    <button
                      type="button"
                      class={`m-seg-btn ${couchMode === 'coop' ? 'active' : ''}`}
                      onClick={() => setCouchMode('coop')}
                    >
                      {t('m.menu.coopVsAi')}
                    </button>
                    <button
                      type="button"
                      class={`m-seg-btn ${couchMode === 'pvp' ? 'active' : ''}`}
                      onClick={() => setCouchMode('pvp')}
                    >
                      {t('m.menu.pvpFfa')}
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  class="m-cta-btn"
                  disabled={busy}
                  data-testid="btn-host-couch"
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await store.commands.hostCouchRoom(nation, couchMode, mapSize);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <CouchShieldsIcon size={16} />
                  <span>{t('m.menu.hostRoomQr')}</span>
                </button>

                <div class="m-divider">
                  <span>{t('m.menu.orJoin')}</span>
                </div>

                <div class="m-join-row">
                  <input
                    type="text"
                    class="m-code-input"
                    maxLength={6}
                    placeholder={t('m.menu.codePlaceholder')}
                    value={joinCode}
                    onInput={(e) => setJoinCode((e.target as HTMLInputElement).value.toUpperCase())}
                    data-testid="input-room-code"
                  />
                  <button
                    type="button"
                    class="m-action-btn primary"
                    disabled={busy || joinCode.trim().length < 4}
                    data-testid="btn-join-couch"
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await store.commands.joinCouchRoom(joinCode.trim(), nation);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {t('m.menu.joinRoom')}
                  </button>
                </div>
              </>
            ) : (
              <div class="m-lobby-box">
                <div class="m-qr-row">
                  <QrCodeSvg value={shareUrl} size={116} />
                  <div class="m-code-block">
                    <small>{t('m.menu.roomCodeLabel')}</small>
                    <div class="m-big-code" data-testid="room-code-display">
                      {state.mpRoom.roomCode}
                    </div>
                    <small>{t('m.menu.scanQrHint')}</small>
                  </div>
                </div>

                <div class="m-seat-list">
                  {localSeats.map((s, idx) => {
                    const isMe = s.playerId === state.localPlayerId;
                    const peer = state.mpRoom?.peers.find((p) => p.playerId === s.playerId);
                    const canCycleNation = Boolean(isHost || (isMe && s.kind === 'human'));
                    return (
                      <div class={`m-seat-row ${isMe ? 'is-me' : ''}`} key={s.playerId}>
                        <span class="m-dot" style={{ background: getPlayerColor(s.playerId).hex }} />
                        <b class="m-seat-id">
                          {t('m.menu.seatPlayer', { n: s.playerId })}
                          {s.kind === 'human' && peer?.ready && (
                            <span class="m-ready-badge">{t('m.couch.readyBadge')}</span>
                          )}
                        </b>
                        <button
                          type="button"
                          class="m-chip-btn"
                          disabled={!isHost || idx === 0}
                          onClick={() => cycleSeatKind(idx)}
                        >
                          {s.kind === 'human'
                            ? s.connected
                              ? t('m.menu.seatJoined')
                              : t('m.menu.seatEmpty')
                            : s.kind === 'ai'
                              ? t('m.menu.seatAi')
                              : `— ${t('m.menu.seatOff')}`}
                        </button>
                        {s.kind !== 'empty' && (
                          <>
                            <button
                              type="button"
                              class="m-chip-btn"
                              disabled={!canCycleNation}
                              onClick={() => {
                                if (isHost) {
                                  cycleSeatNation(idx);
                                } else if (isMe) {
                                  const nextNat = NATIONS[(NATIONS.indexOf(s.nation) + 1) % NATIONS.length];
                                  store.commands.updateMyCouchSeat({ nation: nextNat });
                                }
                              }}
                            >
                              {t(NATION_NAME_KEYS[s.nation as CouchNation])}
                            </button>
                            <button
                              type="button"
                              class="m-chip-btn"
                              disabled={!isHost}
                              onClick={() => cycleSeatTeam(idx)}
                            >
                              {t('m.menu.seatTeam', { team: s.team })}
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                {!isHost && (() => {
                  const myPeer = state.mpRoom?.peers.find((p) => p.playerId === state.localPlayerId);
                  const isReady = Boolean(myPeer?.ready);
                  return (
                    <button
                      type="button"
                      class={isReady ? 'm-cta-btn' : 'm-secondary-btn'}
                      data-testid="btn-couch-ready"
                      onClick={() => store.commands.updateMyCouchSeat({ ready: !isReady })}
                    >
                      <span>{isReady ? `✓ ${t('m.couch.ready')}` : t('m.couch.notReady')}</span>
                    </button>
                  );
                })()}

                <div class="m-row-2">
                  <button
                    type="button"
                    class="m-secondary-btn"
                    onClick={() => store.commands.leaveCouchRoom()}
                  >
                    {t('m.menu.leaveRoom')}
                  </button>
                  {isHost ? (
                    <button
                      type="button"
                      class="m-cta-btn"
                      data-testid="btn-launch-couch"
                      onClick={() => store.commands.launchCouchRoomMatch()}
                    >
                      <PlayIcon size={15} />
                      <span>{t('m.menu.startMatch')}</span>
                    </button>
                  ) : (
                    <div class="m-waiting-pill">{t('m.menu.waitingHost')}</div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
