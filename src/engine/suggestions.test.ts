import { describe, expect, it, vi } from 'vitest';
import {
  buildCardRuleSuggestionPayload,
  buildSuggestionRecord,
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
    short: 'SecretShort',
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

  it('never derives card suggestion name from nickname or short, excludes private fields, and never mutates source card', () => {
    const card = makePrivateCustomCard();
    const snapshotBefore = JSON.stringify(card);

    // Requires explicit bank-facing card name
    const emptyRes = buildSuggestionRecord({
      type: 'card',
      text: '   ',
      card,
      appVersion: '1.0.0',
      dataVersion: '2026-12-19',
    });
    expect(emptyRes.ok).toBe(false);

    const rules = buildCardRuleSuggestionPayload(card, 'HDFC Regalia Gold');
    const built = buildSuggestionRecord({
      type: 'card',
      text: 'HDFC Regalia Gold',
      card,
      appVersion: '1.0.0',
      dataVersion: '2026-12-19',
    });
    expect(built.ok).toBe(true);
    const serialized = JSON.stringify(rules);
    const fullRecordSerialized = built.ok ? formatSuggestionCopyText(built.record) : '';

    expect(rules.name).toBe('HDFC Regalia Gold');
    expect(rules.issuer).toBe('HDFC Bank');
    expect(rules.baseRate).toBe(1.33);
    expect(rules.minTxn).toBe(150);
    expect(rules.overrides).toHaveLength(1);

    for (const blob of [serialized, fullRecordSerialized]) {
      expect(blob).not.toContain('My Secret Personal Card');
      expect(blob).not.toContain('SecretShort');
      expect(blob).not.toContain('4321');
      expect(blob).not.toContain('50000000');
      expect(blob).not.toContain('1200000');
      expect(blob).not.toContain('billingDay');
      expect(blob).not.toContain('dueDay');
      expect(blob).not.toContain('annualFee');
      expect(blob).not.toContain('9876543210');
      expect(blob).not.toContain('Private bank RM');
    }
    expect(JSON.stringify(card)).toBe(snapshotBefore);
  });

  it('blocks "@"/UPI IDs, 8+ digit runs/mobile numbers, PANs, and honeypot while allowing "iphone 15" and "zudio"', () => {
    // Card numbers & 10-digit / 8+ digit mobile numbers
    expect(containsSensitivePattern('4111 2222 3333 4444')).toBe(true);
    expect(containsSensitivePattern('4111222233334444')).toBe(true);
    expect(containsSensitivePattern('9876543210')).toBe(true);
    expect(containsSensitivePattern('98765 43210')).toBe(true);
    expect(containsSensitivePattern('9876-5432')).toBe(true);
    expect(containsSensitivePattern('12345678')).toBe(true);

    // UPI IDs, emails, and any "@"
    expect(containsSensitivePattern('user@example.com')).toBe(true);
    expect(containsSensitivePattern('rahul@okaxis')).toBe(true);
    expect(containsSensitivePattern('9876543210@ybl')).toBe(true);
    expect(containsSensitivePattern('pay @ shop')).toBe(true);

    // PAN format (upper and lower case)
    expect(containsSensitivePattern('ABCDE1234F')).toBe(true);
    expect(containsSensitivePattern('my pan is abcde1234f')).toBe(true);

    // Safe everyday queries pass
    expect(containsSensitivePattern('iphone 15')).toBe(false);
    expect(containsSensitivePattern('zudio')).toBe(false);
    expect(containsSensitivePattern('chai corner 2026')).toBe(false);

    const onState = { ...getDefaultSuggestionsState(), enabled: true };
    expect(
      enqueueSuggestion(onState, {
        type: 'keyword',
        text: '9876543210',
        appVersion: '1.0.0',
        dataVersion: '2026-12-19',
      }).reason
    ).toBe('sensitive');
    expect(
      enqueueSuggestion(onState, {
        type: 'wrong_rule',
        text: 'send to rahul@okaxis',
        appVersion: '1.0.0',
        dataVersion: '2026-12-19',
      }).reason
    ).toBe('sensitive');
    expect(
      enqueueSuggestion(onState, {
        type: 'wrong_rule',
        text: 'ABCDE1234F',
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
    expect(
      enqueueSuggestion(onState, {
        type: 'keyword',
        text: 'iphone 15',
        categoryId: 'shopping',
        appVersion: '1.0.0',
        dataVersion: '2026-12-19',
      }).queued
    ).toBe(true);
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
