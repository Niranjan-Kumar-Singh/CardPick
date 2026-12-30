import { useRef, useState } from 'preact/hooks';
import { buildSmsFingerprint } from '../engine/analytics';
import { maskLast4 } from '../engine/cardsModel';
import { formatPaise } from '../engine/format';
import { computeTransactionRewardEstimates } from '../engine/ledger';
import type { SearchIndex } from '../engine/search';
import {
  buildSmsImportPreview,
  parseSmsBackupXml,
  splitBulkBankMessages,
  type SmsBatchCandidate,
  type SmsBatchSummary,
} from '../engine/smsBatch';
import type {
  CapAdjustmentEntry,
  CardsData,
  Transaction,
  UserCard,
} from '../engine/types';
import { BottomSheet } from './BottomSheet';

interface CardPickNativeBridge {
  isAvailable?: () => boolean;
  getAppVersion?: () => string;
  hasSmsPermission?: () => boolean;
  requestSmsPermission?: () => void;
  scanPastSms?: (limit: number) => string;
  consumePendingSms?: () => string;
  openExternal?: (url: string) => void;
  saveFile?: (name: string, mime: string, content: string) => string;
  clearWebCache?: () => void;
  supportsNativeGoogleAuth?: () => boolean;
  autoSaveAppBackup?: (jsonContent: string) => string;
  getAppBackupInfo?: () => string;
  shareBackupToDrive?: (filename: string, jsonContent: string) => string;
  getAndroidGoogleClientId?: () => string;
  setAndroidGoogleClientId?: (clientId: string) => void;
  startNativeGoogleSignIn?: (clientId: string) => string;
  hasNotificationPermission?: () => boolean;
  requestNotificationPermission?: () => void;
  showNotification?: (title: string, body: string) => boolean;
  hasNativeRefreshToken?: () => boolean;
  refreshNativeGoogleToken?: () => string;
  clearNativeGoogleSession?: () => void;
  hasNotificationListenerAccess?: () => boolean;
  openNotificationListenerSettings?: () => void;
}

declare global {
  interface Window {
    CardPickNative?: CardPickNativeBridge;
  }
}

interface SmsImportSheetProps {
  open: boolean;
  runtimeData: CardsData;
  enabledCardIds: Set<string>;
  userCards: UserCard[];
  existingTransactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  searchIndex: SearchIndex | null;
  customAliases?: Record<string, string>;
  onImportTransactions: (txs: Transaction[]) => void;
  onClose: () => void;
}

