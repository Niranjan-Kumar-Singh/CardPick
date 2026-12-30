import { getCardCycleStatus, formatShortDate, getTodayYmdIST } from './cycles';
import { formatPaise } from './format';
import { computeInsightsSummary, deriveLedgerCapUsage } from './ledger';
import type { CapAdjustmentEntry, CardsData, Transaction, UserCard } from './types';

export type AppAlertSeverity = 'high' | 'medium' | 'low';
export type AppAlertTarget =
  | { view: 'card-detail'; cardId: string }
  | { view: 'transactions' }
  | { view: 'settings' }
  | { view: 'insights' };

export interface AppAlert {
  id: string;
  severity: AppAlertSeverity;
  title: string;
  body: string;
  target: AppAlertTarget;
}

const NOTIFIED_KEYS_STORAGE = 'cardpick.notified-keys.v1';

/**
 * Compute real, actionable in-app notifications from cards, due dates, caps,
 * limit utilisation, possible SMS duplicates, and backup freshness.
 */
export function buildAppAlerts(input: {
  runtimeData: CardsData;
  userCards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  possibleDuplicatesCount: number;
  lastBackupAt?: number;
  todayYmd?: string;
  nowMs?: number;
}): AppAlert[] {
  const todayYmd = input.todayYmd ?? getTodayYmdIST();
  const nowMs = input.nowMs ?? Date.now();
  const activeCards = input.userCards.filter((c) => !c.archivedAt);
  const alerts: AppAlert[] = [];

  if (activeCards.length === 0) return alerts;

  const insights = computeInsightsSummary(activeCards, input.transactions, input.runtimeData.categories);

  // 1. Bill due soon & statement closing soon
  for (const row of insights.dueListSorted) {
    if (row.daysUntilDue !== undefined && row.daysUntilDue >= 0 && row.daysUntilDue <= 5 && row.outstandingPaise > 0) {
      alerts.push({
        id: `due:${row.card.id}:${row.nextDueDate ?? todayYmd}`,
        severity: row.daysUntilDue <= 1 ? 'high' : 'medium',
        title:
          row.daysUntilDue === 0
            ? `${row.card.short} bill due today`
            : `${row.card.short} bill due in ${row.daysUntilDue} ${row.daysUntilDue === 1 ? 'day' : 'days'}`,
        body: `${formatPaise(row.outstandingPaise)} due on ${row.nextDueDate ? formatShortDate(row.nextDueDate) : 'soon'}.`,
        target: { view: 'card-detail', cardId: row.card.id },
      });
    }
  }

  for (const card of activeCards) {
    if (!card.billingDay) continue;
    const status = getCardCycleStatus(todayYmd, card.billingDay, card.dueDay);
    if (status.daysUntilStatement >= 0 && status.daysUntilStatement <= 2) {
      alerts.push({
        id: `stmt:${card.id}:${status.statementDate}`,
        severity: 'low',
        title:
          status.daysUntilStatement === 0
            ? `${card.short} statement generates today`
            : `${card.short} statement in ${status.daysUntilStatement} ${status.daysUntilStatement === 1 ? 'day' : 'days'}`,
        body: `Spends after ${formatShortDate(status.statementDate)} move to next month's bill.`,
        target: { view: 'card-detail', cardId: card.id },
      });
    }
  }

  // 2. Limit utilisation warnings
  for (const g of insights.utilisationGroups) {
    if (g.limitPaise <= 0) continue;
    const pct = Math.round(g.utilisation * 100);
    if (pct >= 70) {
      alerts.push({
        id: `util:${g.groupKey}:high`,
        severity: 'high',
        title: `High limit use on ${g.label} (${pct}%)`,
        body: `${formatPaise(g.outstandingPaise)} of ${formatPaise(g.limitPaise)} used. Paying early helps your credit score.`,
        target: { view: 'insights' },
      });
    } else if (pct >= 30) {
      alerts.push({
        id: `util:${g.groupKey}:med`,
        severity: 'medium',
        title: `${g.label} utilisation at ${pct}%`,
        body: `Above 30% of ${formatPaise(g.limitPaise)} limit.`,
        target: { view: 'insights' },
      });
    }
  }

  // 3. Reward cap almost full / reached
  const capUsage = deriveLedgerCapUsage(
    input.runtimeData.caps,
    input.runtimeData.categories,
    activeCards,
    input.transactions,
    input.capAdjustments
  );
  for (const cap of input.runtimeData.caps) {
    if (!cap.limit_spend || cap.limit_spend <= 0) continue;
    const card = activeCards.find((c) => c.id === cap.card);
    if (!card) continue;
    const used = capUsage[cap.id] ?? 0;
    const ratio = used / cap.limit_spend;
    if (ratio >= 0.8) {
      const pct = Math.min(100, Math.round(ratio * 100));
      alerts.push({
        id: `cap:${cap.id}:${todayYmd.slice(0, 7)}`,
        severity: ratio >= 1 ? 'high' : 'medium',
        title:
          ratio >= 1
            ? `${card.short} reward cap reached`
            : `${card.short} cap ${pct}% used`,
        body: `${cap.label}: ₹${Math.round(used).toLocaleString('en-IN')} / ₹${Math.round(cap.limit_spend).toLocaleString('en-IN')}.`,
        target: { view: 'card-detail', cardId: card.id },
      });
    }
  }

  // 4. Possible SMS duplicates awaiting confirmation
  if (input.possibleDuplicatesCount > 0) {
    alerts.push({
      id: `smsdup:${todayYmd}:${input.possibleDuplicatesCount}`,
      severity: 'medium',
      title: `${input.possibleDuplicatesCount} possible SMS ${input.possibleDuplicatesCount === 1 ? 'duplicate' : 'duplicates'}`,
      body: 'Same shop, amount and date with different or missing time. Review in Transactions.',
      target: { view: 'transactions' },
    });
  }

  // 5. Backup reminder if transactions exist and not backed up in 14+ days
  if (input.transactions.length > 0) {
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
    if (!input.lastBackupAt || nowMs - input.lastBackupAt >= fourteenDaysMs) {
      alerts.push({
        id: `backup:${todayYmd}`,
        severity: 'low',
        title: 'Back up your CardPick data',
        body: input.lastBackupAt
          ? 'It has been over 14 days since your last backup.'
          : 'Save a backup copy to Google Drive or your phone.',
        target: { view: 'settings' },
      });
    }
  }

  const order: Record<AppAlertSeverity, number> = { high: 0, medium: 1, low: 2 };
  return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
}

