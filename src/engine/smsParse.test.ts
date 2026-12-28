import { describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import { createUserCardFromCatalog } from './cardsModel';
import { buildSearchIndex } from './search';
import { matchCardByLast4, parseBankMessage } from './smsParse';
import { resolveMerchantForLog } from './txDraft';
import type { CardsData } from './types';

const data = cardsJson as CardsData;
const searchIndex = buildSearchIndex(data);

describe('Part B: Offline bank SMS parser and last-4 matching', () => {
  it('parses common Indian bank spend messages accurately', () => {
    const hdfc = parseBankMessage(
      'Rs.1,200.00 spent on HDFC Bank Card x4417 at BLINKIT on 28-12-26.'
    );
    expect(hdfc).toEqual({
      ok: true,
      amountPaise: 120000,
      merchant: 'Blinkit',
      dateYmd: '2026-12-28',
      type: 'spend',
      last4: '4417',
      confidence: 'high',
    });

    const icici = parseBankMessage(
      'INR 1,200.00 spent using ICICI Bank Card XX4417 on 28-Dec-26 on BLINKIT.'
    );
    expect(icici).toEqual({
      ok: true,
      amountPaise: 120000,
      merchant: 'Blinkit',
      dateYmd: '2026-12-28',
      type: 'spend',
      last4: '4417',
      confidence: 'high',
    });

    const axis = parseBankMessage(
      'Rs 1200.00 spent on Axis Bank Card no. XX4417 at ZOMATO on 28-12-2026'
    );
    expect(axis).toEqual({
      ok: true,
      amountPaise: 120000,
      merchant: 'Zomato',
      dateYmd: '2026-12-28',
      type: 'spend',
      last4: '4417',
      confidence: 'high',
    });

    const idfc = parseBankMessage(
      'Your IDFC FIRST Bank credit card ending 4417 was used for INR 800.00 at SWIGGY on 28/12/2026'
    );
    expect(idfc).toEqual({
      ok: true,
      amountPaise: 80000,
      merchant: 'Swiggy',
      dateYmd: '2026-12-28',
      type: 'spend',
      last4: '4417',
      confidence: 'high',
    });
  });

  it('parses refund messages and maps uppercase merchants through search index', () => {
    const refund = parseBankMessage(
      'Refund of Rs.500.00 credited to your card XX4417 from MYNTRA'
    );
    expect(refund.ok).toBe(true);
    if (refund.ok) {
      expect(refund.type).toBe('refund');
      expect(refund.amountPaise).toBe(50000);
      expect(refund.last4).toBe('4417');
      expect(refund.merchant).toBe('Myntra');
    }

    const instamart = parseBankMessage(
      'Rs.640 spent on Card XX4417 at SWIGGY INSTAMART on 28-12-26.'
    );
    expect(instamart.ok).toBe(true);
    if (instamart.ok) {
      const cat = resolveMerchantForLog({
        query: instamart.merchant ?? '',
        searchIndex,
        categories: data.categories,
      });
      // Swiggy Instamart intentionally maps to food_delivery in cards.json due to fast-food MCC
      expect(cat?.categoryId).toBe('food_delivery');
    }

    const blinkitCat = resolveMerchantForLog({
      query: 'BLINKIT',
      searchIndex,
      categories: data.categories,
    });
    expect(blinkitCat?.categoryId).toBe('groceries');
  });

  it('still parses real spends that include trailing available limit text', () => {
    const res = parseBankMessage(
      'Rs.450.00 spent on HDFC Card x4417 at ZOMATO on 28-12-26. Avl limit Rs.45,000.'
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.amountPaise).toBe(45000);
      expect(res.merchant).toBe('Zomato');
      expect(res.last4).toBe('4417');
    }
  });

  it('refuses OTP and verification-code messages', () => {
    expect(
      parseBankMessage('Your OTP for Rs.1,200.00 txn on card XX4417 is 482910. Do not share.')
    ).toMatchObject({ ok: false, reason: 'otp' });

    expect(
      parseBankMessage('Use verification code 123456 for your purchase of INR 500 at Blinkit.')
    ).toMatchObject({ ok: false, reason: 'otp' });

    expect(
      parseBankMessage('482910 is your code for Rs.500 spent at Amazon.')
    ).toMatchObject({ ok: false, reason: 'otp' });
  });

  it('ignores non-spend messages (offers, payment received, balance alerts)', () => {
    expect(
      parseBankMessage('Flat 20% off offer on Swiggy with your HDFC credit card XX4417!')
    ).toMatchObject({ ok: false, reason: 'non_spend' });

    expect(
      parseBankMessage('Payment received of Rs.12,500.00 towards your ICICI card XX4417. Thank you.')
    ).toMatchObject({ ok: false, reason: 'non_spend' });

    expect(
      parseBankMessage('Balance alert: Your total due for Axis Card XX4417 is Rs.5,400.00 due 05-Jan-27.')
    ).toMatchObject({ ok: false, reason: 'non_spend' });

    expect(
      parseBankMessage('Your available credit limit on card XX4417 is INR 80,000.00.')
    ).toMatchObject({ ok: false, reason: 'non_spend' });
  });

  it('matches last 4 digits strictly against one, none, and multiple active cards', () => {
    const power = createUserCardFromCatalog(
      data.cards.find((c) => c.id === 'power')!,
      { id: 'power', last4: '4417' }
    );
    const axis = createUserCardFromCatalog(
      data.cards.find((c) => c.id === 'axis')!,
      { id: 'axis', last4: '9912' }
    );
    const axisDup = createUserCardFromCatalog(
      data.cards.find((c) => c.id === 'goldx')!,
      { id: 'goldx', last4: '4417' }
    );

    // Exactly one match
    expect(matchCardByLast4('4417', [power, axis])).toMatchObject({
      status: 'matched',
      cardId: 'power',
    });

    // No match
    expect(matchCardByLast4('1111', [power, axis])).toEqual({
      status: 'none',
      last4: '1111',
    });

    // Multiple matches -> ask user to choose
    const dup = matchCardByLast4('4417', [power, axis, axisDup]);
    expect(dup.status).toBe('ambiguous');
    if (dup.status === 'ambiguous') {
      expect(dup.matches.map((c) => c.id)).toEqual(['power', 'goldx']);
    }

    // Archived duplicate is ignored so active match still succeeds
    const archivedDup = { ...axisDup, archivedAt: 1000 };
    expect(matchCardByLast4('4417', [power, archivedDup])).toMatchObject({
      status: 'matched',
      cardId: 'power',
    });
  });
});
