import { useRef, useState } from 'preact/hooks';
import { GameCommands, MapSizeOption } from '../app/GameStore';
import { REQUIRED_ASSETS, HUMAN_NATIONS, NATION_META, PlayableNation } from '../app/AssetManifest';
import { THEME_ORDER, VISUAL_THEMES, ThemeId } from '../game/VisualThemes';
import { SCENARIO_PRESETS, ScenarioId } from '../game/ScenarioPresets';
import { DifficultyLevel } from '../game/EnemyAI';
import { VictoryConditionId } from '../game/VictoryConditions';
import {
  CAMPAIGN_MISSIONS,
  isMissionUnlocked,
  loadCompletedCampaignIds,
} from '../game/CampaignMissions';
import { ACHIEVEMENTS, loadUnlockedAchievements } from '../game/Achievements';
import {
  clearMatchHistory,
  loadMatchHistory,
  MatchHistoryEntry,
  summarizeMatchHistory,
} from '../game/MatchHistory';
import {
  MultiplayerClient,
  MultiplayerMode,
  RoomStatePayload,
} from '../core/MultiplayerNetcode';
import { LOCALE_OPTIONS } from '../i18n/types';
import { useTranslation } from '../i18n/i18n';

interface MainMenuProps {
  hasSave: boolean;
  commands: GameCommands;
}

const MAP_SIZES: Array<[MapSizeOption, string]> = [
  [64, '64×64'],
  [80, '80×80'],
  [100, '100×100'],
];

const VICTORY_MODES: VictoryConditionId[] = ['domination', 'economic', 'monument', 'diplomatic'];