export type NotifPermission = 'granted' | 'denied' | 'default' | 'unsupported';

function getNativeNotifBridge() {
  if (typeof window === 'undefined') return null;
  const b = (
    window as unknown as {
      CardPickNative?: {
        hasNotificationPermission?: () => boolean;
        requestNotificationPermission?: () => void;
        showNotification?: (title: string, body: string) => boolean;
      };
    }
  ).CardPickNative;
  return b && typeof b.showNotification === 'function' ? b : null;
}

export function getNotificationPermissionState(): NotifPermission {
  const native = getNativeNotifBridge();
  if (native?.hasNotificationPermission) {
    return native.hasNotificationPermission() ? 'granted' : 'default';
  }
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotifPermission> {
  const native = getNativeNotifBridge();
  if (native?.requestNotificationPermission) {
    native.requestNotificationPermission();
    return native.hasNotificationPermission?.() ? 'granted' : 'default';
  }
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export async function sendLocalNotification(title: string, body: string): Promise<boolean> {
  const native = getNativeNotifBridge();
  if (native?.showNotification) {
    try {
      return Boolean(native.showNotification(title, body));
    } catch {
      return false;
    }
  }
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return false;
  }
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.showNotification) {
        await reg.showNotification(title, {
          body,
          icon: '/icons/icon-192.png',
          badge: '/icons/icon-192.png',
        });
        return true;
      }
    }
    new Notification(title, { body, icon: '/icons/icon-192.png' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Push OS notifications for new high/medium alerts at most once per day per alert key.
 */
export async function maybeNotifyDailyAlerts(alerts: AppAlert[], todayYmd: string = getTodayYmdIST()): Promise<void> {
  if (getNotificationPermissionState() !== 'granted') return;
  const important = alerts.filter((a) => a.severity === 'high' || a.severity === 'medium');
  if (important.length === 0) return;

  let sentMap: Record<string, string> = {};
  try {
    sentMap = JSON.parse(window.localStorage.getItem(NOTIFIED_KEYS_STORAGE) ?? '{}') as Record<string, string>;
  } catch {
    sentMap = {};
  }

  let changed = false;
  for (const a of important.slice(0, 3)) {
    if (sentMap[a.id] === todayYmd) continue;
    const ok = await sendLocalNotification(a.title, a.body);
    if (ok) {
      sentMap[a.id] = todayYmd;
      changed = true;
    }
  }

  if (changed) {
    try {
      const trimmed = Object.fromEntries(Object.entries(sentMap).slice(-60));
      window.localStorage.setItem(NOTIFIED_KEYS_STORAGE, JSON.stringify(trimmed));
    } catch {
      // Ignore quota
    }
  }
}
