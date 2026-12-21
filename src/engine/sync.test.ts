import { afterEach, describe, expect, it } from 'vitest';
import { buildBackupPayload, type CardPickBackupPayload } from './backup';
import {
  DriveAuthError,
  DriveNetworkError,
  InMemoryDriveClient,
} from './driveClient';
import {
  GOOGLE_SCOPES,
  isRegisteredGoogleOrigin,
  REGISTERED_GOOGLE_ORIGINS,
} from './googleAuth';
import {
  makePreSyncSnapshot,
  mergeSyncPayloads,
  PRE_SYNC_SNAPSHOT_TTL_MS,
} from './sync';
import {
  inspectRemoteBackup,
  parseRemoteDriveContent,
  pullAndMergeBackup,
  pushBackupWithRetry,
  serializePayloadForDrive,
  SyncPassphraseError,
} from './syncOrchestrator';
import type { Transaction, UserCard } from './types';
import {
  clearPreSyncSnapshot,
  deleteTransaction,
  deleteUserCardPermanent,
  loadDbSnapshot,
  loadPreSyncSnapshot,
  putTransaction,
  putUserCard,
  resetMemoryDbForTests,
  saveInitialMigration,
  savePreSyncSnapshot,
} from '../state/db';
import { getDefaultState } from '../state/storage';

function makeCard(
  id: string,
  nickname: string,
  createdAt: number,
  updatedAt: number = createdAt
): UserCard {
  return {
    id,
    catalogId: null,
    nickname,
    short: nickname.slice(0, 6),
    issuer: 'Test Bank',
    network: 'Visa',
    form: 'physical',
    theme: { from: '#111111', to: '#222222', accent: '#c6f432' },
    limit: 10000000,
    annualFee: 0,
    supports: ['online', 'swipe'],
    active: true,
    createdAt,
    updatedAt,
  };
}

function makeTx(
  id: string,
  cardId: string,
  merchant: string,
  amountPaise: number,
  createdAt: number,
  updatedAt: number = createdAt
): Transaction {
  return {
    id,
    cardId,
    type: 'spend',
    amount: amountPaise,
    date: '2026-12-20',
    merchant,
    categoryId: 'groceries',
    note: '',
    channel: 'online',
    rewardEstimate: Math.round(amountPaise * 0.05),
    bestCardId: cardId,
    bestReward: Math.round(amountPaise * 0.05),
    createdAt,
    updatedAt,
  };
}

function makePayload(
  deviceId: string,
  partial: Partial<CardPickBackupPayload> = {}
): CardPickBackupPayload {
  const settings = getDefaultState([]);
  return {
    schema_version: 2,
    exportedAt: partial.updatedAt ?? 1000,
    updatedAt: partial.updatedAt ?? 1000,
    deviceId,
    cards: partial.cards ?? [],
    transactions: partial.transactions ?? [],
    capAdjustments: partial.capAdjustments ?? [],
    tombstones: partial.tombstones ?? [],
    settings: partial.settings ?? settings,
  };
}

