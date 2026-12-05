import { GameCommands } from '../app/GameStore';
import { SaveSlotInfo } from '../core/SaveManager';
import { QualityTier, QUALITY_PRESETS } from '../game/GraphicsQuality';
import { WeatherOverride } from '../game/WeatherControl';
import { LOCALE_OPTIONS } from '../i18n/types';
import { useTranslation } from '../i18n/i18n';

interface PauseModalProps {
  slots: Array<SaveSlotInfo | null>;
  quality: QualityTier;
  dayDuskCycle: boolean;
  weatherOverride: WeatherOverride;
  autoSaveEnabled: boolean;
  sfxVolume: number;
  ambienceVolume: number;
  musicVolume: number;
  commands: GameCommands;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export function PauseModal({ slots, quality, dayDuskCycle, weatherOverride, autoSaveEnabled, sfxVolume, ambienceVolume, musicVolume, commands }: PauseModalProps) {
  const { locale, setLocale, t } = useTranslation();

  return (
    <div class="outcome-backdrop" data-testid="pause-modal">
      <div class="outcome-card" style={{ width: '400px', textAlign: 'left' }}>
        <h2 class="selection-title" style={{ textAlign: 'center', marginBottom: '10px' }}>
          {t('pause.title')}
        </h2>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '12px' }}>
          {[1, 2, 3].map((slotNum, idx) => {
            const info = slots[idx] ?? null;
            return (
              <div
                key={slotNum}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                  padding: '6px 8px',
                  background: 'rgba(20, 16, 12, 0.72)',
                  border: '1px solid rgba(212, 169, 92, 0.35)',
                  borderRadius: '6px',
                }}
              >
                <div style={{ fontSize: '0.78rem' }}>
                  <strong style={{ color: '#f2d394' }}>{t('pause.slot', { n: slotNum })}</strong>
                  <div style={{ fontSize: '0.68rem', color: '#c2b294' }}>
                    {info
                      ? `${info.nation ?? 'Match'}${info.campaignMissionId ? ' · Campaign' : info.victoryMode ? ` · ${info.victoryMode}` : ''} · ${formatTime(info.gameTime)} · ${new Date(info.timestamp).toLocaleTimeString()}`
                      : t('pause.empty')}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    class="btn btn-sm"
                    data-testid={`save-slot-${slotNum}`}
                    onClick={() => commands.saveSlot(slotNum)}
                  >
                    {t('pause.save')}
                  </button>
                  <button
                    class="btn btn-sm"
                    data-testid={`load-slot-${slotNum}`}
                    disabled={!info}
                    onClick={() => commands.loadSlot(slotNum)}
                  >
                    {t('pause.load')}
                  </button>
                  <button
                    class="btn btn-sm"
                    data-testid={`delete-slot-${slotNum}`}
                    disabled={!info}
                    title={t('pause.deleteSlot')}
                    style={{ opacity: info ? 1 : 0.4 }}
                    onClick={() => commands.deleteSlot(slotNum)}
                  >
                    🗑️
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            marginBottom: '10px',
            padding: '8px 10px',
            background: 'rgba(20, 16, 12, 0.72)',
            border: '1px solid rgba(212, 169, 92, 0.35)',
            borderRadius: '6px',
            fontSize: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
            <span style={{ color: '#f2d394' }}>{t('pause.language')}</span>
            <div style={{ display: 'flex', gap: '4px' }}>
              {LOCALE_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  class={`btn btn-sm ${locale === opt.code ? 'btn-active' : ''}`}
                  data-testid={`settings-lang-${opt.code}`}
                  style={{ padding: '2px 6px', fontSize: '0.68rem' }}
                  onClick={() => setLocale(opt.code)}
                >
                  {opt.flag} {opt.code.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ color: '#f2d394' }}>{t('pause.sfxVol')} ({Math.round(sfxVolume * 100)}%)</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={sfxVolume}
              onInput={(e) => commands.setSfxVolume(Number((e.target as HTMLInputElement).value))}
            />
          </label>
          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ color: '#f2d394' }}>{t('pause.ambVol')} ({Math.round(ambienceVolume * 100)}%)</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={ambienceVolume}
              onInput={(e) => commands.setAmbienceVolume(Number((e.target as HTMLInputElement).value))}
            />
          </label>
          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ color: '#f2d394' }}>{t('pause.musicVol')} ({Math.round(musicVolume * 100)}%)</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={musicVolume}
              onInput={(e) => commands.setMusicVolume(Number((e.target as HTMLInputElement).value))}
            />
          </label>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <button class="btn" data-testid="btn-quality" onClick={() => commands.cycleQuality()}>
            {t('pause.quality')}: {QUALITY_PRESETS[quality].label}
          </button>
          <button class="btn" data-testid="btn-day-dusk" onClick={() => commands.toggleDayDusk()}>
            {dayDuskCycle ? '🌅 Day/Dusk Cycle: ON' : '☀️ Day/Dusk Cycle: OFF'}
          </button>
          <button class="btn" data-testid="btn-weather-mode" onClick={() => commands.cycleWeather()}>
            {t(`pause.weather.${weatherOverride}`)}
          </button>
          <button
            class="btn"
            data-testid="btn-fullscreen"
            onClick={() => {
              try {
                if (document.fullscreenElement) {
                  void document.exitFullscreen?.();
                } else {
                  void document.documentElement.requestFullscreen?.();
                }
              } catch {
                // Fullscreen API unavailable in this environment
              }
            }}
          >
            {typeof document !== 'undefined' && document.fullscreenElement
              ? `⛶ ${t('pause.exitFullscreen')}`
              : `⛶ ${t('pause.fullscreen')}`}
          </button>
          <button class="btn" data-testid="btn-toggle-autosave" onClick={() => commands.toggleAutoSave()}>
            {autoSaveEnabled ? t('pause.autoSaveOn') : t('pause.autoSaveOff')}
          </button>
          <button class="btn" data-testid="btn-export-save" onClick={() => commands.exportSave()}>
            {t('pause.exportSave')}
          </button>
          <button class="btn" data-testid="btn-export-replay" onClick={() => commands.exportReplay()}>
            {t('pause.exportReplay')}
          </button>
          <button class="btn btn-primary" data-testid="btn-resume-match" onClick={() => commands.togglePauseMenu()}>
            {t('pause.resumeMatch')}
          </button>
          <button class="btn" data-testid="btn-exit-menu" onClick={() => commands.exitToMenu()}>
            {t('pause.returnMenu')}
          </button>
        </div>
      </div>
    </div>
  );
}
