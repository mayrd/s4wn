import { useState } from 'preact/hooks';
import { GameCommands, MapSizeOption } from '../app/GameStore';
import { REQUIRED_ASSETS, HUMAN_NATIONS, NATION_META, PlayableNation } from '../app/AssetManifest';
import { THEME_ORDER, VISUAL_THEMES, ThemeId } from '../game/VisualThemes';

interface MainMenuProps {
  hasSave: boolean;
  commands: GameCommands;
}

const MAP_SIZES: Array<[MapSizeOption, string]> = [
  [64, 'Small (64×64)'],
  [80, 'Medium (80×80)'],
  [100, 'Large (100×100)'],
];

export function MainMenu({ hasSave, commands }: MainMenuProps) {
  const [nation, setNation] = useState<PlayableNation>('romans');
  const [mapSize, setMapSize] = useState<MapSizeOption>(80);
  const [theme, setTheme] = useState<ThemeId>('spring');
  const meta = NATION_META[nation];

  return (
    <div class="menu-backdrop" data-testid="main-menu">
      <div class="menu-card" style={{ width: '390px' }}>
        <img class="menu-logo" src={REQUIRED_ASSETS.ui.logo} alt="S4WN" />
        <p class="menu-subtitle">Settlers IV · Web-Native v2</p>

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

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '5px' }}>
          {MAP_SIZES.map(([size, label]) => (
            <button
              key={size}
              class={`btn btn-sm ${mapSize === size ? 'btn-active' : ''}`}
              data-testid={`mapsize-${size}`}
              onClick={() => setMapSize(size)}
            >
              {label.split(' ')[0]}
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
          onClick={() => commands.startNewSkirmish(nation, mapSize, theme)}
        >
          Start {meta.label} Skirmish
        </button>

        <button
          class="btn"
          data-testid="btn-tutorial"
          onClick={() => commands.startTutorial()}
        >
          Guided Roman Tutorial (7 Steps)
        </button>

        {hasSave && (
          <button
            class="btn"
            data-testid="btn-continue"
            onClick={() => commands.loadSavedGame()}
          >
            Continue Saved Game
          </button>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <button
            class="btn"
            data-testid="btn-open-editor"
            onClick={() => commands.openMapEditor(mapSize, theme)}
          >
            🗺️ Map Editor
          </button>

          <label class="btn" style={{ textAlign: 'center', cursor: 'pointer' }} data-testid="btn-watch-replay">
            📽️ Watch Replay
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
        </div>

        <div class="menu-hints">
          <strong>Controls</strong>
          <br />• WASD / Arrows: Pan · Wheel: Zoom close into meadows · Q/E: Rotate
          <br />• Left-click / Drag: Select · Right-click: Move or attack
          <br />• Space: Pause · F3: Debug · <a href="/?explorer=1" style={{ color: '#e6b85c' }}>Asset Explorer</a> · <a href="/?editor=1" style={{ color: '#e6b85c' }}>Map Editor</a>
        </div>
      </div>
    </div>
  );
}
