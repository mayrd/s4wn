import { useState } from 'preact/hooks';
import { GameCommands, MapSizeOption } from '../app/GameStore';
import { REQUIRED_ASSETS, HUMAN_NATIONS, NATION_META, PlayableNation } from '../app/AssetManifest';
import { THEME_ORDER, VISUAL_THEMES, ThemeId } from '../game/VisualThemes';
import { SCENARIO_PRESETS, ScenarioId } from '../game/ScenarioPresets';
import {
  CAMPAIGN_MISSIONS,
  isMissionUnlocked,
  loadCompletedCampaignIds,
} from '../game/CampaignMissions';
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

export function MainMenu({ hasSave, commands }: MainMenuProps) {
  const { locale, setLocale, t } = useTranslation();
  const [nation, setNation] = useState<PlayableNation>('romans');
  const [mapSize, setMapSize] = useState<MapSizeOption>(80);
  const [theme, setTheme] = useState<ThemeId>('spring');
  const [scenario, setScenario] = useState<ScenarioId>('standard');
  const [showCampaign, setShowCampaign] = useState(false);
  const completedMissions = loadCompletedCampaignIds();
  const meta = NATION_META[nation];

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

        <button
          class="btn btn-primary"
          data-testid="btn-new-skirmish"
          onClick={() => commands.startNewSkirmish(nation, mapSize, theme, scenario)}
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }} data-testid="campaign-list">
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
