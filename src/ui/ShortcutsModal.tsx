import { GameCommands } from '../app/GameStore';
import { useTranslation } from '../i18n/i18n';
import { TranslationKey } from '../i18n/translations';

interface ShortcutsModalProps {
  commands: GameCommands;
}

interface ShortcutRow {
  keys: string;
  descKey: TranslationKey;
}

const CAMERA_SHORTCUTS: ShortcutRow[] = [
  { keys: 'WASD / ↑↓←→', descKey: 'keys.pan' },
  { keys: 'RMB Drag / 2-Finger', descKey: 'keys.dragPan' },
  { keys: 'Wheel / Pinch', descKey: 'keys.zoom' },
  { keys: 'Home', descKey: 'keys.homeCastle' },
  { keys: 'B', descKey: 'keys.cycleBarracks' },
  { keys: 'Space', descKey: 'keys.jumpAlert' },
];

const SETTLEMENT_SHORTCUTS: ShortcutRow[] = [
  { keys: 'E', descKey: 'keys.economy' },
  { keys: 'N', descKey: 'keys.idleSpecialist' },
  { keys: 'J', descKey: 'keys.stalledBuilding' },
  { keys: '+ / -', descKey: 'keys.gameSpeed' },
  { keys: 'R', descKey: 'keys.roadMode' },
  { keys: 'P', descKey: 'keys.pauseMenu' },
  { keys: '? / H', descKey: 'keys.help' },
  { keys: 'M', descKey: 'keys.mute' },
  { keys: 'F3', descKey: 'keys.debug' },
];

const MILITARY_SHORTCUTS: ShortcutRow[] = [
  { keys: 'Double-Click', descKey: 'keys.doubleClick' },
  { keys: 'Shift + Click/Drag', descKey: 'keys.shiftSelect' },
  { keys: 'Ctrl + 1..9', descKey: 'keys.assignGroup' },
  { keys: '1..9', descKey: 'keys.recallGroup' },
  { keys: 'Tab', descKey: 'keys.cycleSoldiers' },
  { keys: 'T', descKey: 'keys.patrol' },
  { keys: 'F', descKey: 'keys.attackMove' },
  { keys: 'X', descKey: 'keys.stop' },
];

export function ShortcutsModal({ commands }: ShortcutsModalProps) {
  const { t } = useTranslation();

  const renderSection = (titleKey: TranslationKey, icon: string, rows: ShortcutRow[]) => (
    <div style={{ marginBottom: '10px' }}>
      <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#f2d394', marginBottom: '5px' }}>
        {icon} {t(titleKey)}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {rows.map((r) => (
          <div
            key={r.keys}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
              padding: '4px 8px',
              background: 'rgba(20, 16, 12, 0.72)',
              border: '1px solid rgba(212, 169, 92, 0.22)',
              borderRadius: '5px',
              fontSize: '0.74rem',
            }}
          >
            <span style={{ color: '#d7c6a7' }}>{t(r.descKey)}</span>
            <kbd
              style={{
                padding: '2px 6px',
                borderRadius: '4px',
                background: 'rgba(212, 169, 92, 0.18)',
                border: '1px solid rgba(212, 169, 92, 0.45)',
                color: '#ffe599',
                fontFamily: 'monospace',
                fontSize: '0.7rem',
                whiteSpace: 'nowrap',
              }}
            >
              {r.keys}
            </kbd>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div class="outcome-backdrop" data-testid="shortcuts-modal">
      <div class="outcome-card" style={{ width: '480px', maxHeight: '85vh', overflowY: 'auto', textAlign: 'left' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <h2 class="selection-title" style={{ margin: 0 }}>
            ⌨️ {t('keys.title')}
          </h2>
          <button
            type="button"
            class="btn btn-sm"
            data-testid="btn-close-shortcuts"
            onClick={() => commands.toggleShortcutsModal()}
          >
            ✕
          </button>
        </div>

        {renderSection('keys.secCamera', '🎥', CAMERA_SHORTCUTS)}
        {renderSection('keys.secSettlement', '🏛️', SETTLEMENT_SHORTCUTS)}
        {renderSection('keys.secMilitary', '⚔️', MILITARY_SHORTCUTS)}
      </div>
    </div>
  );
}
