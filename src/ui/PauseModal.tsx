import { GameStore, GameStoreState } from '../app/GameStore';

export function PauseModal({ state, store }: { state: GameStoreState; store: GameStore }) {
  if (!state.pauseMenuOpen) return null;

  return (
    <div class="m-modal-backdrop" onClick={() => store.update({ pauseMenuOpen: false })}>
      <div class="m-modal-card" onClick={(e) => e.stopPropagation()} data-testid="pause-modal">
        <h2>Game Menu</h2>

        <div class="m-slider-group">
          <label>
            <span>SFX</span>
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
            <span>Nature</span>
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
            <span>Music</span>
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
            ⏭ Next Track
          </button>
        </div>

        <div class="m-modal-actions">
          <button
            type="button"
            class="m-cta-btn"
            onClick={() => store.update({ pauseMenuOpen: false })}
          >
            ▶ Resume
          </button>
          <button
            type="button"
            class="m-secondary-btn"
            onClick={() => {
              store.commands.saveGame(0);
              store.update({ pauseMenuOpen: false });
            }}
          >
            💾 Save Settlement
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
            {state.muted ? '🔊 Unmute Audio' : '🔇 Mute Audio'}
          </button>
          <button
            type="button"
            class="m-action-btn danger"
            onClick={() => store.commands.returnToMenu()}
          >
            Exit to Menu
          </button>
        </div>
      </div>
    </div>
  );
}
