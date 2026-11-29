import { GameCommands } from '../app/GameStore';
import { SaveSlotInfo } from '../core/SaveManager';
import { QualityTier, QUALITY_PRESETS } from '../game/GraphicsQuality';

interface PauseModalProps {
  slots: Array<SaveSlotInfo | null>;
  quality: QualityTier;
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

export function PauseModal({ slots, quality, sfxVolume, ambienceVolume, musicVolume, commands }: PauseModalProps) {
  return (
    <div class="outcome-backdrop" data-testid="pause-modal">
      <div class="outcome-card" style={{ width: '400px', textAlign: 'left' }}>
        <h2 class="selection-title" style={{ textAlign: 'center', marginBottom: '10px' }}>
          Game Menu &amp; Save Slots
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
                  <strong style={{ color: '#f2d394' }}>Slot {slotNum}</strong>
                  <div style={{ fontSize: '0.68rem', color: '#c2b294' }}>
                    {info
                      ? `${info.nation ?? 'Match'} · ${formatTime(info.gameTime)} · ${new Date(info.timestamp).toLocaleTimeString()}`
                      : 'Empty'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    class="btn btn-sm"
                    data-testid={`save-slot-${slotNum}`}
                    onClick={() => commands.saveSlot(slotNum)}
                  >
                    Save
                  </button>
                  <button
                    class="btn btn-sm"
                    data-testid={`load-slot-${slotNum}`}
                    disabled={!info}
                    onClick={() => commands.loadSlot(slotNum)}
                  >
                    Load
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
          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ color: '#f2d394' }}>World &amp; Animation SFX ({Math.round(sfxVolume * 100)}%)</span>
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
            <span style={{ color: '#f2d394' }}>Nature Ambience ({Math.round(ambienceVolume * 100)}%)</span>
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
            <span style={{ color: '#f2d394' }}>Medieval Music ({Math.round(musicVolume * 100)}%)</span>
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

        <div style={{ fontSize: '0.7rem', color: '#c2b294', marginBottom: '12px', lineHeight: '1.45' }}>
          <strong>Shortcuts:</strong> H = Center Castle · T = Cycle Season Theme · M = Mute Audio · Space = Pause · F3 = Debug
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <button
            class="btn btn-primary"
            data-testid="btn-resume-game"
            onClick={() => commands.togglePauseMenu()}
          >
            Resume Match
          </button>
          <button
            class="btn"
            data-testid="btn-quality"
            onClick={() => commands.cycleQuality()}
          >
            Graphics Quality: {QUALITY_PRESETS[quality].label}
          </button>
          <button
            class="btn"
            data-testid="btn-export-save"
            onClick={() => commands.exportSave()}
          >
            Export Quick-Save (.json)
          </button>
          <button
            class="btn"
            data-testid="btn-export-replay"
            onClick={() => commands.exportReplay()}
          >
            Export Match Replay (.json)
          </button>
          <button
            class="btn"
            data-testid="btn-exit-menu"
            onClick={() => commands.exitToMenu()}
          >
            Return to Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}
