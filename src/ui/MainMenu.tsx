import { useEffect, useState } from 'preact/hooks';
import { GameStore, GameStoreState, MapSizeOption } from '../app/GameStore';
import { CouchNation } from '../game/CouchMatchSetup';
import { DifficultyLevel } from '../game/EnemyAI';
import { getPlayerColor, NATION_META } from '../app/AssetManifest';
import { RoomSeatInfo } from '../core/MultiplayerNetcode';
import { QrCodeSvg } from './QrCodeSvg';
import { useTranslation } from '../i18n/i18n';
import { Locale } from '../i18n/types';

const NATIONS: CouchNation[] = ['romans', 'vikings', 'mayans'];
const LOCALES: Array<{ id: Locale; label: string }> = [
  { id: 'en', label: 'EN' },
  { id: 'de', label: 'DE' },
  { id: 'fr', label: 'FR' },
  { id: 'es', label: 'ES' },
];

export function MainMenu({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, setLocale } = useTranslation();
  const urlRoom =
    typeof window !== 'undefined'
      ? (new URLSearchParams(window.location.search).get('room') ?? '').toUpperCase()
      : '';

  const [modeTab, setModeTab] = useState<'solo' | 'couch'>(urlRoom ? 'couch' : 'solo');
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
          <div>
            <h1 class="m-brand">S4WN</h1>
            <p class="m-subtitle">Mobile Isometric Settlers IV · Couch Edition</p>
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

        <div class="m-mode-tabs">
          <button
            type="button"
            class={`m-mode-tab ${modeTab === 'solo' ? 'active' : ''}`}
            data-testid="tab-solo"
            onClick={() => setModeTab('solo')}
          >
            🏰 Solo vs AI
          </button>
          <button
            type="button"
            class={`m-mode-tab ${modeTab === 'couch' ? 'active' : ''}`}
            data-testid="tab-couch"
            onClick={() => setModeTab('couch')}
          >
            🛋️ Couch Co-op (2–4P)
          </button>
        </div>

        {modeTab === 'solo' && (
          <div class="m-menu-body">
            <label class="m-field-label">Faction</label>
            <div class="m-nation-grid">
              {NATIONS.map((n) => (
                <button
                  type="button"
                  key={n}
                  class={`m-nation-btn ${nation === n ? 'active' : ''}`}
                  data-testid={`nation-${n}`}
                  onClick={() => setNation(n)}
                >
                  <span class="m-dot" style={{ background: NATION_META[n].color }} />
                  <b>{NATION_META[n].label}</b>
                  <small>{NATION_META[n].tagline}</small>
                </button>
              ))}
            </div>

            <div class="m-row-2">
              <div>
                <label class="m-field-label">AI Opponents</label>
                <div class="m-seg-group full">
                  {[1, 2, 3].map((c) => (
                    <button
                      type="button"
                      key={c}
                      class={`m-seg-btn ${aiCount === c ? 'active' : ''}`}
                      onClick={() => setAiCount(c)}
                    >
                      {c} AI
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label class="m-field-label">Difficulty</label>
                <div class="m-seg-group full">
                  {(['easy', 'normal', 'hard'] as DifficultyLevel[]).map((d) => (
                    <button
                      type="button"
                      key={d}
                      class={`m-seg-btn ${difficulty === d ? 'active' : ''}`}
                      onClick={() => setDifficulty(d)}
                    >
                      {d[0].toUpperCase() + d.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <label class="m-field-label">Map Size</label>
            <div class="m-seg-group full">
              {([
                [56, 'Cozy'],
                [72, 'Standard'],
                [88, 'Large'],
              ] as Array<[MapSizeOption, string]>).map(([sz, lbl]) => (
                <button
                  type="button"
                  key={sz}
                  class={`m-seg-btn ${mapSize === sz ? 'active' : ''}`}
                  onClick={() => setMapSize(sz)}
                >
                  {lbl} ({sz})
                </button>
              ))}
            </div>

            <button
              type="button"
              class="m-cta-btn"
              data-testid="btn-start-solo"
              onClick={() => store.commands.startSoloMatch(nation, mapSize, aiCount, difficulty)}
            >
              ▶ Start Settlement
            </button>

            {state.hasSave && (
              <button
                type="button"
                class="m-secondary-btn"
                data-testid="btn-continue-save"
                onClick={() => store.commands.continueSavedGame()}
              >
                💾 Continue Saved Settlement
              </button>
            )}
          </div>
        )}

        {modeTab === 'couch' && (
          <div class="m-menu-body">
            {!state.mpRoom ? (
              <>
                <label class="m-field-label">Your Faction</label>
                <div class="m-nation-grid">
                  {NATIONS.map((n) => (
                    <button
                      type="button"
                      key={n}
                      class={`m-nation-btn ${nation === n ? 'active' : ''}`}
                      onClick={() => setNation(n)}
                    >
                      <span class="m-dot" style={{ background: NATION_META[n].color }} />
                      <b>{NATION_META[n].label}</b>
                    </button>
                  ))}
                </div>

                <label class="m-field-label">Couch Mode</label>
                <div class="m-seg-group full">
                  <button
                    type="button"
                    class={`m-seg-btn ${couchMode === 'coop' ? 'active' : ''}`}
                    onClick={() => setCouchMode('coop')}
                  >
                    🤝 Co-op vs AI
                  </button>
                  <button
                    type="button"
                    class={`m-seg-btn ${couchMode === 'pvp' ? 'active' : ''}`}
                    onClick={() => setCouchMode('pvp')}
                  >
                    ⚔️ PvP / FFA
                  </button>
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
                  🛋️ Host Couch Room (QR + Code)
                </button>

                <div class="m-divider">or join a friend's room</div>

                <div class="m-join-row">
                  <input
                    type="text"
                    class="m-code-input"
                    maxLength={6}
                    placeholder="CODE"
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
                    Join
                  </button>
                </div>
              </>
            ) : (
              <div class="m-lobby-box">
                <div class="m-qr-row">
                  <QrCodeSvg value={shareUrl} size={116} />
                  <div class="m-code-block">
                    <small>COUCH ROOM CODE</small>
                    <div class="m-big-code" data-testid="room-code-display">
                      {state.mpRoom.roomCode}
                    </div>
                    <small>Scan QR on your friend's phone!</small>
                  </div>
                </div>

                <div class="m-seat-list">
                  {localSeats.map((s, idx) => (
                    <div class="m-seat-row" key={s.playerId}>
                      <span class="m-dot" style={{ background: getPlayerColor(s.playerId).hex }} />
                      <b class="m-seat-id">P{s.playerId}</b>
                      <button
                        type="button"
                        class="m-chip-btn"
                        disabled={!isHost || idx === 0}
                        onClick={() => cycleSeatKind(idx)}
                      >
                        {s.kind === 'human'
                          ? s.connected
                            ? '📱 Joined'
                            : '📱 Open'
                          : s.kind === 'ai'
                            ? '🤖 AI'
                            : '— Off'}
                      </button>
                      {s.kind !== 'empty' && (
                        <>
                          <button
                            type="button"
                            class="m-chip-btn"
                            disabled={!isHost}
                            onClick={() => cycleSeatNation(idx)}
                          >
                            {NATION_META[s.nation].label}
                          </button>
                          <button
                            type="button"
                            class="m-chip-btn"
                            disabled={!isHost}
                            onClick={() => cycleSeatTeam(idx)}
                          >
                            Team {s.team}
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>

                <div class="m-row-2">
                  <button
                    type="button"
                    class="m-secondary-btn"
                    onClick={() => store.commands.leaveCouchRoom()}
                  >
                    Leave
                  </button>
                  {isHost ? (
                    <button
                      type="button"
                      class="m-cta-btn"
                      data-testid="btn-launch-couch"
                      onClick={() => store.commands.launchCouchRoomMatch()}
                    >
                      ▶ Start Match
                    </button>
                  ) : (
                    <div class="m-waiting-pill">Waiting for Host…</div>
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
