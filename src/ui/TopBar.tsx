import { GameSnapshot, GameCommands } from '../app/GameStore';
import { NATION_META } from '../app/AssetManifest';
import { VISUAL_THEMES } from '../game/VisualThemes';
import { ResourceType } from '../economy/types';
import { useTranslation } from '../i18n/i18n';
import { tResourceName } from '../i18n/gameNames';

interface TopBarProps {
  snapshot: GameSnapshot;
  commands: GameCommands;
}

const DISPLAY_RESOURCES: ResourceType[] = [
  ResourceType.Wood,
  ResourceType.Planks,
  ResourceType.Stone,
  ResourceType.Bread,
  ResourceType.Coal,
  ResourceType.IronIngots,
  ResourceType.Gold,
  ResourceType.Tools,
  ResourceType.Weapons,
];

export function TopBar({ snapshot, commands }: TopBarProps) {
  const { locale, t } = useTranslation();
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
        {DISPLAY_RESOURCES.map((res) => (
          <span class="res-item" key={res}>
            <span class="res-label">{tResourceName(res, locale)}:</span>
            <span class="res-val">{snapshot.resources[res] ?? 0}</span>
          </span>
        ))}
        <span class="res-item" data-testid="mana-display">
          <span class="res-label" style={{ color: '#c49bff' }}>Mana:</span>
          <span class="res-val" style={{ color: '#e6d4ff' }}>
            {Math.floor(snapshot.mana)}/{snapshot.maxMana}
          </span>
        </span>
        {snapshot.combatStrength > 0 && (
          <span class="res-item" title="Combat Strength Bonus from Gold & Monuments">
            <span class="res-val" style={{ color: '#ffd54f' }}>⚔️+{snapshot.combatStrength}%</span>
          </span>
        )}
        <span class="res-item" data-testid="pop-display">
          <span class="res-label">{t('top.pop')}:</span>
          <span class="res-val">
            {snapshot.population}/{snapshot.housingCap} ({snapshot.militaryCount} mil)
          </span>
        </span>
        <span class="res-item">
          <span class="res-label">{t('top.time')}:</span>
          <span class="res-val">{mins}:{secs}</span>
        </span>
      </div>

      <div class="top-controls">
        <button class="btn btn-sm" data-testid="btn-pause" onClick={() => commands.togglePause()}>
          {snapshot.isPaused ? t('top.resume') : t('top.pause')}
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
          {snapshot.muted ? t('top.muted') : t('top.sfx')}
        </button>
        <button
          class={`btn btn-sm ${snapshot.economyPanelOpen ? 'btn-active' : ''}`}
          data-testid="btn-economy"
          onClick={() => commands.toggleEconomyPanel()}
        >
          {t('top.eco')}
        </button>
        <button
          class={`btn btn-sm ${snapshot.wareFlowVisible ? 'btn-active' : ''}`}
          data-testid="btn-ware-flow"
          onClick={() => commands.toggleWareFlow()}
          title="Toggle 3D Ware-Flow supply arcs"
        >
          ⛓️ Flow
        </button>
        <button
          class={`btn btn-sm ${snapshot.roadMode ? 'btn-active' : ''}`}
          data-testid="btn-road"
          onClick={() => commands.toggleRoadMode()}
        >
          {t('top.road')}
        </button>
        <button class="btn btn-sm" onClick={() => commands.saveGame()}>
          {t('top.save')}
        </button>
        <button class="btn btn-sm" onClick={() => commands.toggleDebug()}>
          F3
        </button>
        <button class="btn btn-sm" data-testid="btn-menu" onClick={() => commands.togglePauseMenu()}>
          {t('top.menu')}
        </button>
      </div>
    </header>
  );
}
