import { useState } from 'preact/hooks';
import { GameCommands } from '../app/GameStore';
import { AlertCategory, GameAlert } from '../game/AlertInbox';
import { useTranslation } from '../i18n/i18n';

interface AlertInboxPanelProps {
  alerts: GameAlert[];
  unreadCount: number;
  commands: GameCommands;
}

const CATEGORY_META: Record<AlertCategory, { icon: string; border: string }> = {
  warfare: { icon: '⚔️', border: 'rgba(239, 83, 80, 0.72)' },
  geologist: { icon: '⛏️', border: 'rgba(255, 202, 40, 0.72)' },
  economy: { icon: '📦', border: 'rgba(255, 167, 38, 0.65)' },
  construction: { icon: '🏗️', border: 'rgba(100, 181, 246, 0.65)' },
};

export function AlertInboxPanel({ alerts, unreadCount, commands }: AlertInboxPanelProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  if (alerts.length === 0) return null;

  const visible = expanded ? alerts : alerts.slice(0, 3);

  return (
    <div
      data-testid="alert-inbox"
      style={{
        position: 'fixed',
        top: '56px',
        right: '14px',
        width: '250px',
        display: 'flex',
        flexDirection: 'column',
        gap: '5px',
        zIndex: 25,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          gap: '4px',
          pointerEvents: 'auto',
        }}
      >
        <button
          class="btn btn-sm"
          data-testid="alert-inbox-toggle"
          onClick={() => setExpanded((v) => !v)}
          style={{
            background: 'rgba(24, 18, 13, 0.88)',
            borderColor: unreadCount > 0 ? 'rgba(255, 193, 7, 0.75)' : 'rgba(212, 169, 92, 0.35)',
          }}
        >
          {t('alerts.header', { count: alerts.length })}
          {unreadCount > 0 ? t('alerts.newSuffix', { n: unreadCount }) : ''}
        </button>
        {expanded && (
          <button
            class="btn btn-sm"
            onClick={() => {
              commands.clearAlerts();
              setExpanded(false);
            }}
            title={t('alerts.clearAll')}
          >
            {t('alerts.clear')}
          </button>
        )}
      </div>

      {visible.map((alert) => {
        const meta = CATEGORY_META[alert.category];
        return (
          <div
            key={alert.id}
            data-testid={`alert-item-${alert.id}`}
            onClick={() => {
              commands.focusCamera(alert.x, alert.y);
              commands.markAlertRead(alert.id);
            }}
            style={{
              pointerEvents: 'auto',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: '6px',
              padding: '6px 8px',
              borderRadius: '6px',
              background: alert.read ? 'rgba(22, 17, 13, 0.76)' : 'rgba(34, 24, 16, 0.92)',
              border: `1px solid ${meta.border}`,
              boxShadow: '0 3px 10px rgba(0,0,0,0.35)',
              color: '#f4e8d1',
              fontSize: '0.72rem',
            }}
            title={t('alerts.jumpHint')}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: alert.read ? 500 : 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {meta.icon} {alert.title}
              </div>
              <div style={{ fontSize: '0.66rem', color: '#cbb99a', marginTop: '1px' }}>
                {alert.detail} · ⌖
              </div>
            </div>
            <button
              class="btn btn-sm"
              style={{ padding: '1px 5px', fontSize: '0.65rem', lineHeight: 1.2 }}
              onClick={(e) => {
                e.stopPropagation();
                commands.dismissAlert(alert.id);
              }}
              title={t('alerts.dismiss')}
            >
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
}