export function SmsImportSheet({
  open,
  runtimeData,
  enabledCardIds,
  userCards,
  existingTransactions,
  capAdjustments,
  searchIndex,
  customAliases,
  onImportTransactions,
  onClose,
}: SmsImportSheetProps) {
  const [mode, setMode] = useState<'paste' | 'file'>('file');
  const [pasteText, setPasteText] = useState('');
  const [summary, setSummary] = useState<SmsBatchSummary | null>(null);
  const [candidates, setCandidates] = useState<SmsBatchCandidate[]>([]);
  const [autoImportMatched, setAutoImportMatched] = useState(true);
  const [bulkCardId, setBulkCardId] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const activeCards = userCards.filter((c) => !c.archivedAt);
  const nativeBridge =
    typeof window !== 'undefined' && window.CardPickNative?.isAvailable?.()
      ? window.CardPickNative
      : null;

  const commitTransactions = (items: SmsBatchCandidate[]): number => {
    const valid = items.filter((c) => c.matchedCardId);
    if (valid.length === 0) return 0;
    const now = Date.now();
    const txs: Transaction[] = valid.map((c, idx) => {
      const cardId = c.matchedCardId!;
      const est = computeTransactionRewardEstimates({
        runtimeData,
        enabledCardIds,
        userCards,
        existingTransactions: [...existingTransactions],
        capAdjustments,
        cardId,
        type: c.type,
        amountPaise: c.amountPaise,
        dateYmd: c.dateYmd,
        merchant: c.merchant,
        categoryId: c.categoryId,
        channel: c.channel,
      });
      return {
        id: `tx_sms_${now.toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        cardId,
        type: c.type,
        amount: c.amountPaise,
        date: c.dateYmd,
        merchant: c.merchant,
        categoryId: c.categoryId,
        note: 'Imported from SMS',
        channel: c.channel,
        rewardEstimate: est.rewardEstimate,
        bestCardId: est.bestCardId,
        bestReward: est.bestReward,
        source: 'sms',
        txTime: c.txTime,
        smsFingerprint: buildSmsFingerprint({
          cardId,
          type: c.type,
          amountPaise: c.amountPaise,
          dateYmd: c.dateYmd,
          txTime: c.txTime,
          merchant: c.merchant,
        }),
        createdAt: now + idx,
        updatedAt: now + idx,
      };
    });
    onImportTransactions(txs);
    return txs.length;
  };

  const handleNativeInboxScan = () => {
    if (!nativeBridge) return;
    setErrorMsg(null);
    setStatusMsg(null);
    if (!nativeBridge.hasSmsPermission?.()) {
      nativeBridge.requestSmsPermission?.();
      setStatusMsg('Grant SMS permission when prompted, then tap Scan phone inbox again.');
      return;
    }
    try {
      const pendingJson = nativeBridge.consumePendingSms?.() ?? '[]';
      const pendingParsed = JSON.parse(pendingJson) as Array<{ body?: string; dateMs?: number }>;
      const rawJson = nativeBridge.scanPastSms?.(1000) ?? '[]';
      const parsed = JSON.parse(rawJson) as Array<{ body?: string; dateMs?: number }>;
      const seenKeys = new Set<string>();
      const combined = [...pendingParsed, ...parsed].filter((r) => {
        if (typeof r.body !== 'string' || !r.body.trim()) return false;
        const k = `${r.dateMs ?? 0}|${r.body.trim()}`;
        if (seenKeys.has(k)) return false;
        seenKeys.add(k);
        return true;
      });
      const records = combined.map((r) => {
        let dateYmd: string | undefined;
        if (typeof r.dateMs === 'number' && Number.isFinite(r.dateMs) && r.dateMs > 0) {
          const ist = new Date(r.dateMs + 5.5 * 3600 * 1000);
          dateYmd = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`;
        }
        return { body: r.body!, dateYmd, dateMs: typeof r.dateMs === 'number' ? r.dateMs : undefined };
      });
      runPreview(records);
    } catch {
      setErrorMsg('Could not scan Android SMS inbox.');
    }
  };

  const runPreview = (records: ReturnType<typeof parseSmsBackupXml>) => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (records.length === 0) {
      setSummary(null);
      setCandidates([]);
      setErrorMsg('No SMS messages found. Check the file or pasted text.');
      return;
    }
    const res = buildSmsImportPreview({
      records,
      userCards: activeCards,
      existingTransactions,
      categories: runtimeData.categories,
      searchIndex,
      customAliases,
    });
    if (res.candidates.length === 0) {
      setSummary(res);
      setCandidates([]);
      setStatusMsg(
        `Scanned ${res.totalScanned} messages — skipped ${res.skippedOtp} OTPs and ${res.skippedNonSpend + res.skippedNoAmount} non-spend alerts. No new card spends found.`
      );
      return;
    }

    if (autoImportMatched && res.matchedNewCount > 0) {
      const autoList = res.candidates.filter((c) => !c.isDuplicate && Boolean(c.matchedCardId));
      const addedCount = commitTransactions(autoList);
      const remaining = res.candidates.filter((c) => !(!c.isDuplicate && Boolean(c.matchedCardId)));
      setSummary({
        ...res,
        matchedNewCount: 0,
        candidates: remaining,
      });
      setCandidates(remaining);
      setPasteText('');
      const unmatchedLeft = remaining.filter((c) => !c.isDuplicate && !c.matchedCardId).length;
      setStatusMsg(
        unmatchedLeft > 0
          ? `Auto-imported ${addedCount} matched ${addedCount === 1 ? 'transaction' : 'transactions'}. ${unmatchedLeft} unmatched left below — assign a card in bulk or individually.`
          : `Auto-imported all ${addedCount} matched ${addedCount === 1 ? 'transaction' : 'transactions'}!`
      );
      return;
    }

    setSummary(res);
    setCandidates(res.candidates);
  };

  const handleScanPaste = () => {
    const records = splitBulkBankMessages(pasteText);
    runPreview(records);
  };

  const handleFileChange = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const lower = file.name.toLowerCase();
      const records =
        lower.endsWith('.xml') || text.trimStart().startsWith('<?xml') || text.includes('<sms ')
          ? parseSmsBackupXml(text)
          : splitBulkBankMessages(text);
      runPreview(records);
    } catch {
      setErrorMsg('Could not read that file. Choose an .xml or .txt export.');
    }
  };

  const toggleSelect = (key: string) => {
    setCandidates((prev) =>
      prev.map((c) => (c.key === key ? { ...c, selected: !c.selected } : c))
    );
  };

  const changeCard = (key: string, cardId: string) => {
    setCandidates((prev) =>
      prev.map((c) =>
        c.key === key
          ? {
              ...c,
              matchedCardId: cardId || undefined,
              selected: Boolean(cardId) && !c.isDuplicate,
            }
          : c
      )
    );
  };

  const selectableItems = candidates.filter((c) => Boolean(c.matchedCardId));
  const selectedItems = candidates.filter((c) => c.selected && c.matchedCardId);
  const allSelectableChecked =
    selectableItems.length > 0 && selectableItems.every((c) => c.selected);
  const unmatchedCount = candidates.filter((c) => !c.matchedCardId && !c.isDuplicate).length;

  const handleToggleSelectAll = () => {
    const nextVal = !allSelectableChecked;
    setCandidates((prev) =>
      prev.map((c) => (c.matchedCardId ? { ...c, selected: nextVal } : c))
    );
  };

  const handleApplyCardToUnmatched = () => {
    if (!bulkCardId) return;
    setCandidates((prev) =>
      prev.map((c) =>
        !c.matchedCardId && !c.isDuplicate
          ? {
              ...c,
              matchedCardId: bulkCardId,
              matchReason: 'manual',
              selected: true,
            }
          : c
      )
    );
    setBulkCardId('');
  };

  const handleImportSelected = () => {
    if (selectedItems.length === 0) return;
    const count = commitTransactions(selectedItems);
    setSummary(null);
    setCandidates([]);
    setPasteText('');
    setStatusMsg(`Imported ${count} ${count === 1 ? 'transaction' : 'transactions'}.`);
  };

  return (
    <BottomSheet open={open} title="Import bank SMS" onClose={onClose}>
      <div class="form-stack">
        <p class="field-helper" style={{ margin: 0 }}>
          Scanned <strong>100% on your phone</strong>. OTPs, promos, and duplicates are skipped
          automatically. Raw messages are never saved or uploaded.
        </p>

        <label class="sync-check-row" style={{ gap: '8px' }}>
          <input
            type="checkbox"
            checked={autoImportMatched}
            onChange={(e) => setAutoImportMatched(e.currentTarget.checked)}
          />
          <span class="field-helper" style={{ margin: 0 }}>
            <strong>Auto-import matched transactions</strong> (by last 4 digits or bank name)
          </span>
        </label>

        {nativeBridge && (
          <div class="form-section-card">
            <h3 class="form-section-title">Android Companion Mode (Auto-Read SMS &amp; Notifications)</h3>
            <p class="field-helper" style={{ margin: 0 }}>
              Automatically detects bank card spends from <strong>SMS &amp; bank app notifications</strong>{' '}
              (Google Messages, HDFC, ICICI, Axis, IDFC, SBI). Filtered 100% locally — OTPs and promos are skipped.
            </p>
            <div class="sync-actions-grid">
              <button type="button" class="btn btn--primary btn--compact" onClick={handleNativeInboxScan}>
                Scan phone SMS inbox
              </button>
              {nativeBridge.openNotificationListenerSettings && (
                <button
                  type="button"
                  class="btn btn--surface btn--compact"
                  onClick={() => nativeBridge.openNotificationListenerSettings?.()}
                >
                  {nativeBridge.hasNotificationListenerAccess?.()
                    ? 'Notification reader: On'
                    : 'Enable notification reading'}
                </button>
              )}
            </div>
          </div>
        )}

        <div
          class="segmented"
          role="tablist"
          aria-label="SMS import method"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', width: '100%' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'file'}
            class={`segmented__btn ${mode === 'file' ? 'is-active' : ''}`}
            onClick={() => setMode('file')}
          >
            First-time XML scan
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'paste'}
            class={`segmented__btn ${mode === 'paste' ? 'is-active' : ''}`}
            onClick={() => setMode('paste')}
          >
            Paste messages
          </button>
        </div>

        {mode === 'file' ? (
          <div class="form-section-card">
            <h3 class="form-section-title">Scan all past bank SMS (Google Messages workaround)</h3>
            <ol class="sync-guidance-list" style={{ margin: 0, fontSize: '0.8125rem' }}>
              <li>Install free <strong>SMS Backup &amp; Restore</strong> on Android (just once).</li>
              <li>Export your SMS messages to an <code>.xml</code> file on your phone.</li>
              <li>Choose that <code>.xml</code> file below — CardPick matches every card by its <strong>last 4 digits</strong>.</li>
            </ol>
            <input
              ref={fileRef}
              type="file"
              accept=".xml,.txt,.csv,text/xml,application/xml,text/plain"
              class="sr-only"
              aria-label="Choose SMS Backup XML or text file"
              onChange={(e) => void handleFileChange(e)}
            />
            <button
              type="button"
              class="btn btn--primary"
              onClick={() => fileRef.current?.click()}
            >
              Choose SMS backup file (.xml / .txt)
            </button>
            <p class="field-helper" style={{ margin: 0 }}>
              Tip: set the <strong>last 4 digits</strong> on each card in My cards first for
              automatic matching. Only real spend and refund alerts are imported.
            </p>
          </div>
        ) : (
          <div class="form-section-card">
            <label class="field-label" for="sms-bulk-paste">
              Paste 1 or many bank SMS alerts
            </label>
            <textarea
              id="sms-bulk-paste"
              rows={5}
              class="text-input hint-input"
              placeholder={'Paste one or more alerts (blank line between each):\nRs.450 spent on Card ending 4417 at DOMINO\'S on 25-Dec-26.'}
              value={pasteText}
              onInput={(e) => setPasteText(e.currentTarget.value)}
            />
            <button
              type="button"
              class="btn btn--primary"
              disabled={!pasteText.trim()}
              onClick={handleScanPaste}
            >
              Scan messages
            </button>
          </div>
        )}

        {errorMsg && (
          <p class="util-warning util-warning--strong" role="alert">
            {errorMsg}
          </p>
        )}
        {statusMsg && (
          <div class="callout callout--perk" role="status">
            <span>{statusMsg}</span>
          </div>
        )}

        {summary && candidates.length > 0 && (
          <div class="form-stack">
            <div class="callout callout--info" role="status">
              <span>
                Scanned {summary.totalScanned} · Found {candidates.length} card{' '}
                {candidates.length === 1 ? 'alert' : 'alerts'} · Skipped {summary.skippedOtp} OTPs ·{' '}
                {summary.duplicatesCount} already logged
              </span>
            </div>

            <div class="onboarding-step2-head" style={{ gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                class="btn btn--surface btn--compact"
                disabled={selectableItems.length === 0}
                onClick={handleToggleSelectAll}
              >
                {allSelectableChecked ? 'Clear all' : `Select all (${selectableItems.length})`}
              </button>
              {unmatchedCount > 0 && activeCards.length > 0 && (
                <div style={{ display: 'flex', gap: '6px', flex: 1, minWidth: '180px' }}>
                  <select
                    class="text-input"
                    aria-label="Apply one card to all unmatched SMS"
                    value={bulkCardId}
                    onChange={(e) => setBulkCardId(e.currentTarget.value)}
                  >
                    <option value="">Assign unmatched ({unmatchedCount})...</option>
                    {activeCards.map((card) => (
                      <option key={card.id} value={card.id}>
                        {card.short}
                        {card.last4 ? ` ${maskLast4(card.last4)}` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    class="btn btn--surface btn--compact"
                    disabled={!bulkCardId}
                    onClick={handleApplyCardToUnmatched}
                  >
                    Apply
                  </button>
                </div>
              )}
            </div>

            <div class="form-stack" style={{ maxHeight: '280px', overflowY: 'auto' }}>
              {candidates.map((c) => (
                <div key={c.key} class="override-card" style={{ gap: '8px' }}>
                  <div class="onboarding-step2-head">
                    <label class="sync-check-row" style={{ gap: '8px', flex: 1 }}>
                      <input
                        type="checkbox"
                        checked={c.selected}
                        disabled={!c.matchedCardId}
                        onChange={() => toggleSelect(c.key)}
                      />
                      <span class="tabular">
                        <strong>{formatPaise(c.amountPaise)}</strong> · {c.merchant}
                      </span>
                    </label>
                    <span class="sync-chip sync-chip--muted tabular">
                      {c.dateYmd}
                    </span>
                  </div>

                  <div class="field-grid-2" style={{ alignItems: 'center' }}>
                    <select
                      class="text-input"
                      aria-label={`Card for ${c.merchant}`}
                      value={c.matchedCardId ?? ''}
                      onChange={(e) => changeCard(c.key, e.currentTarget.value)}
                    >
                      <option value="">
                        {c.last4 ? `No card ends in ${c.last4}` : 'Pick a card...'}
                      </option>
                      {activeCards.map((card) => (
                        <option key={card.id} value={card.id}>
                          {card.short}
                          {card.last4 ? ` ${maskLast4(card.last4)}` : ''}
                        </option>
                      ))}
                    </select>
                    <span class="field-helper" style={{ margin: 0 }}>
                      {c.isDuplicate
                        ? 'Already logged (skipped)'
                        : `${c.type === 'refund' ? 'Refund · ' : ''}${c.categoryLabel}`}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              class="btn btn--primary"
              disabled={selectedItems.length === 0}
              onClick={handleImportSelected}
            >
              Import {selectedItems.length} selected
            </button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