describe('Phase E Part 1: CRDT Merge, Encryption & In-Memory Drive Sync Acceptance', () => {
  afterEach(() => {
    resetMemoryDbForTests();
  });

  it('merges by record id with newest updatedAt winning across concurrent edits on two devices', () => {
    const local = makePayload('dev-a', {
      updatedAt: 2000,
      cards: [
        makeCard('c1', 'Alpha Old', 1000, 1500),
        makeCard('c2', 'Beta Local', 1000, 2200),
      ],
      transactions: [makeTx('tx1', 'c1', 'Blinkit', 45000, 1000, 1000)],
      settings: {
        pins: [{ label: 'Blinkit', categoryId: 'groceries', defaultChannel: 'online' }],
        customAliases: { sabzi: 'groceries' },
      },
    });

    const remote = makePayload('dev-b', {
      updatedAt: 2500,
      cards: [
        makeCard('c1', 'Alpha Renamed', 1000, 2500),
        makeCard('c3', 'Gamma Remote', 1800, 1800),
      ],
      transactions: [makeTx('tx2', 'c3', 'Zomato', 82000, 1900, 1900)],
      settings: {
        pins: [{ label: 'Zomato', categoryId: 'food_delivery', defaultChannel: 'online' }],
        customAliases: { chai: 'dining' },
      },
    });

    const { merged, changed } = mergeSyncPayloads(local, remote);
    expect(changed).toBe(true);
    expect(merged.cards.map((c) => `${c.id}:${c.nickname}`)).toEqual([
      'c1:Alpha Renamed',
      'c2:Beta Local',
      'c3:Gamma Remote',
    ]);
    expect(merged.transactions.map((t) => t.id)).toEqual(['tx1', 'tx2']);
    expect(merged.settings.pins).toHaveLength(2);
    expect(merged.settings.customAliases).toEqual({
      chai: 'dining',
      sabzi: 'groceries',
    });
  });

  it('lets tombstones beat older or equal edits, while newer edits resurrect cleanly', () => {
    const local = makePayload('dev-a', {
      cards: [
        makeCard('c_deleted', 'Should Stay Deleted', 1000, 2000),
        makeCard('c_equal_del', 'Equal Timestamp Delete', 1000, 3000),
        makeCard('c_resurrected', 'Restored Newer', 1000, 4500),
      ],
      tombstones: [],
    });

    const remote = makePayload('dev-b', {
      cards: [],
      tombstones: [
        { id: 'c_deleted', type: 'card', deletedAt: 2500 },
        { id: 'c_equal_del', type: 'card', deletedAt: 3000 },
        { id: 'c_resurrected', type: 'card', deletedAt: 3500 },
      ],
    });

    const { merged } = mergeSyncPayloads(local, remote);
    expect(merged.cards.map((c) => c.id)).toEqual(['c_resurrected']);
    expect((merged.tombstones ?? []).map((tb) => tb.id)).toEqual(['c_deleted', 'c_equal_del']);
  });

  it('deduplicates identical IDs across both devices and is strictly idempotent when merged twice', () => {
    const sharedCard = makeCard('c1', 'Same Card', 1000, 2000);
    const sharedTx = makeTx('t1', 'c1', 'Amazon', 150000, 1500, 2000);

    const a = makePayload('dev-a', {
      cards: [sharedCard, makeCard('c2', 'A Card', 1100, 1100)],
      transactions: [sharedTx],
      settings: {
        pins: [{ label: 'Amazon', categoryId: 'shopping', defaultChannel: 'online' }],
        customAliases: { kindle: 'shopping' },
      },
    });
    const b = makePayload('dev-b', {
      cards: [{ ...sharedCard }, makeCard('c3', 'B Card', 1200, 1200)],
      transactions: [{ ...sharedTx }],
      settings: {
        pins: [{ label: 'Amazon', categoryId: 'shopping', defaultChannel: 'online' }],
        customAliases: { kindle: 'shopping' },
      },
    });

    const first = mergeSyncPayloads(a, b);
    expect(first.merged.cards).toHaveLength(3);
    expect(first.merged.transactions).toHaveLength(1);
    expect(first.merged.settings.pins).toHaveLength(1);

    const second = mergeSyncPayloads(first.merged, b);
    expect(second.changed).toBe(false);
    expect(second.merged.cards).toEqual(first.merged.cards);
    expect(second.merged.transactions).toEqual(first.merged.transactions);
    expect(second.merged.tombstones).toEqual(first.merged.tombstones);

    const reverse = mergeSyncPayloads(b, a);
    expect(reverse.merged.cards).toEqual(first.merged.cards);
    expect(reverse.merged.transactions).toEqual(first.merged.transactions);
  });

  it('supports encrypted backup round trip and refuses wrong passphrase without mutating local data', async () => {
    const payload = makePayload('dev-a', {
      cards: [makeCard('c1', 'Secret Card', 1000, 1000)],
      transactions: [makeTx('t1', 'c1', 'Hidden Shop', 9900, 1200, 1200)],
    });

    const drive = new InMemoryDriveClient();
    const cipherText = await serializePayloadForDrive(payload, 'correct-horse-battery');
    await drive.createFile('cardpick-backup.json', cipherText);

    // Inspecting raw content shows ciphertext, not plain card nicknames
    const raw = drive.getRawBackupContent() ?? '';
    expect(raw).not.toContain('Secret Card');
    expect(raw).toContain('"encrypted":true');

    // Wrong passphrase throws SyncPassphraseError cleanly
    await expect(parseRemoteDriveContent(raw, 'wrong-passphrase')).rejects.toBeInstanceOf(
      SyncPassphraseError
    );

    // Missing passphrase throws PASSPHRASE_REQUIRED
    await expect(parseRemoteDriveContent(raw)).rejects.toMatchObject({
      code: 'PASSPHRASE_REQUIRED',
    });

    // Local data on Device B remains untouched when pull fails on wrong passphrase
    const deviceBLocal = makePayload('dev-b', {
      cards: [makeCard('local_only', 'Local Stays', 500, 500)],
    });
    let touchedLocal = false;
    await expect(
      pullAndMergeBackup(drive, deviceBLocal, {
        passphrase: 'wrong',
        onBeforeMutateLocal: async () => {
          touchedLocal = true;
        },
      })
    ).rejects.toBeInstanceOf(SyncPassphraseError);
    expect(touchedLocal).toBe(false);

    // Correct passphrase decrypts and restores full payload
    const inspected = await inspectRemoteBackup(drive, 'correct-horse-battery');
    expect(inspected?.wasEncrypted).toBe(true);
    expect(inspected?.payload.cards[0].nickname).toBe('Secret Card');
    expect(inspected?.payload.transactions[0].merchant).toBe('Hidden Shop');
  });

  it('Acceptance: Device A creates card & transaction -> fresh Device B receives both -> edits merge -> delete propagates -> sign out & Delete Drive work', async () => {
    const drive = new InMemoryDriveClient();
    const settingsA = { ...getDefaultState([]), onboardingDone: true };

    // 1. Device A adds card & transaction and syncs
    const cardA = makeCard('c_gold', 'My GoldX', 1000, 1000);
    const txA = makeTx('tx_blinkit', 'c_gold', 'Blinkit', 54000, 1100, 1100);
    const payloadA = buildBackupPayload({
      cards: [cardA],
      transactions: [txA],
      capAdjustments: [],
      tombstones: [],
      deviceId: 'device-a',
      settings: settingsA,
    });
    const resA1 = await pullAndMergeBackup(drive, payloadA);
    expect(resA1.localChanged).toBe(false);
    expect(drive.getFileCount()).toBe(1);

    // 2. Fresh Device B pulls from Drive and receives both
    const emptyB = makePayload('device-b', { updatedAt: 500 });
    const resB1 = await pullAndMergeBackup(drive, emptyB);
    expect(resB1.localChanged).toBe(true);
    expect(resB1.finalPayload.cards.map((c) => c.id)).toEqual(['c_gold']);
    expect(resB1.finalPayload.transactions.map((t) => t.id)).toEqual(['tx_blinkit']);

    // 3. Device A edits card nickname, Device B independently adds card c_power, both sync
    const editedA = makePayload('device-a', {
      updatedAt: 3000,
      cards: [makeCard('c_gold', 'GoldX Updated on A', 1000, 3000)],
      transactions: [txA],
    });
    await pushBackupWithRetry(drive, editedA, {
      knownFileId: resA1.meta.id,
      knownModifiedTime: resA1.meta.modifiedTime,
    });

    const cardB = makeCard('c_power', 'Power+ Added on B', 3200, 3200);
    const editedB = makePayload('device-b', {
      updatedAt: 3200,
      cards: [cardA, cardB],
      transactions: [txA],
    });
    const resB2 = await pullAndMergeBackup(drive, editedB, {
      knownModifiedTime: resB1.meta.modifiedTime,
    });
    expect(resB2.finalPayload.cards.map((c) => `${c.id}:${c.nickname}`)).toEqual([
      'c_gold:GoldX Updated on A',
      'c_power:Power+ Added on B',
    ]);

    // 4. Device A deletes transaction tx_blinkit -> tombstone propagates to Device B
    const deletedOnA = makePayload('device-a', {
      updatedAt: 4000,
      cards: [makeCard('c_gold', 'GoldX Updated on A', 1000, 3000)],
      transactions: [],
      tombstones: [{ id: 'tx_blinkit', type: 'transaction', deletedAt: 4000 }],
    });
    await pullAndMergeBackup(drive, deletedOnA);

    const resB3 = await pullAndMergeBackup(drive, resB2.finalPayload);
    expect(resB3.localChanged).toBe(true);
    expect(resB3.finalPayload.transactions).toEqual([]);
    expect(resB3.finalPayload.tombstones).toEqual([
      { id: 'tx_blinkit', type: 'transaction', deletedAt: 4000 },
    ]);

    // 5. Offline Drive leaves local state intact and throws DriveNetworkError
    drive.offline = true;
    await expect(pullAndMergeBackup(drive, resB3.finalPayload)).rejects.toBeInstanceOf(
      DriveNetworkError
    );
    drive.offline = false;

    // 6. Auth expired throws DriveAuthError cleanly
    drive.authExpired = true;
    await expect(pullAndMergeBackup(drive, resB3.finalPayload)).rejects.toBeInstanceOf(
      DriveAuthError
    );
    drive.authExpired = false;

    // 7. Delete my Drive backup removes cardpick-backup.json while keeping local cards
    const foundMeta = await drive.findBackupFile();
    expect(foundMeta).not.toBeNull();
    await drive.deleteFile(foundMeta!.id);
    expect(drive.getFileCount()).toBe(0);
    expect(resB3.finalPayload.cards).toHaveLength(2);
  });

  it('retries push up to 3 times when remote modifiedTime advances concurrently mid-push', async () => {
    const drive = new InMemoryDriveClient();
    const init = await drive.createFile(
      'cardpick-backup.json',
      JSON.stringify(
        makePayload('dev-a', {
          updatedAt: 1000,
          cards: [makeCard('c1', 'Initial', 1000, 1000)],
        })
      )
    );

    // Simulate another device writing between pushBackupWithRetry's read and pre-write modifiedTime check
    const origRead = drive.readFile.bind(drive);
    let racedOnce = false;
    drive.readFile = async (fileId: string) => {
      const res = await origRead(fileId);
      if (!racedOnce) {
        racedOnce = true;
        await drive.updateFile(
          fileId,
          JSON.stringify(
            makePayload('dev-c', {
              updatedAt: 1500,
              cards: [
                makeCard('c1', 'Initial', 1000, 1000),
                makeCard('c3', 'Raced C', 1500, 1500),
              ],
            })
          )
        );
      }
      return res;
    };

    const devBPayload = makePayload('dev-b', {
      updatedAt: 2000,
      cards: [makeCard('c1', 'Initial', 1000, 1000), makeCard('c2', 'Added B', 2000, 2000)],
    });
    const pushed = await pushBackupWithRetry(drive, devBPayload, {
      knownFileId: init.id,
      knownModifiedTime: 'stale-time',
    });
    expect(pushed.hadConflict).toBe(true);
    expect(pushed.mergedPayload.cards.map((c) => c.id).sort()).toEqual(['c1', 'c2', 'c3']);
  });

  it('DB tombstones and 24h pre-sync snapshot behave accurately', async () => {
    const card = makeCard('c_db', 'DB Card', 1000, 1000);
    const tx = makeTx('tx_db', 'c_db', 'Swiggy', 30000, 1200, 1200);
    await saveInitialMigration([card], [], [tx]);

    await deleteTransaction('tx_db', 5000);
    let snap = await loadDbSnapshot();
    expect(snap.transactions).toHaveLength(0);
    expect(snap.tombstones).toEqual([{ id: 'tx_db', type: 'transaction', deletedAt: 5000 }]);

    // Re-putting a record clears its tombstone
    await putTransaction(makeTx('tx_db', 'c_db', 'Swiggy Again', 31000, 1200, 6000));
    snap = await loadDbSnapshot();
    expect(snap.transactions).toHaveLength(1);
    expect(snap.tombstones).toHaveLength(0);

    // Deleting a card permanently creates tombstones for both the card and its transactions
    await putUserCard(makeCard('c_del', 'To Delete', 1000, 1000));
    await putTransaction(makeTx('tx_under_card', 'c_del', 'Petrol', 50000, 1100, 1100));
    const deletedCount = await deleteUserCardPermanent('c_del', 7000);
    expect(deletedCount).toBe(1);
    snap = await loadDbSnapshot();
    expect(snap.tombstones.map((t) => `${t.type}:${t.id}`).sort()).toEqual([
      'card:c_del',
      'transaction:tx_under_card',
    ]);

    // Pre-sync snapshot available within 24h, expired after 24h
    const preSnap = makePreSyncSnapshot([card], [tx], [], [], 1_000_000);
    await savePreSyncSnapshot(preSnap);
    expect(await loadPreSyncSnapshot(1_000_000 + 60_000)).not.toBeNull();
    expect(await loadPreSyncSnapshot(1_000_000 + PRE_SYNC_SNAPSHOT_TTL_MS + 1)).toBeNull();
    await clearPreSyncSnapshot();
  });

  it('enforces exact Google OAuth scopes and registered origin restrictions', () => {
    expect(GOOGLE_SCOPES).toBe('openid email https://www.googleapis.com/auth/drive.appdata');
    expect(REGISTERED_GOOGLE_ORIGINS).toEqual([
      'https://personalcardpick.vercel.app',
      'http://localhost',
      'http://localhost:5173',
    ]);
    expect(isRegisteredGoogleOrigin('https://personalcardpick.vercel.app')).toBe(true);
    expect(isRegisteredGoogleOrigin('http://localhost')).toBe(true);
    expect(isRegisteredGoogleOrigin('http://localhost:5173')).toBe(true);
    expect(isRegisteredGoogleOrigin('https://cardpick-git-phase-e.vercel.app')).toBe(false);
    expect(isRegisteredGoogleOrigin('http://127.0.0.1:4173')).toBe(false);
  });
});
