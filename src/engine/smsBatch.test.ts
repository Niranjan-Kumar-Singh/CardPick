import { describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import { createUserCardFromCatalog } from './cardsModel';
import { buildSearchIndex } from './search';
import {
  buildSmsImportPreview,
  parseSmsBackupXml,
  splitBulkBankMessages,
} from './smsBatch';
import type { CardsData, Transaction } from './types';

const data = cardsJson as CardsData;
const searchIndex = buildSearchIndex(data);

describe('Bulk SMS & XML backup importer', () => {
  const goldx = createUserCardFromCatalog(data.cards.find((c) => c.id === 'goldx')!, {
    id: 'goldx',
    last4: '4417',
    limitPaise: 10000000,
    billingDay: 15,
  });
  const power = createUserCardFromCatalog(data.cards.find((c) => c.id === 'power')!, {
    id: 'power',
    last4: '8821',
    limitPaise: 8000000,
    billingDay: 10,
  });

  it('parses Android SMS Backup & Restore XML exports and decodes entities', () => {
    const xml = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<smses count="3">
  <sms address="AX-HDFCBK" date="1798174800000" body="Rs.450.00 spent on Card ending 4417 at DOMINO&apos;S on 25-Dec-26. Avl Lmt: Rs.50000." />
  <sms address="VM-OTP" date="1798174900000" body="Your OTP is 482910 for login." />
  <sms address="JD-IDFCFB" date="1798175000000" body="INR 1,200.00 spent on your card xx8821 at BLINKIT on 26-Dec-26." />
</smses>`;
    const records = parseSmsBackupXml(xml);
    expect(records.length).toBe(3);
    expect(records[0].body).toContain("DOMINO'S");

    const preview = buildSmsImportPreview({
      records,
      userCards: [goldx, power],
      existingTransactions: [],
      categories: data.categories,
      searchIndex,
      todayYmd: '2026-12-29',
    });
    expect(preview.totalScanned).toBe(3);
    expect(preview.skippedOtp).toBe(1);
    expect(preview.candidates.length).toBe(2);

    expect(preview.candidates[0].amountPaise).toBe(45000);
    expect(preview.candidates[0].matchedCardId).toBe('goldx');
    expect(preview.candidates[0].categoryId).toBe('dining');
    expect(preview.candidates[0].selected).toBe(true);

    expect(preview.candidates[1].amountPaise).toBe(120000);
    expect(preview.candidates[1].matchedCardId).toBe('power');
    expect(preview.candidates[1].categoryId).toBe('groceries');
  });

  it('deduplicates against already-logged transactions and repeated messages in the same batch', () => {
    const existing: Transaction[] = [
      {
        id: 'tx_1',
        cardId: 'power',
        type: 'spend',
        amount: 120000,
        date: '2026-12-26',
        merchant: 'Blinkit',
        categoryId: 'groceries',
        note: '',
        channel: 'online',
        rewardEstimate: 6000,
        bestCardId: 'power',
        bestReward: 6000,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ];

    const bulk = `INR 1,200.00 spent on your card xx8821 at BLINKIT on 26-Dec-26.

INR 500 spent on card ending 4417 at ZOMATO on 27-Dec-26.

INR 500 spent on card ending 4417 at ZOMATO on 27-Dec-26.`;

    const records = splitBulkBankMessages(bulk);
    expect(records.length).toBe(3);

    const preview = buildSmsImportPreview({
      records,
      userCards: [goldx, power],
      existingTransactions: existing,
      categories: data.categories,
      searchIndex,
      todayYmd: '2026-12-29',
    });

    expect(preview.candidates.length).toBe(3);
    expect(preview.duplicatesCount).toBe(2);
    expect(preview.candidates[0].isDuplicate).toBe(true);
    expect(preview.candidates[0].selected).toBe(false);
    expect(preview.candidates[1].isDuplicate).toBe(false);
    expect(preview.candidates[1].selected).toBe(true);
    expect(preview.candidates[2].isDuplicate).toBe(true);
    expect(preview.candidates[2].selected).toBe(false);
  });
});
