import { afterEach, describe, expect, it } from 'vitest';
import {
  getAffectedUserCards,
  hasUnseenChangelog,
  isDateStale,
  type ChangelogEntry,
} from './changelog';
import { buildDemoCards, buildDemoTransactions, DEMO_BANNER_TEXT } from './demoMode';
import {
  buildDiagnosticsReport,
  clearDiagnosticErrors,
  recordDiagnosticError,
} from './diagnostics';
import { loadDbSnapshot, resetMemoryDbForTests } from '../state/db';

describe('Part B: Demo Mode, Changelog, Freshness & Diagnostics', () => {
  afterEach(() => {
    resetMemoryDbForTests();
    clearDiagnosticErrors();
  });

  it('builds 3 sample demo cards (Visa, RuPay, Amex) without writing anything to IndexedDB', async () => {
    const demoCards = buildDemoCards(1000);
    const demoTx = buildDemoTransactions(1000);
    expect(DEMO_BANNER_TEXT).toBe('Demo mode: sample cards, nothing is saved');
    expect(demoCards).toHaveLength(3);
    expect(demoCards.map((c) => c.network)).toEqual(['Visa', 'RuPay', 'Amex']);
    expect(demoTx.length).toBeGreaterThanOrEqual(2);

    // Local DB stays completely untouched
    const snap = await loadDbSnapshot();
    expect(snap.cards).toHaveLength(0);
    expect(snap.transactions).toHaveLength(0);
  });

  it('detects unseen changelog entries and tags entries affecting owned cards', () => {
    const entries: ChangelogEntry[] = [
      { date: '2026-12-19', title: 'Fee fix', details: 'Updated fee', cardIds: ['axis'] },
      { date: '2026-12-15', title: 'UPI note', details: 'Updated UPI', cardIds: ['goldx_upi'] },
    ];
    expect(hasUnseenChangelog(entries, undefined)).toBe(true);
    expect(hasUnseenChangelog(entries, '2026-12-10')).toBe(true);
    expect(hasUnseenChangelog(entries, '2026-12-19')).toBe(false);

    const demo = buildDemoCards(1000);
    const ownedAxis = { ...demo[0], id: 'my_axis_1', catalogId: 'axis', nickname: 'My Axis' };
    expect(getAffectedUserCards(entries[0], [ownedAxis]).map((c) => c.nickname)).toEqual(['My Axis']);
    expect(getAffectedUserCards(entries[1], [ownedAxis])).toEqual([]);
  });

  it('marks rules stale strictly after stale_after_days threshold', () => {
    const baseMs = Date.parse('2026-12-19T00:00:00Z');
    expect(isDateStale('2026-12-19', 90, baseMs + 89 * 86_400_000)).toBe(false);
    expect(isDateStale('2026-12-19', 90, baseMs + 91 * 86_400_000)).toBe(true);
    expect(isDateStale(undefined, 90, baseMs)).toBe(false);
  });

  it('diagnostics report excludes card names, last 4 digits, merchants, emails, tokens, and amounts', () => {
    recordDiagnosticError(
      'SYNC_ERR',
      'Failed for user@gmail.com card 4111222233334444 token Bearer abc123'
    );
    const report = buildDiagnosticsReport({
      appVersion: '1.0.0',
      cardsDataVersion: '2026-12-19',
      searchDataVersion: '2026-12-19',
      displayMode: 'browser',
      storagePersistStatus: 'granted',
      cardsCount: 4,
      transactionsCount: 12,
      syncStatus: 'error',
      userAgent: 'TestAgent/1.0',
    });

    expect(report).toContain('App version: 1.0.0');
    expect(report).toContain('Cards count: 4');
    expect(report).toContain('Transactions count: 12');
    expect(report).toContain('Sync status: error');
    expect(report).not.toContain('user@gmail.com');
    expect(report).not.toContain('4111222233334444');
    expect(report).not.toContain('Bearer abc123');
    expect(report).not.toContain('GoldX');
    expect(report).not.toContain('₹');
    expect(report).not.toContain('Blinkit');
  });
});
