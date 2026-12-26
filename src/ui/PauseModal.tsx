import { GameStore, GameStoreState } from '../app/GameStore';
import { useTranslation } from '../i18n/i18n';
import { Locale } from '../i18n/types';
import {
  BugIcon,
  CloseIcon,
  DownloadIcon,
  MusicNoteIcon,
  PlayIcon,
  SaveIcon,
  SkipNextIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './MenuIcons';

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
        <div class="m-modal-header">
          <h2>{t('m.pause.title')}</h2>
          <button
            type="button"
            class="m-close-btn"
            aria-label={t('m.sel.close')}
            onClick={() => store.update({ pauseMenuOpen: false })}
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div class="m-ornament-rule" aria-hidden="true" />

        <div class="m-modal-row">
          <span class="m-modal-row-label">{t('pause.language')}</span>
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

        <div class="m-audio-panel">
          <div class="m-slider-group">
            <label>
              <span class="m-slider-label">{t('m.pause.sfx')}</span>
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
              <span class="m-slider-val">{Math.round(state.sfxVolume * 100)}%</span>
            </label>
            <label>
              <span class="m-slider-label">{t('m.pause.ambience')}</span>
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
              <span class="m-slider-val">{Math.round(state.ambienceVolume * 100)}%</span>
            </label>
            <label>
              <span class="m-slider-label">{t('m.pause.music')}</span>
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
              <span class="m-slider-val">{Math.round(state.musicVolume * 100)}%</span>
            </label>
          </div>

          <div class="m-music-row">
            <span class="m-music-track">
              <MusicNoteIcon size={15} />
              <span>{state.musicTrackLabel}</span>
            </span>
            <button
              type="button"
              class="m-secondary-btn m-compact-btn"
              onClick={() => store.commands.nextMusicTrack()}
            >
              <SkipNextIcon size={14} />
              <span>{t('m.pause.nextTrack')}</span>
            </button>
          </div>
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

        <div class="m-debug-panel">
          <div class="m-row-2">
            <button
              type="button"
              class="m-secondary-btn"
              data-testid="btn-download-debug-dump"
              onClick={() => store.commands.downloadDebugDump()}
            >
              <DownloadIcon size={15} />
              <span>{t('m.pause.debugDump')}</span>
            </button>
            <button
              type="button"
              class="m-secondary-btn"
              data-testid="btn-report-github-issue"
              onClick={() => store.commands.reportGitHubIssue()}
            >
              <BugIcon size={15} />
              <span>{t('m.pause.reportIssue')}</span>
            </button>
          </div>
          <div class="m-bg-note m-debug-note" data-testid="debug-dump-note">
            {t('m.pause.debugNote')}
          </div>
        </div>

        <div class="m-modal-actions">
          <button
            type="button"
            class="m-cta-btn"
            onClick={() => store.update({ pauseMenuOpen: false })}
          >
            <PlayIcon size={15} />
            <span>{t('m.pause.resume')}</span>
          </button>
          <div class="m-row-2">
            <button
              type="button"
              class="m-secondary-btn"
              onClick={() => {
                store.commands.saveGame(0);
                store.update({ pauseMenuOpen: false });
              }}
            >
              <SaveIcon size={15} />
              <span>{t('m.pause.save')}</span>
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
              {state.muted ? <VolumeOnIcon size={15} /> : <VolumeOffIcon size={15} />}
              <span>{state.muted ? t('m.pause.unmute') : t('m.pause.mute')}</span>
            </button>
          </div>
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
