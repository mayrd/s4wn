import { GameSnapshot, GameCommands } from '../app/GameStore';
import { NATION_META } from '../app/AssetManifest';
import { VISUAL_THEMES } from '../game/VisualThemes';
import { ResourceType } from '../economy/types';
import { useTranslation } from '../i18n/i18n';
import { tResourceName } from '../i18n/gameNames';
import { ResourceIcon, SettlerIcon } from './ResourceIcon';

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
  const lowSettlers = snapshot.freeSettlers === 0;

  return (
    <header class="top-bar" data-testid="top-bar">
      <div class="res-strip">
        <span class="res-item">
          <span class="res-val" style={{ color: nationMeta.color }}>
            {nationMeta.label}
          </span>
        </span>
        {DISPLAY_RESOURCES.map((res) => {
          const name = tResourceName(res, locale);
          const rate = snapshot.resourceRates[res] ?? 0;
          const rateStr = rate > 0 ? `+${rate}/m` : rate < 0 ? `${rate}/m` : '';
          return (
            <span class="res-item" key={res} title={rateStr ? `${name} (${rateStr})` : name}>
              <ResourceIcon resource={res} size={15} title={name} />
              <span class="res-val">{snapshot.resources[res] ?? 0}</span>
              {rate >= 2 && (
                <span style={{ color: '#6ee787', fontSize: '0.6rem', marginLeft: '1px' }}>▲</span>
              )}
              {rate <= -2 && (
                <span style={{ color: '#ff8a80', fontSize: '0.6rem', marginLeft: '1px' }}>▼</span>
              )}
            </span>
          );
        })}
        <span
          class={`res-item res-settlers ${lowSettlers ? 'res-settlers-low' : ''}`}
          data-testid="free-settlers-display"
          title={t('top.freeSettlersHint')}
        >
          <SettlerIcon size={15} title={t('top.freeSettlersHint')} />
          <span class="res-label">{t('top.freeSettlers')}:</span>
          <span class="res-val">{snapshot.freeSettlers}</span>
        </span>
        <span class="res-item" data-testid="mana-display">
          <span class="res-label" style={{ color: '#c49bff' }}>{t('top.mana')}:</span>
          <span class="res-val" style={{ color: '#e6d4ff' }}>
            {Math.floor(snapshot.mana)}/{snapshot.maxMana}
          </span>
        </span>
        {snapshot.combatStrength > 0 && (
          <span class="res-item" title={t('top.combatBonusTitle')}>
            <span class="res-val" style={{ color: '#ffd54f' }}>⚔️+{snapshot.combatStrength}%</span>
          </span>
        )}
        <span class="res-item" data-testid="pop-display">
          <span class="res-label">{t('top.pop')}:</span>
          <span class="res-val">
            {snapshot.population}/{snapshot.housingCap} ({snapshot.militaryCount} {t('top.milShort')})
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
        {snapshot.idleSpecialistCount > 0 && (
          <button
            class="btn btn-sm btn-active"
            data-testid="btn-idle-specialist"
            title={t('top.idleSpecialist')}
            onClick={() => commands.cycleIdleSpecialist()}
          >
            🧭 {snapshot.idleSpecialistCount}
          </button>
        )}
        {snapshot.stalledBuildingCount > 0 && (
          <button
            class="btn btn-sm"
            data-testid="btn-stalled-building"
            title={t('top.stalledBuildings')}
            style={{
              background: 'rgba(245, 158, 11, 0.25)',
              borderColor: 'rgba(251, 191, 36, 0.75)',
              color: '#fde68a',
            }}
            onClick={() => commands.cycleStalledBuilding()}
          >
            ⚠️ {snapshot.stalledBuildingCount}
          </button>
        )}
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
          class={`btn btn-sm ${snapshot.diplomacyPanelOpen ? 'btn-active' : ''}`}
          data-testid="btn-diplomacy"
          onClick={() => commands.toggleDiplomacyPanel()}
        >
          🕊️ {t('top.diplomacy')}
        </button>
        <button
          class={`btn btn-sm ${snapshot.wareFlowVisible ? 'btn-active' : ''}`}
          data-testid="btn-ware-flow"
          onClick={() => commands.toggleWareFlow()}
          title={t('top.flowTitle')}
        >
          {t('top.flow')}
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
        <button
          class={`btn btn-sm ${snapshot.shortcutsModalOpen ? 'btn-active' : ''}`}
          data-testid="btn-shortcuts"
          title={t('keys.title')}
          onClick={() => commands.toggleShortcutsModal()}
        >
          ?
        </button>
        <button class="btn btn-sm" data-testid="btn-menu" onClick={() => commands.togglePauseMenu()}>
          {t('top.menu')}
        </button>
      </div>
    </header>
  );
}