export function MainMenu({ hasSave, commands }: MainMenuProps) {
  const { locale, setLocale, t } = useTranslation();
  const [nation, setNation] = useState<PlayableNation>('romans');
  const [mapSize, setMapSize] = useState<MapSizeOption>(80);
  const [theme, setTheme] = useState<ThemeId>('spring');
  const [scenario, setScenario] = useState<ScenarioId>('standard');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('normal');
  const [victoryMode, setVictoryMode] = useState<VictoryConditionId>('domination');
  const [mapSeedInput, setMapSeedInput] = useState<string>('');
  const [showCampaign, setShowCampaign] = useState(false);
  const [showAchievements, setShowAchievements] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyEntries, setHistoryEntries] = useState<MatchHistoryEntry[]>(() => loadMatchHistory());
  const [showMp, setShowMp] = useState(false);
  const [mpUrl, setMpUrl] = useState(
    () => `ws://${typeof window !== 'undefined' ? window.location.hostname : '127.0.0.1'}:8767`,
  );
  const [mpMode, setMpMode] = useState<MultiplayerMode>('pvp');
  const [joinCode, setJoinCode] = useState('');
  const [mpRoom, setMpRoom] = useState<RoomStatePayload | null>(null);
  const [mpPlayerId, setMpPlayerId] = useState<1 | 2>(1);
  const [mpStatus, setMpStatus] = useState<string | null>(null);
  const mpClientRef = useRef<MultiplayerClient | null>(null);
  const completedMissions = loadCompletedCampaignIds();
  const meta = NATION_META[nation];

  const ensureMpClient = async (): Promise<MultiplayerClient> => {
    if (mpClientRef.current) mpClientRef.current.disconnect();
    const client = new MultiplayerClient({
      onRoomState: (room, pid) => {
        setMpRoom(room);
        setMpPlayerId(pid);
        setMpStatus(`Room ${room.roomCode} · ${room.peers.length}/2 players`);
      },
      onMatchStart: (room, pid) => {
        commands.startMultiplayerMatch({ client, room, playerId: pid });
      },
      onError: (msg) => setMpStatus(msg),
      onClose: () => setMpStatus('Disconnected from relay'),
    });
    mpClientRef.current = client;
    setMpStatus('Connecting…');
    await client.connect(mpUrl);
    return client;
  };

  return (
    <div class="menu-backdrop" data-testid="main-menu">
      <div class="menu-card" style={{ width: '410px' }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '4px', marginBottom: '2px' }}>
          {LOCALE_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              class={`btn btn-sm ${locale === opt.code ? 'btn-active' : ''}`}
              data-testid={`lang-${opt.code}`}
              style={{ padding: '2px 6px', fontSize: '0.68rem' }}
              title={opt.label}
              onClick={() => setLocale(opt.code)}
            >
              {opt.flag} {opt.code.toUpperCase()}
            </button>
          ))}
        </div>

        <img class="menu-logo" src={REQUIRED_ASSETS.ui.logo} alt="S4WN" />
        <p class="menu-subtitle">{t('menu.subtitle')}</p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          {HUMAN_NATIONS.map((id) => {
            const m = NATION_META[id];
            return (
              <button
                key={id}
                class={`btn btn-sm ${nation === id ? 'btn-active' : ''}`}
                data-testid={`select-${id}`}
                style={{ borderLeft: `3px solid ${m.color}` }}
                onClick={() => setNation(id)}
              >
                {m.label}
                <div style={{ fontSize: '0.67rem', color: '#c2b294', marginTop: '1px' }}>{m.tagline}</div>
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
          <span style={{ fontSize: '0.72rem', color: '#c2b294', minWidth: '58px' }}>{t('menu.scenario')}:</span>
          <select
            data-testid="select-scenario"
            value={scenario}
            onChange={(e) => {
              const id = (e.target as HTMLSelectElement).value as ScenarioId;
              setScenario(id);
              const preset = SCENARIO_PRESETS.find((s) => s.id === id);
              if (preset) setTheme(preset.recommendedTheme);
            }}
            style={{
              flex: 1,
              background: 'rgba(20, 16, 12, 0.85)',
              color: '#f2e6cf',
              border: '1px solid rgba(212, 169, 92, 0.45)',
              borderRadius: '4px',
              padding: '4px 6px',
              fontSize: '0.75rem',
            }}
          >
            {SCENARIO_PRESETS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label} — {s.tagline}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '5px' }}>
          {MAP_SIZES.map(([size, label]) => (
            <button
              key={size}
              class={`btn btn-sm ${mapSize === size ? 'btn-active' : ''}`}
              data-testid={`mapsize-${size}`}
              onClick={() => setMapSize(size)}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px' }}>
          {THEME_ORDER.map((id) => (
            <button
              key={id}
              class={`btn btn-sm ${theme === id ? 'btn-active' : ''}`}
              data-testid={`theme-${id}`}
              onClick={() => setTheme(id)}
            >
              {VISUAL_THEMES[id].badge}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
          <span style={{ fontSize: '0.72rem', color: '#c2b294', minWidth: '58px' }}>{t('menu.difficulty')}:</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', flex: 1 }}>
            {(['easy', 'normal', 'hard'] as DifficultyLevel[]).map((lvl) => (
              <button
                key={lvl}
                class={`btn btn-sm ${difficulty === lvl ? 'btn-active' : ''}`}
                data-testid={`difficulty-${lvl}`}
                onClick={() => setDifficulty(lvl)}
              >
                {t(`menu.diff.${lvl}`)}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
          <span style={{ fontSize: '0.72rem', color: '#c2b294', minWidth: '58px' }}>{t('menu.victoryMode')}:</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '4px', flex: 1 }}>
            {VICTORY_MODES.map((vm) => (
              <button
                key={vm}
                class={`btn btn-sm ${victoryMode === vm ? 'btn-active' : ''}`}
                data-testid={`victory-${vm}`}
                style={{ fontSize: '0.68rem', padding: '3px 5px' }}
                onClick={() => setVictoryMode(vm)}
              >
                {t(`menu.victory.${vm}`)}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
          <span style={{ fontSize: '0.72rem', color: '#c2b294', minWidth: '58px' }}>{t('menu.mapSeed')}:</span>
          <input
            type="text"
            inputMode="numeric"
            data-testid="input-map-seed"
            value={mapSeedInput}
            placeholder={t('menu.mapSeedPlaceholder')}
            onInput={(e) => setMapSeedInput((e.target as HTMLInputElement).value.replace(/[^0-9]/g, '').slice(0, 9))}
            style={{
              flex: 1,
              background: 'rgba(20, 16, 12, 0.85)',
              color: '#f2e6cf',
              border: '1px solid rgba(212, 169, 92, 0.45)',
              borderRadius: '4px',
              padding: '4px 6px',
              fontSize: '0.74rem',
            }}
          />
          <button
            type="button"
            class="btn btn-sm"
            data-testid="btn-random-seed"
            title={t('menu.randomSeed')}
            onClick={() => setMapSeedInput(String(Math.floor(100000 + Math.random() * 899999)))}
          >
            🎲
          </button>
        </div>

        <button
          class="btn btn-primary"
          data-testid="btn-new-skirmish"
          onClick={() => {
            const parsedSeed = mapSeedInput.trim() !== '' ? Number.parseInt(mapSeedInput.trim(), 10) : undefined;
            commands.startNewSkirmish(
              nation,
              mapSize,
              theme,
              scenario,
              difficulty,
              victoryMode,
              Number.isFinite(parsedSeed) ? parsedSeed : undefined,
            );
          }}
        >
          {t('menu.startSkirmish', { nation: meta.label })}
        </button>

        <button
          class={`btn ${showCampaign ? 'btn-active' : ''}`}
          data-testid="btn-campaign"
          onClick={() => setShowCampaign(!showCampaign)}
        >
          ⚔️ Campaign ({completedMissions.length}/{CAMPAIGN_MISSIONS.length})
        </button>

        {showCampaign && (
          <div
            style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '210px', overflowY: 'auto' }}
            data-testid="campaign-list"
          >
            {CAMPAIGN_MISSIONS.map((m) => {
              const unlocked = isMissionUnlocked(m.index, completedMissions);
              const done = completedMissions.includes(m.id);
              return (
                <button
                  key={m.id}
                  class="btn btn-sm"
                  disabled={!unlocked}
                  style={{ textAlign: 'left', padding: '5px 8px' }}
                  onClick={() => commands.startCampaignMission(m.id)}
                >
                  <div style={{ fontWeight: 600, color: done ? '#81c784' : '#f2d394' }}>
                    {done ? '✅ ' : unlocked ? '▶ ' : '🔒 '}
                    {m.title[locale]}
                  </div>
                  <div style={{ fontSize: '0.67rem', color: '#c2b294' }}>{m.briefing[locale]}</div>
                </button>
              );
            })}
          </div>
        )}

        {(() => {
          const unlockedSet = new Set(loadUnlockedAchievements());
          return (
            <>
              <button
                class={`btn ${showAchievements ? 'btn-active' : ''}`}
                data-testid="btn-achievements"
                onClick={() => setShowAchievements(!showAchievements)}
              >
                🏆 {t('menu.achievements')} ({unlockedSet.size}/{ACHIEVEMENTS.length})
              </button>
              {showAchievements && (
                <div
                  data-testid="achievements-list"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '5px',
                    maxHeight: '190px',
                    overflowY: 'auto',
                    padding: '6px',
                    borderRadius: '6px',
                    background: 'rgba(18, 14, 10, 0.85)',
                    border: '1px solid rgba(212, 169, 92, 0.32)',
                  }}
                >
                  {ACHIEVEMENTS.map((ach) => {
                    const ok = unlockedSet.has(ach.id);
                    return (
                      <div
                        key={ach.id}
                        style={{
                          padding: '5px 6px',
                          borderRadius: '5px',
                          background: ok ? 'rgba(212, 169, 92, 0.16)' : 'rgba(255,255,255,0.03)',
                          border: ok ? '1px solid rgba(242, 211, 148, 0.5)' : '1px solid rgba(255,255,255,0.08)',
                          opacity: ok ? 1 : 0.62,
                          textAlign: 'left',
                        }}
                      >
                        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: ok ? '#ffe599' : '#b7a98e' }}>
                          {ok ? ach.icon : '🔒'} {ach.title[locale]}
                        </div>
                        <div style={{ fontSize: '0.63rem', color: '#c2b294', marginTop: '2px' }}>
                          {ach.desc[locale]}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          );
        })()}

        {(() => {
          const summary = summarizeMatchHistory(historyEntries);
          return (
            <>
              <button
                class={`btn ${showHistory ? 'btn-active' : ''}`}
                data-testid="btn-match-history"
                onClick={() => {
                  setHistoryEntries(loadMatchHistory());
                  setShowHistory(!showHistory);
                }}
              >
                📜 {t('menu.matchHistory')} ({summary.wins}/{summary.total})
              </button>
              {showHistory && (
                <div
                  data-testid="match-history-list"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    maxHeight: '170px',
                    overflowY: 'auto',
                    padding: '6px',
                    borderRadius: '6px',
                    background: 'rgba(18, 14, 10, 0.85)',
                    border: '1px solid rgba(212, 169, 92, 0.32)',
                    textAlign: 'left',
                  }}
                >
                  {historyEntries.length === 0 ? (
                    <div style={{ fontSize: '0.7rem', color: '#b7a98e', textAlign: 'center', padding: '6px' }}>
                      {t('menu.matchHistoryEmpty')}
                    </div>
                  ) : (
                    <>
                      {historyEntries.map((h) => {
                        const mins = Math.floor(h.durationSec / 60);
                        const secs = Math.floor(h.durationSec % 60).toString().padStart(2, '0');
                        return (
                          <div
                            key={h.id}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '4px 6px',
                              borderRadius: '4px',
                              background: h.outcome === 'victory'
                                ? 'rgba(76, 175, 80, 0.14)'
                                : 'rgba(229, 57, 53, 0.14)',
                              border: `1px solid ${h.outcome === 'victory' ? 'rgba(110, 231, 135, 0.35)' : 'rgba(255, 138, 128, 0.35)'}`,
                              fontSize: '0.68rem',
                            }}
                          >
                            <span style={{ color: h.outcome === 'victory' ? '#86efac' : '#fca5a5', fontWeight: 700 }}>
                              {h.outcome === 'victory' ? '🏆' : '💀'} {h.nation}
                              {h.campaignMissionId ? ' · Campaign' : ` · ${h.victoryMode}`}
                            </span>
                            <span style={{ color: '#c2b294' }}>
                              {mins}:{secs} · 👥{h.peakPopulation} · ⚔️{h.enemyUnitsDefeated}
                            </span>
                          </div>
                        );
                      })}
                      <button
                        class="btn btn-sm"
                        data-testid="btn-clear-history"
                        style={{ alignSelf: 'flex-end', marginTop: '2px', fontSize: '0.66rem' }}
                        onClick={() => {
                          clearMatchHistory();
                          setHistoryEntries([]);
                        }}
                      >
                        🗑️ {t('menu.clearHistory')}
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          );
        })()}

        <button
          class="btn"
          data-testid="btn-multiplayer"
          onClick={() => setShowMp(!showMp)}
        >
          🌐 Online Multiplayer (1v1 / Co-op)
        </button>

        {showMp && (
          <div
            data-testid="multiplayer-lobby"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              padding: '8px',
              borderRadius: '6px',
              background: 'rgba(18, 14, 10, 0.85)',
              border: '1px solid rgba(212, 169, 92, 0.35)',
              fontSize: '0.72rem',
            }}
          >
            <input
              type="text"
              value={mpUrl}
              onInput={(e) => setMpUrl((e.target as HTMLInputElement).value)}
              placeholder="ws://127.0.0.1:8767"
              style={{
                padding: '4px 6px',
                background: '#16110d',
                color: '#f4e8d1',
                border: '1px solid rgba(212, 169, 92, 0.3)',
                borderRadius: '4px',
                fontSize: '0.72rem',
              }}
            />
            <div style={{ display: 'flex', gap: '4px' }}>
              <button
                class={`btn btn-sm ${mpMode === 'pvp' ? 'btn-active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setMpMode('pvp')}
              >
                ⚔️ 1v1 PvP
              </button>
              <button
                class={`btn btn-sm ${mpMode === 'coop' ? 'btn-active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setMpMode('coop')}
              >
                🤝 2P Co-op vs Dark
              </button>
            </div>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button
                class="btn btn-sm btn-primary"
                data-testid="btn-mp-create"
                style={{ flex: 1 }}
                onClick={() => {
                  void ensureMpClient()
                    .then((c) => c.createRoom(nation, mpMode, mapSize, theme))
                    .catch((err) => setMpStatus(err instanceof Error ? err.message : 'Relay unreachable'));
                }}
              >
                Create Room
              </button>
              <input
                type="text"
                value={joinCode}
                maxLength={6}
                onInput={(e) => setJoinCode((e.target as HTMLInputElement).value.toUpperCase())}
                placeholder="CODE"
                style={{
                  width: '74px',
                  padding: '4px 6px',
                  background: '#16110d',
                  color: '#ffe082',
                  border: '1px solid rgba(212, 169, 92, 0.35)',
                  borderRadius: '4px',
                  textTransform: 'uppercase',
                  textAlign: 'center',
                  fontSize: '0.72rem',
                }}
              />
              <button
                class="btn btn-sm"
                data-testid="btn-mp-join"
                onClick={() => {
                  if (!joinCode.trim()) return;
                  void ensureMpClient()
                    .then((c) => c.joinRoom(joinCode, nation))
                    .catch((err) => setMpStatus(err instanceof Error ? err.message : 'Relay unreachable'));
                }}
              >
                Join
              </button>
            </div>

            {mpRoom && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#ffe082' }}>
                <span>
                  Room <strong>{mpRoom.roomCode}</strong> · P{mpPlayerId} ({mpRoom.peers.length}/2)
                </span>
                {mpPlayerId === 1 && (
                  <button
                    class="btn btn-sm btn-primary"
                    data-testid="btn-mp-launch"
                    onClick={() => mpClientRef.current?.startMatch()}
                  >
                    ▶ Launch
                  </button>
                )}
              </div>
            )}
            {mpStatus && <div style={{ color: '#cbb99a', fontSize: '0.67rem' }}>{mpStatus}</div>}
          </div>
        )}

        <button
          class="btn"
          data-testid="btn-tutorial"
          onClick={() => commands.startTutorial()}
        >
          {t('menu.tutorial')}
        </button>

        {hasSave && (
          <button
            class="btn"
            data-testid="btn-continue"
            onClick={() => commands.loadSavedGame()}
          >
            {t('menu.continue')}
          </button>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <button
            class="btn"
            data-testid="btn-open-editor"
            onClick={() => commands.openMapEditor(mapSize, theme)}
          >
            {t('menu.mapEditor')}
          </button>

          <label class="btn" style={{ textAlign: 'center', cursor: 'pointer' }} data-testid="btn-play-custom-map">
            {t('menu.playCustomMap')}
            <input
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = (e.target as HTMLInputElement).files?.[0];
                if (!file) return;
                void file.text().then((text) => commands.startCustomMap(text, nation));
              }}
            />
          </label>
        </div>

        <label class="btn" style={{ textAlign: 'center', cursor: 'pointer' }} data-testid="btn-watch-replay">
          {t('menu.watchReplay')}
          <input
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = (e.target as HTMLInputElement).files?.[0];
              if (!file) return;
              void file.text().then((text) => commands.watchReplay(text));
            }}
          />
        </label>

        <div class="menu-hints">
          <strong>{t('menu.controlsTitle')}</strong>
          <br />• WASD / Arrows: Pan · Wheel: Zoom close into meadows · Q/E: Rotate
          <br />• Left-click / Drag: Select · Right-click: Move or attack
          <br />• Space: Pause · F3: Debug · <a href="/?explorer=1" style={{ color: '#e6b85c' }}>{t('menu.assetExplorer')}</a> · <a href="/?editor=1" style={{ color: '#e6b85c' }}>{t('menu.mapEditor')}</a>
        </div>
      </div>
    </div>
  );
}
