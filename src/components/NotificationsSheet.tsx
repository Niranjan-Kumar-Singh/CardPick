import { useState } from 'preact/hooks';
import {
  getNotificationPermissionState,
  requestNotificationPermission,
  sendLocalNotification,
  type AppAlert,
  type AppAlertTarget,
} from '../engine/notifications';
import { BottomSheet } from './BottomSheet';

interface NotificationsSheetProps {
  open: boolean;
  alerts: AppAlert[];
  onNavigate: (target: AppAlertTarget) => void;
  onClose: () => void;
}

export function NotificationsSheet({
  open,
  alerts,
  onNavigate,
  onClose,
}: NotificationsSheetProps) {
  const [perm, setPerm] = useState(() => getNotificationPermissionState());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleEnable = async () => {
    const next = await requestNotificationPermission();
    setPerm(next);
    if (next === 'granted') {
      setStatusMsg('Notifications enabled! You will get bill due and cap alerts.');
    } else if (next === 'denied') {
      setStatusMsg('Notifications are blocked in device/browser settings.');
    } else if (next === 'unsupported') {
      setStatusMsg('OS notifications are not supported here, but in-app alerts always appear below.');
    } else {
      setStatusMsg('Tap Allow when prompted by your phone.');
    }
  };

  const handleTest = async () => {
    const ok = await sendLocalNotification(
      'CardPick reminder test',
      'Bill due dates, cap limits and card alerts will look like this.'
    );
    setStatusMsg(
      ok
        ? 'Test notification sent!'
        : 'Enable notifications first (or allow in phone Settings).'
    );
  };

  return (
    <BottomSheet open={open} title="Notifications" onClose={onClose}>
      <div class="form-stack">
        <div class="security-card" style={{ gap: '8px' }}>
          <div class="onboarding-step2-head" style={{ gap: '8px', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '0.875rem' }}>Phone alerts</strong>
            <span class={`sync-chip ${perm === 'granted' ? 'sync-chip--ok' : 'sync-chip--muted'}`}>
              {perm === 'granted'
                ? 'On'
                : perm === 'denied'
                  ? 'Blocked'
                  : perm === 'unsupported'
                    ? 'In-app only'
                    : 'Off'}
            </span>
          </div>
          <div class="sync-actions-grid">
            <button type="button" class="btn btn--primary btn--compact" onClick={() => void handleEnable()}>
              {perm === 'granted' ? 'Check permission' : 'Enable notifications'}
            </button>
            <button type="button" class="btn btn--surface btn--compact" onClick={() => void handleTest()}>
              Send test alert
            </button>
          </div>
          {statusMsg && (
            <p class="settings-note" role="status" style={{ margin: 0 }}>
              {statusMsg}
            </p>
          )}
        </div>

        {alerts.length === 0 ? (
          <div class="empty-state" style={{ padding: '24px 12px' }}>
            <p class="empty-state__title">All caught up</p>
            <p class="empty-state__sub">
              No upcoming bill due dates, cap warnings or duplicate alerts right now.
            </p>
          </div>
        ) : (
          <div class="form-stack">
            {alerts.map((a) => (
              <button
                key={a.id}
                type="button"
                class="override-card"
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  borderLeft: `3px solid ${
                    a.severity === 'high'
                      ? '#F43F5E'
                      : a.severity === 'medium'
                        ? '#F59E0B'
                        : 'var(--signal)'
                  }`,
                }}
                onClick={() => {
                  onClose();
                  onNavigate(a.target);
                }}
              >
                <strong style={{ fontSize: '0.9rem' }}>{a.title}</strong>
                <span class="field-helper" style={{ margin: 0 }}>{a.body}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
