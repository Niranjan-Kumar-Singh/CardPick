import { describe, expect, it } from 'vitest';
import {
  formatLimitInputValue,
  parseLimitInputValue,
  shouldShowPersistentStorageWarning,
  suggestDueDayFromStatement,
  validateDay1to31,
} from './round7';
import type { Transaction, UserCard } from './types';

function makeCard(limit: number): UserCard {
  return {
    id: 'c1',
    catalogId: 'goldx',
    nickname: 'GoldX',
    short: 'GoldX',
    issuer: 'Bank of Baroda',
    network: 'Visa',
    form: 'physical',
    theme: { from: '#111111', to: '#222222', accent: '#3df2a6' },
    limit,
    annualFee: 0,
    supports: ['online', 'swipe'],
    active: true,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

function makeTx(): Transaction {
  return {
    id: 't1',
    cardId: 'c1',
    type: 'spend',
    amount: 50000,
    date: '2026-12-20',
    merchant: 'Blinkit',
    categoryId: 'groceries',
    note: '',
    channel: 'online',
    rewardEstimate: 500,
    bestCardId: 'c1',
    bestReward: 500,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

describe('Round 7 Part C & helpers: storage warning, icon-only button names, plain-language inputs', () => {
  it('hides persistent storage warning on fresh install, when granted, and when installed standalone', () => {
    expect(
      shouldShowPersistentStorageWarning({
        storagePersistStatus: 'denied',
        isStandalone: false,
        userCards: [],
        transactions: [],
      })
    ).toBe(false);

    expect(
      shouldShowPersistentStorageWarning({
        storagePersistStatus: 'denied',
        isStandalone: false,
        userCards: [makeCard(0)],
        transactions: [],
      })
    ).toBe(false);

    expect(
      shouldShowPersistentStorageWarning({
        storagePersistStatus: 'denied',
        isStandalone: true,
        userCards: [makeCard(10000000)],
        transactions: [makeTx()],
      })
    ).toBe(false);

    expect(
      shouldShowPersistentStorageWarning({
        storagePersistStatus: 'granted',
        isStandalone: false,
        userCards: [makeCard(10000000)],
        transactions: [makeTx()],
      })
    ).toBe(false);

    expect(
      shouldShowPersistentStorageWarning({
        storagePersistStatus: 'denied',
        isStandalone: false,
        userCards: [makeCard(10000000)],
        transactions: [],
      })
    ).toBe(true);

    expect(
      shouldShowPersistentStorageWarning({
        storagePersistStatus: 'denied',
        isStandalone: false,
        userCards: [],
        transactions: [makeTx()],
      })
    ).toBe(true);
  });

  it('ensures every icon-btn button across src/ defines an aria-label', () => {
    const modules = import.meta.glob<string>(['../App.tsx', '../components/*.tsx'], {
      query: '?raw',
      import: 'default',
      eager: true,
    });

    const missing: string[] = [];
    for (const [file, content] of Object.entries(modules)) {
      let pos = 0;
      while (true) {
        const start = content.indexOf('<button', pos);
        if (start === -1) break;
        // Walk forward tracking JSX `{ ... }` brace depth so `=>` does not end the tag
        let i = start + 7;
        let depth = 0;
        while (i < content.length) {
          const ch = content[i];
          if (ch === '{') depth += 1;
          else if (ch === '}') depth = Math.max(0, depth - 1);
          else if (ch === '>' && depth === 0) break;
          i += 1;
        }
        const tag = content.slice(start, i + 1);
        pos = i + 1;
        if (tag.includes('icon-btn') || tag.includes('brand-bar__logo')) {
          if (!tag.includes('aria-label=')) {
            missing.push(`${file}: ${tag.slice(0, 80)}`);
          }
        }
      }
    }
    expect(Object.keys(modules).length).toBeGreaterThan(5);
    expect(missing).toEqual([]);
  });

  it('formats Indian limit inputs, validates day 1-31, and suggests statement + 18 due date', () => {
    expect(formatLimitInputValue('80000')).toBe('80,000');
    expect(formatLimitInputValue('150000')).toBe('1,50,000');
    expect(formatLimitInputValue('')).toBe('');
    expect(parseLimitInputValue('1,50,000')).toBe(150000);
    expect(parseLimitInputValue('abc')).toBe(0);

    expect(validateDay1to31('')).toBeNull();
    expect(validateDay1to31('15')).toBeNull();
    expect(validateDay1to31('0')).toBe('Enter a day from 1 to 31');
    expect(validateDay1to31('32')).toBe('Enter a day from 1 to 31');
    expect(validateDay1to31('12.5')).toBe('Enter a day from 1 to 31');

    expect(suggestDueDayFromStatement(1)).toBe(19);
    expect(suggestDueDayFromStatement(15)).toBe(3);
    expect(suggestDueDayFromStatement(undefined)).toBeUndefined();
  });
});
