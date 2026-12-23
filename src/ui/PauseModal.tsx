import { GameStore, GameStoreState } from '../app/GameStore';
import { useTranslation } from '../i18n/i18n';
import { Locale } from '../i18n/types';

const LOCALES: Array<{ id: Locale; label: string }> = [
  { id: 'en', label: 'EN' },
  { id: 'de', label: 'DE' },
  { id: 'fr', label: 'FR' },
  { id: 'es', label: 'ES' },
];

export function PauseModal({ state, store }: { state: GameStoreState; store: GameStore }) {
  const { locale, setLocale, t } = useTranslation();
  if (!state.pauseMenuOpen) return null;

  return (
    <div class="m-modal-backdrop" onClick={() => store.update({ pauseMenuOpen: false })}>
      <div class="m-modal-card" onClick={(e) => e.stopPropagation()} data-testid="pause-modal">
        <h2>{t('m.pause.title')}</h2>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            marginBottom: '12px',
          }}
        >
          <span style={{ fontSize: '0.85rem', opacity: 0.85 }}>{t('pause.language')}</span>
          <div class="m-lang-row">
            {LOCALES.map((l) => (
              <button
                type="button"
                key={l.id}
                class={`m-lang-btn ${locale === l.id ? 'active' : ''}`}
                data-testid={`pause-lang-${l.id}`}
                onClick={() => setLocale(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>

        <div class="m-slider-group">
          <label>
            <span>{t('m.pause.sfx')}</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={state.sfxVolume}
              onInput={(e) =>
                store.commands.setAudioVolumes(
                  Number((e.target as HTMLInputElement).value),
                  state.ambienceVolume,
                  state.musicVolume,
                  state.muted,
                )
              }
            />
          </label>
          <label>
            <span>{t('m.pause.ambience')}</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={state.ambienceVolume}
              onInput={(e) =>
                store.commands.setAudioVolumes(
                  state.sfxVolume,
                  Number((e.target as HTMLInputElement).value),
                  state.musicVolume,
                  state.muted,
                )
              }
            />
          </label>
          <label>
            <span>{t('m.pause.music')}</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={state.musicVolume}
              onInput={(e) =>
                store.commands.setAudioVolumes(
                  state.sfxVolume,
                  state.ambienceVolume,
                  Number((e.target as HTMLInputElement).value),
                  state.muted,
                )
              }
            />
          </label>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            marginBottom: '10px',
            fontSize: '0.85rem',
            opacity: 0.92,
          }}
        >
          <span>🎵 {state.musicTrackLabel}</span>
          <button
            type="button"
            class="m-secondary-btn"
            style={{ width: 'auto', padding: '6px 12px', minHeight: '36px' }}
            onClick={() => store.commands.nextMusicTrack()}
          >
            ⏭ {t('m.pause.nextTrack')}
          </button>
        </div>

        <div class="m-device-row">
          <button
            type="button"
            class={`m-secondary-btn ${state.isFullscreen ? 'active' : ''}`}
            data-testid="pause-btn-fullscreen"
            aria-pressed={state.isFullscreen}
            onClick={() => void store.commands.toggleFullscreen()}
          >
            {state.isFullscreen ? `⤫ ${t('m.pause.exitFullscreen')}` : `⛶ ${t('m.pause.fullscreen')}`}
          </button>
          <button
            type="button"
            class={`m-secondary-btn ${state.wakeLockEnabled ? 'active' : ''}`}
            data-testid="pause-btn-wakelock"
            aria-pressed={state.wakeLockEnabled}
            onClick={() => void store.commands.toggleWakeLock()}
          >
            {state.wakeLockEnabled ? `☀ ${t('m.pause.wakeLockOn')}` : `🌙 ${t('m.pause.wakeLockOff')}`}
          </button>
        </div>
        <div class="m-bg-note" data-testid="bg-sim-note">
          ⏱ {t('m.pause.bgSimNote')}
        </div>

        <div class="m-modal-actions">
          <button
            type="button"
            class="m-cta-btn"
            onClick={() => store.update({ pauseMenuOpen: false })}
          >
            ▶ {t('m.pause.resume')}
          </button>
          <button
            type="button"
            class="m-secondary-btn"
            onClick={() => {
              store.commands.saveGame(0);
              store.update({ pauseMenuOpen: false });
            }}
          >
            💾 {t('m.pause.save')}
          </button>
          <button
            type="button"
            class="m-secondary-btn"
            onClick={() => {
              store.commands.setAudioVolumes(
                state.sfxVolume,
                state.ambienceVolume,
                state.musicVolume,
                !state.muted,
              );
            }}
          >
            {state.muted ? `🔊 ${t('m.pause.unmute')}` : `🔇 ${t('m.pause.mute')}`}
          </button>
          <button
            type="button"
            class="m-action-btn danger"
            onClick={() => store.commands.returnToMenu()}
          >
            {t('m.pause.quit')}
          </button>
        </div>
      </div>
    </div>
  );
}
