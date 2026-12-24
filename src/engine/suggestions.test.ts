import { describe, expect, it, vi } from 'vitest';
import {
  buildCardRuleSuggestionPayload,
  containsSensitivePattern,
  enqueueSuggestion,
  formatSuggestionCopyText,
  getDefaultSuggestionsState,
  getSuggestFormConfig,
  MAX_SUGGESTIONS_PER_DAY,
  sendQueuedSuggestions,
  type SuggestFormConfig,
} from './suggestions';
import type { UserCard } from './types';

function makePrivateCustomCard(): UserCard {
  return {
    id: 'custom_1',
    catalogId: null,
    nickname: 'My Secret Personal Card',
    short: 'Regalia Gold',
    issuer: 'HDFC Bank',
    network: 'Visa',
    form: 'physical',
    last4: '4321',
    theme: { from: '#111111', to: '#222222', accent: '#c6f432' },
    limit: 50000000,
    openingBalance: 1200000,
    billingDay: 18,
    dueDay: 6,
    annualFee: 250000,
    feeWaiverSpend: 40000000,
    feeMonth: 8,
    supports: ['online', 'swipe'],
    notes: ['Private bank RM phone 9876543210'],
    rules: {
      baseRate: 1.33,
      minTxn: 150,
      pointValueRupees: 0.5,
      overrides: [{ categoryId: 'dining', rate: 5, capSpendRupees: 10000 }],
    },
    active: true,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

const mockConfig: SuggestFormConfig = {
  url: 'https://docs.google.com/forms/d/e/test/formResponse',
  fields: {
    type: 'entry.1',
    text: 'entry.2',
    category: 'entry.3',
    details: 'entry.4',
    appVer: 'entry.5',
    dataVer: 'entry.6',
    sentAt: 'entry.7',
  },
};

describe('Part A: Optional Suggestions & Problem Reports', () => {
  it('queues and sends nothing when the master switch is off', async () => {
    const offState = getDefaultSuggestionsState();
    const res = enqueueSuggestion(offState, {
      type: 'keyword',
      text: 'chai tapri',
      categoryId: 'dining',
      appVersion: '1.0.0',
      dataVersion: '2026-12-19',
    });
    expect(res.queued).toBe(false);
    expect(res.reason).toBe('disabled');
    expect(res.nextState.queue).toHaveLength(0);

    const fetchMock = vi.fn();
    const sendRes = await sendQueuedSuggestions({
      state: res.nextState,
      config: mockConfig,
      isOnline: true,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(sendRes.sentCount).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('excludes nickname, last4, limit, dates, fees, notes, and transactions from card suggestions and never mutates source card', () => {
    const card = makePrivateCustomCard();
    const snapshotBefore = JSON.stringify(card);

    const rules = buildCardRuleSuggestionPayload(card);
    const serialized = JSON.stringify(rules);

    expect(rules.name).toBe('Regalia Gold');
    expect(rules.issuer).toBe('HDFC Bank');
    expect(rules.baseRate).toBe(1.33);
    expect(rules.minTxn).toBe(150);
    expect(rules.overrides).toHaveLength(1);

    expect(serialized).not.toContain('My Secret Personal Card');
    expect(serialized).not.toContain('4321');
    expect(serialized).not.toContain('50000000');
    expect(serialized).not.toContain('1200000');
    expect(serialized).not.toContain('billingDay');
    expect(serialized).not.toContain('dueDay');
    expect(serialized).not.toContain('annualFee');
    expect(serialized).not.toContain('9876543210');
    expect(serialized).not.toContain('Private bank RM');
    expect(JSON.stringify(card)).toBe(snapshotBefore);
  });

  it('blocks 12–19 digit runs, email addresses, and honeypot submissions', () => {
    expect(containsSensitivePattern('4111 2222 3333 4444')).toBe(true);
    expect(containsSensitivePattern('4111222233334444')).toBe(true);
    expect(containsSensitivePattern('user@example.com')).toBe(true);
    expect(containsSensitivePattern('chai corner 2026')).toBe(false);

    const onState = { ...getDefaultSuggestionsState(), enabled: true };
    expect(
      enqueueSuggestion(onState, {
        type: 'keyword',
        text: '4111 2222 3333 4444',
        appVersion: '1.0.0',
        dataVersion: '2026-12-19',
      }).reason
    ).toBe('sensitive');
    expect(
      enqueueSuggestion(onState, {
        type: 'wrong_rule',
        text: 'contact me at abc@gmail.com',
        appVersion: '1.0.0',
        dataVersion: '2026-12-19',
      }).reason
    ).toBe('sensitive');
    expect(
      enqueueSuggestion(onState, {
        type: 'keyword',
        text: 'legit word',
        honeypot: 'bot-filled',
        appVersion: '1.0.0',
        dataVersion: '2026-12-19',
      }).reason
    ).toBe('honeypot');
  });

  it('enforces daily limit (10/day) and suppresses duplicates in queue or sent log', () => {
    let state = { ...getDefaultSuggestionsState(), enabled: true };
    const now = 1_700_000_000_000;

    const first = enqueueSuggestion(
      state,
      { type: 'keyword', text: 'panipuri', categoryId: 'dining', appVersion: '1.0.0', dataVersion: '2026' },
      now
    );
    expect(first.queued).toBe(true);
    state = first.nextState;

    const dup = enqueueSuggestion(
      state,
      { type: 'keyword', text: '  Panipuri ', categoryId: 'dining', appVersion: '1.0.0', dataVersion: '2026' },
      now + 100
    );
    expect(dup.queued).toBe(false);
    expect(dup.reason).toBe('duplicate');

    for (let i = 1; i < MAX_SUGGESTIONS_PER_DAY; i++) {
      const r = enqueueSuggestion(
        state,
        { type: 'keyword', text: `word_${i}`, categoryId: 'dining', appVersion: '1.0.0', dataVersion: '2026' },
        now + i * 10
      );
      expect(r.queued).toBe(true);
      state = r.nextState;
    }

    const overLimit = enqueueSuggestion(
      state,
      { type: 'keyword', text: 'eleventh', categoryId: 'dining', appVersion: '1.0.0', dataVersion: '2026' },
      now + 500
    );
    expect(overLimit.queued).toBe(false);
    expect(overLimit.reason).toBe('daily_limit');
  });

  it('keeps items queued offline, sends via POST no-cors when back online, and supports missing-config fallback', async () => {
    expect(getSuggestFormConfig({})).toBeNull();

    let state = { ...getDefaultSuggestionsState(), enabled: true };
    const enq = enqueueSuggestion(state, {
      type: 'merchant',
      text: 'Blue Tokai',
      categoryId: 'dining',
      appVersion: '1.0.0',
      dataVersion: '2026-12-19',
    });
    expect(enq.queued).toBe(true);
    state = enq.nextState;

    // Copy fallback text includes minimal details cleanly
    const copyText = formatSuggestionCopyText(enq.record!);
    expect(copyText).toContain('Blue Tokai');
    expect(copyText).toContain('dining');

    // Offline: nothing sent, remains queued
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));
    const offlineRes = await sendQueuedSuggestions({
      state,
      config: mockConfig,
      isOnline: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(offlineRes.sentCount).toBe(0);
    expect(offlineRes.nextState.queue).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();

    // Online: sends via POST no-cors and moves into sentLog
    const onlineRes = await sendQueuedSuggestions({
      state: offlineRes.nextState,
      config: mockConfig,
      isOnline: true,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(onlineRes.sentCount).toBe(1);
    expect(onlineRes.nextState.queue).toHaveLength(0);
    expect(onlineRes.nextState.sentLog).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      mockConfig.url,
      expect.objectContaining({ method: 'POST', mode: 'no-cors' })
    );
  });
});
