import { maskLast4 } from './cardsModel';
import { getDueDateForStatement, getStatementCycleForDate, getTodayYmdIST } from './cycles';
import type { UserCard } from './types';

function toIcsDate(ymd: string): string {
  return ymd.replace(/-/g, '');
}

function escapeIcsText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

/**
 * Generate a monthly recurring RFC 5545 .ics calendar file for statement generation and
 * payment due date (with a 2-day-prior VALARM), containing only card nickname and last 4.
 */
export function generateCardRemindersIcs(
  card: UserCard,
  todayYmd: string = getTodayYmdIST()
): string {
  const billingDay = card.billingDay ?? 1;
  const dueDay = card.dueDay ?? 20;
  const cycle = getStatementCycleForDate(todayYmd, billingDay, dueDay);
  const stmtDate = cycle.statementDate;
  const dueDate = cycle.dueDate ?? getDueDateForStatement(stmtDate, dueDay);

  const label = card.last4 ? `${card.nickname} (${maskLast4(card.last4)})` : card.nickname;
  const stamp = `${toIcsDate(todayYmd)}T090000Z`;
  const uidBase = `cardpick-${card.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CardPick//Card Reminders//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uidBase}-stmt@cardpick.local`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${toIcsDate(stmtDate)}`,
    'RRULE:FREQ=MONTHLY;INTERVAL=1',
    `SUMMARY:${escapeIcsText(`${label} — Statement date`)}`,
    `DESCRIPTION:${escapeIcsText(`Monthly credit card statement generated for ${label}.`)}`,
    'END:VEVENT',
    'BEGIN:VEVENT',
    `UID:${uidBase}-due@cardpick.local`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${toIcsDate(dueDate)}`,
    'RRULE:FREQ=MONTHLY;INTERVAL=1',
    `SUMMARY:${escapeIcsText(`${label} — Payment due`)}`,
    `DESCRIPTION:${escapeIcsText(`Pay bill for ${label} before the due date to avoid interest.`)}`,
    'BEGIN:VALARM',
    'TRIGGER:-P2D',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(`${label} payment due in 2 days`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}
