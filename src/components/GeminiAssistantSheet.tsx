import { useState } from 'preact/hooks';
import {
  DEFAULT_GEMINI_MODEL,
  loadGeminiSettings,
  runGeminiAssistant,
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
  "Spent ₹450 on Domino's takeaway",
  'Best card for ₹2,000 on Blinkit?',
  'How much did I spend this cycle?',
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
  const [replyText, setReplyText] = useState<string | null>(null);
  const [proposedTx, setProposedTx] = useState<ProposedTransactionAction | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const settings = loadGeminiSettings();
  const hasKey = Boolean(settings.apiKey);

  const handleAsk = async (textToSend?: string) => {
    const q = (textToSend ?? prompt).trim();
    if (!q) return;
    setBusy(true);
    setErrorMsg(null);
    setReplyText(null);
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
      });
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
    const now = Date.now();
    const amountPaise = rupeesToPaise(proposedTx.amountRupees);
    const est = computeTransactionRewardEstimates({
      runtimeData,
      enabledCardIds,
      userCards,
      existingTransactions: transactions,
      capAdjustments,
      cardId: proposedTx.cardId,
      type: proposedTx.type,
      amountPaise,
      dateYmd: proposedTx.dateYmd,
      merchant: proposedTx.merchant,
      categoryId: proposedTx.categoryId,
      channel: proposedTx.channel,
    });
    const tx: Transaction = {
      id: `tx_ai_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      cardId: proposedTx.cardId,
      type: proposedTx.type,
      amount: amountPaise,
      date: proposedTx.dateYmd,
      merchant: proposedTx.merchant,
      categoryId: proposedTx.categoryId,
      note: proposedTx.note || 'Added via Gemini assistant',
      channel: proposedTx.channel,
      rewardEstimate: est.rewardEstimate,
      bestCardId: est.bestCardId,
      bestReward: est.bestReward,
      createdAt: now,
      updatedAt: now,
    };
    onConfirmTransaction(tx);
    setProposedTx(null);
    setPrompt('');
    setReplyText(`Logged ₹${proposedTx.amountRupees.toLocaleString('en-IN')} at ${proposedTx.merchant} on ${proposedTx.cardName}.`);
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
                placeholder="e.g. Spent ₹450 on Domino's takeaway on GoldX"
                value={prompt}
                onInput={(e) => setPrompt(e.currentTarget.value)}
              />
              <button type="submit" class="btn btn--primary" disabled={busy || !prompt.trim()}>
                {busy ? 'Thinking...' : 'Ask Gemini'}
              </button>
            </form>

            <div class="quick-card-chips" role="group" aria-label="Example prompts">
              {QUICK_PROMPTS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  class="quick-chip"
                  disabled={busy}
                  onClick={() => {
                    setPrompt(chip);
                    void handleAsk(chip);
                  }}
                >
                  {chip}
                </button>
              ))}
            </div>

            {errorMsg && (
              <p class="util-warning util-warning--strong" role="alert">
                {errorMsg}
              </p>
            )}

            {replyText && (
              <div class="callout callout--info" role="status">
                <span>{replyText}</span>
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
