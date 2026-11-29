import { GameSnapshot, GameCommands } from '../app/GameStore';
import { NATION_META } from '../app/AssetManifest';
import { VISUAL_THEMES } from '../game/VisualThemes';
import { ResourceType } from '../economy/types';

interface TopBarProps {
  snapshot: GameSnapshot;
  commands: GameCommands;
}

const DISPLAY_RESOURCES: Array<[ResourceType, string]> = [
  [ResourceType.Wood, 'Wood'],
  [ResourceType.Planks, 'Planks'],
  [ResourceType.Stone, 'Stone'],
  [ResourceType.Bread, 'Bread'],
  [ResourceType.Coal, 'Coal'],
  [ResourceType.IronIngots, 'Iron'],
  [ResourceType.Gold, 'Gold'],
  [ResourceType.Tools, 'Tools'],
  [ResourceType.Weapons, 'Weapons'],
];

export function TopBar({ snapshot, commands }: TopBarProps) {
  const mins = Math.floor(snapshot.gameTime / 60);
  const secs = Math.floor(snapshot.gameTime % 60).toString().padStart(2, '0');
  const nationMeta = NATION_META[snapshot.nation];
  const themeBadge = VISUAL_THEMES[snapshot.theme].badge;

  return (
    <header class="top-bar" data-testid="top-bar">
      <div class="res-strip">
        <span class="res-item">
          <span class="res-val" style={{ color: nationMeta.color }}>
            {nationMeta.label}
          </span>
        </span>
        {DISPLAY_RESOURCES.map(([res, label]) => (
          <span class="res-item" key={res}>
            <span class="res-label">{label}:</span>
            <span class="res-val">{snapshot.resources[res] ?? 0}</span>
          </span>
        ))}
        <span class="res-item" data-testid="mana-display">
          <span class="res-label" style={{ color: '#c49bff' }}>Mana:</span>
          <span class="res-val" style={{ color: '#e6d4ff' }}>
            {Math.floor(snapshot.mana)}/{snapshot.maxMana}
          </span>
        </span>
        <span class="res-item">
          <span class="res-label">Pop:</span>
          <span class="res-val">{snapshot.population} ({snapshot.militaryCount} mil)</span>
        </span>
        <span class="res-item">
          <span class="res-label">Time:</span>
          <span class="res-val">{mins}:{secs}</span>
        </span>
      </div>

      <div class="top-controls">
        <button class="btn btn-sm" data-testid="btn-pause" onClick={() => commands.togglePause()}>
          {snapshot.isPaused ? 'Resume' : 'Pause'}
        </button>
        {[1, 2, 4].map((spd) => (
          <button
            key={spd}
            class={`btn btn-sm ${snapshot.gameSpeed === spd ? 'btn-active' : ''}`}
            onClick={() => commands.setGameSpeed(spd)}
          >
            {spd}x
          </button>
        ))}
        <button class="btn btn-sm" data-testid="btn-theme" onClick={() => commands.cycleTheme()}>
          {themeBadge}
        </button>
        <button class="btn btn-sm" data-testid="btn-mute" onClick={() => commands.toggleMute()}>
          {snapshot.muted ? 'Muted' : 'SFX'}
        </button>
        <button
          class={`btn btn-sm ${snapshot.economyPanelOpen ? 'btn-active' : ''}`}
          data-testid="btn-economy"
          onClick={() => commands.toggleEconomyPanel()}
        >
          📊 Eco
        </button>
        <button
          class={`btn btn-sm ${snapshot.roadMode ? 'btn-active' : ''}`}
          data-testid="btn-road"
          onClick={() => commands.toggleRoadMode()}
        >
          🛤️ Road
        </button>
        <button
          class="btn btn-sm"
          data-testid="btn-geologist"
          onClick={() => commands.sendGeologist()}
        >
          ⛏️ Geo
        </button>
        <button class="btn btn-sm" onClick={() => commands.saveGame()}>
          Save
        </button>
        <button
          class={`btn btn-sm ${snapshot.editor.open ? 'btn-active' : ''}`}
          data-testid="btn-editor"
          onClick={() => commands.toggleEditor()}
        >
          Editor
        </button>
        <button class="btn btn-sm" onClick={() => commands.toggleDebug()}>
          F3
        </button>
        <button class="btn btn-sm" data-testid="btn-menu" onClick={() => commands.togglePauseMenu()}>
          Menu
        </button>
      </div>
    </header>
  );
}
