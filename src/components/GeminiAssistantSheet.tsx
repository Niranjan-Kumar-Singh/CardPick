import { useState } from 'preact/hooks';
import {
  DEFAULT_GEMINI_MODEL,
  loadGeminiSettings,
  runGeminiAssistant,
  type GeminiSourceLink,
  type ProposedTransactionAction,
} from '../engine/gemini';
import { rupeesToPaise } from '../engine/format';
import { computeTransactionRewardEstimates } from '../engine/ledger';
import type {
  CapAdjustmentEntry,
  CardsData,
  Transaction,
  UserCard,
} from '../engine/types';
import { BottomSheet } from './BottomSheet';

interface GeminiAssistantSheetProps {
  open: boolean;
  runtimeData: CardsData;
  enabledCardIds: Set<string>;
  userCards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  onConfirmTransaction: (tx: Transaction) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

const QUICK_PROMPTS = [
  { text: "Spent ₹450 at Domino's on 4417", web: false },
  { text: 'Best offer on iPhone 16 with my cards?', web: true },
  { text: 'How much did I spend this cycle?', web: false },
];

export function GeminiAssistantSheet({
  open,
  runtimeData,
  enabledCardIds,
  userCards,
  transactions,
  capAdjustments,
  onConfirmTransaction,
  onOpenSettings,
  onClose,
}: GeminiAssistantSheetProps) {
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [searchWeb, setSearchWeb] = useState(false);
  const [autoLogExact, setAutoLogExact] = useState(false);
  const [replyText, setReplyText] = useState<string | null>(null);
  const [sources, setSources] = useState<GeminiSourceLink[]>([]);
  const [proposedTx, setProposedTx] = useState<ProposedTransactionAction | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const settings = loadGeminiSettings();
  const hasKey = Boolean(settings.apiKey);

  const commitProposedTx = (txToSave: ProposedTransactionAction) => {
    const now = Date.now();
    const amountPaise = rupeesToPaise(txToSave.amountRupees);
    const est = computeTransactionRewardEstimates({
      runtimeData,
      enabledCardIds,
      userCards,
      existingTransactions: transactions,
      capAdjustments,
      cardId: txToSave.cardId,
      type: txToSave.type,
      amountPaise,
      dateYmd: txToSave.dateYmd,
      merchant: txToSave.merchant,
      categoryId: txToSave.categoryId,
      channel: txToSave.channel,
    });
    const tx: Transaction = {
      id: `tx_ai_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      cardId: txToSave.cardId,
      type: txToSave.type,
      amount: amountPaise,
      date: txToSave.dateYmd,
      merchant: txToSave.merchant,
      categoryId: txToSave.categoryId,
      note: txToSave.note || 'Added via Gemini assistant',
      channel: txToSave.channel,
      rewardEstimate: est.rewardEstimate,
      bestCardId: est.bestCardId,
      bestReward: est.bestReward,
      createdAt: now,
      updatedAt: now,
    };
    onConfirmTransaction(tx);
    setProposedTx(null);
    setPrompt('');
    setReplyText(`Logged ₹${txToSave.amountRupees.toLocaleString('en-IN')} at ${txToSave.merchant} on ${txToSave.cardName}.`);
  };

  const handleAsk = async (textToSend?: string, forceWeb?: boolean) => {
    const q = (textToSend ?? prompt).trim();
    if (!q) return;
    setBusy(true);
    setErrorMsg(null);
    setReplyText(null);
    setSources([]);
    setProposedTx(null);
    try {
      const res = await runGeminiAssistant({
        prompt: q,
        apiKey: settings.apiKey,
        model: settings.model || DEFAULT_GEMINI_MODEL,
        runtimeData,
        enabledCardIds,
        userCards,
        transactions,
        capAdjustments,
        forceWebSearch: forceWeb ?? searchWeb,
      });
      setSources(res.sources ?? []);
      if (autoLogExact && res.exactCardMatched && res.proposedTx) {
        commitProposedTx(res.proposedTx);
        return;
      }
      setReplyText(res.text);
      setProposedTx(res.proposedTx ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not reach Gemini.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmTx = () => {
    if (!proposedTx) return;
    commitProposedTx(proposedTx);
  };

  return (
    <BottomSheet open={open} title="Gemini Assistant" onClose={onClose}>
      <div class="form-stack">
        {!hasKey ? (
          <div class="form-section-card">
            <h3 class="form-section-title">Connect a free Gemini API key</h3>
            <p class="settings-note" style={{ margin: 0 }}>
              Your <strong>Jio Gemini subscription</strong> covers the Gemini mobile app, not API
              calls from third-party websites. To use AI inside CardPick, grab a{' '}
              <strong>free Gemini API key</strong> at{' '}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--ok-text)' }}
              >
                aistudio.google.com/apikey
              </a>{' '}
              and paste it in Settings. Your key stays strictly on your phone.
            </p>
            <button
              type="button"
              class="btn btn--primary"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
            >
              Open Settings to add key
            </button>
          </div>
        ) : (
          <>
            <form
              class="form-stack"
              onSubmit={(e) => {
                e.preventDefault();
                void handleAsk();
              }}
            >
              <label class="field-label" for="gemini-prompt">
                Ask anything or paste a bank message
              </label>
              <textarea
                id="gemini-prompt"
                rows={3}
                class="text-input hint-input"
                placeholder="e.g. Spent ₹450 at Domino's on 4417, or Best offer on Amazon?"
                value={prompt}
                onInput={(e) => setPrompt(e.currentTarget.value)}
              />
              <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
                <label class="sync-check-row" style={{ gap: '6px' }}>
                  <input
                    type="checkbox"
                    checked={searchWeb}
                    onChange={(e) => setSearchWeb(e.currentTarget.checked)}
                  />
                  <span class="field-helper" style={{ margin: 0 }}>Search live web</span>
                </label>
                <label class="sync-check-row" style={{ gap: '6px' }}>
                  <input
                    type="checkbox"
                    checked={autoLogExact}
                    onChange={(e) => setAutoLogExact(e.currentTarget.checked)}
                  />
                  <span class="field-helper" style={{ margin: 0 }}>Auto-log exact card matches</span>
                </label>
              </div>
              <button type="submit" class="btn btn--primary" disabled={busy || !prompt.trim()}>
                {busy ? (searchWeb ? 'Searching web...' : 'Thinking...') : searchWeb ? 'Search web & ask' : 'Ask Gemini'}
              </button>
            </form>

            <div class="quick-card-chips" role="group" aria-label="Example prompts">
              {QUICK_PROMPTS.map((chip) => (
                <button
                  key={chip.text}
                  type="button"
                  class="quick-chip"
                  disabled={busy}
                  onClick={() => {
                    setPrompt(chip.text);
                    setSearchWeb(chip.web);
                    void handleAsk(chip.text, chip.web);
                  }}
                >
                  {chip.text}
                </button>
              ))}
            </div>

            {errorMsg && (
              <p class="util-warning util-warning--strong" role="alert">
                {errorMsg}
              </p>
            )}

            {replyText && (
              <div class="callout callout--info" role="status" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '6px' }}>
                <span>{replyText}</span>
                {sources.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '0.75rem' }}>
                    {sources.map((s) => (
                      <a
                        key={s.uri}
                        href={s.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: 'var(--ok-text)', textDecoration: 'underline' }}
                      >
                        {s.title}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            {proposedTx && (
              <div class="override-card">
                <strong>
                  {proposedTx.type === 'refund' ? 'Refund' : proposedTx.type === 'payment' ? 'Bill payment' : 'Spend'}:{' '}
                  ₹{proposedTx.amountRupees.toLocaleString('en-IN')}
                </strong>
                <p class="settings-note" style={{ margin: '4px 0 0' }}>
                  {proposedTx.merchant} · {proposedTx.categoryLabel} · {proposedTx.cardName} ·{' '}
                  {proposedTx.dateYmd}
                </p>
                <div class="result-actions" style={{ marginTop: '8px' }}>
                  <button
                    type="button"
                    class="btn btn--surface btn--compact"
                    onClick={() => setProposedTx(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    class="btn btn--primary btn--compact"
                    onClick={handleConfirmTx}
                  >
                    Confirm &amp; log
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}
