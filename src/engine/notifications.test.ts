import { describe, expect, it } from 'vitest';
import cardsJson from '../../public/data/cards.json';
import { createUserCardFromCatalog } from './cardsModel';
import { buildAppAlerts } from './notifications';
import type { CardsData, Transaction } from './types';

const data = cardsJson as CardsData;

describe('In-app notifications engine', () => {
  it('generates bill due, high utilisation, SMS duplicate, and backup reminders sorted by urgency', () => {
    const power = createUserCardFromCatalog(data.cards.find((c) => c.id === 'power')!, {
      id: 'power',
      last4: '8821',
      billingDay: 15,
      dueDay: 2,
      limitPaise: 1000000, // ₹10,000 limit
    });
    const tx: Transaction = {
      id: 'tx_1',
      cardId: 'power',
      type: 'spend',
      amount: 800000, // ₹8,000 -> 80% utilisation
      date: '2026-12-20',
      merchant: 'Electronics',
      categoryId: 'shopping',
      note: '',
      channel: 'online',
      rewardEstimate: 1000,
      bestCardId: 'power',
      bestReward: 1000,
      createdAt: 1000,
      updatedAt: 1000,
    };

    const alerts = buildAppAlerts({
      runtimeData: data,
      userCards: [power],
      transactions: [tx],
      capAdjustments: [],
      possibleDuplicatesCount: 2,
      todayYmd: '2026-12-30',
      nowMs: Date.UTC(2026, 11, 30),
    });

    expect(alerts.some((a) => a.title.includes('bill due'))).toBe(true);
    expect(alerts.some((a) => a.title.includes('High limit use'))).toBe(true);
    expect(alerts.some((a) => a.title.includes('possible SMS duplicates'))).toBe(true);
    expect(alerts.some((a) => a.title.includes('Back up'))).toBe(true);
    // High severity must sort before low severity
    expect(alerts[0].severity).toBe('high');
  });
});
