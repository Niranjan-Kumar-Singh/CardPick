import { useEffect, useState } from 'preact/hooks';
import { copyTextWithFallback } from '../engine/clipboard';
import {
  buildCardRuleSuggestionPayload,
  buildSuggestionRecord,
  containsSensitivePattern,
  formatSuggestionCopyText,
  getSuggestFormConfig,
  MAX_SUGGESTION_COMMENT_LEN,
} from '../engine/suggestions';
import type { UserCard } from '../engine/types';
import { BottomSheet } from './BottomSheet';

function canWebShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export function CustomCardShareSheet({
  card,
  appVersion,
  dataVersion,
  suggestionsEnabled,
  onQueueShare,
  onClose,
}: {
  card: UserCard | null;
  appVersion: string;
  dataVersion: string;
  suggestionsEnabled: boolean;
  onQueueShare: (card: UserCard) => { ok: boolean; message: string };
  onClose: () => void;
}) {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [honeypot, setHoneypot] = useState('');
  const formConfigured = Boolean(getSuggestFormConfig());

  useEffect(() => {
    setStatusMsg(null);
    setHoneypot('');
  }, [card?.id]);

  const previewRules = card ? buildCardRuleSuggestionPayload(card) : null;

  const handleCopy = async () => {
    if (!card) return;
    const built = buildSuggestionRecord({
      type: 'card',
      text: card.short || `${card.issuer} ${card.network}`,
      card,
      appVersion,
      dataVersion,
      honeypot,
    });
    if (!built.ok) {
      setStatusMsg(
        built.reason === 'sensitive'
          ? 'Please remove card numbers or email addresses before sharing.'
          : 'Could not prepare this card suggestion.'
      );
      return;
    }
    const text = formatSuggestionCopyText(built.record);
    const ok = await copyTextWithFallback(text);
    setStatusMsg(ok ? 'Copied suggestion to clipboard.' : 'Could not copy text.');
  };

  const handleWebShare = async () => {
    if (!card || !canWebShare()) return;
    const built = buildSuggestionRecord({
      type: 'card',
      text: card.short || `${card.issuer} ${card.network}`,
      card,
      appVersion,
      dataVersion,
      honeypot,
    });
    if (!built.ok) return;
    try {
      await navigator.share({
        title: 'CardPick card suggestion',
        text: formatSuggestionCopyText(built.record),
      });
    } catch {
      // User cancelled share sheet
    }
  };

  return (
    <BottomSheet
      open={card !== null}
      title="Help add this card for everyone?"
      onClose={onClose}
    >
      {card && previewRules && (
        <div class="sync-sheet">
          <p class="sync-sheet__copy">
            We share only its name and reward rules, never your number, limit or spending.
          </p>

          <input
            type="text"
            tabIndex={-1}
            aria-hidden="true"
            class="sr-only"
            value={honeypot}
            onInput={(e) => setHoneypot(e.currentTarget.value)}
          />

          <div class="override-card">
            <strong>{previewRules.name}</strong>
            <p class="settings-note" style={{ margin: '4px 0 0' }}>
              {previewRules.issuer} · {previewRules.network} · Base {previewRules.baseRate}% ·{' '}
              {previewRules.overrides.length} category{' '}
              {previewRules.overrides.length === 1 ? 'override' : 'overrides'}
            </p>
          </div>

          {!suggestionsEnabled && (
            <p class="settings-note" style={{ margin: 0 }}>
              Suggestions are turned off in Settings. You can copy this rule summary manually, or
              enable &ldquo;Allow sending suggestions&rdquo; in Settings.
            </p>
          )}

          {statusMsg && (
            <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
              {statusMsg}
            </p>
          )}

          <div class="sync-sheet__actions">
            {formConfigured && suggestionsEnabled ? (
              <button
                type="button"
                class="btn btn--primary"
                onClick={() => {
                  if (honeypot.trim()) {
                    onClose();
                    return;
                  }
                  const res = onQueueShare(card);
                  if (res.ok) {
                    onClose();
                  } else {
                    setStatusMsg(res.message);
                  }
                }}
              >
                Share
              </button>
            ) : (
              <>
                <button type="button" class="btn btn--primary" onClick={() => void handleCopy()}>
                  Copy suggestion
                </button>
                {canWebShare() && (
                  <button
                    type="button"
                    class="btn btn--surface"
                    onClick={() => void handleWebShare()}
                  >
                    Share via app
                  </button>
                )}
              </>
            )}
            <button type="button" class="btn btn--surface" onClick={onClose}>
              No thanks
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

export function WrongRuleReportSheet({
  open,
  merchant,
  categoryId,
  cardId,
  rateShown,
  appVersion,
  dataVersion,
  suggestionsEnabled,
  onSubmitReport,
  onClose,
}: {
  open: boolean;
  merchant: string;
  categoryId: string;
  cardId: string;
  rateShown: string;
  appVersion: string;
  dataVersion: string;
  suggestionsEnabled: boolean;
  onSubmitReport: (comment: string, honeypot: string) => { ok: boolean; message: string };
  onClose: () => void;
}) {
  const [comment, setComment] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const formConfigured = Boolean(getSuggestFormConfig());

  useEffect(() => {
    if (open) {
      setComment('');
      setHoneypot('');
      setErrorMsg(null);
      setStatusMsg(null);
    }
  }, [open, merchant, categoryId, cardId]);

  const buildPayloadForFallback = () => {
    const details = `merchant=${merchant}; card=${cardId}; rate=${rateShown}`;
    return buildSuggestionRecord({
      type: 'wrong_rule',
      text: comment.trim() || `${merchant} rule looks wrong`,
      categoryId,
      details,
      appVersion,
      dataVersion,
      honeypot,
    });
  };

  const handleCopy = async () => {
    setErrorMsg(null);
    const built = buildPayloadForFallback();
    if (!built.ok) {
      setErrorMsg(
        built.reason === 'sensitive'
          ? 'Please remove card numbers (12–19 digits) or email addresses.'
          : 'Could not build report.'
      );
      return;
    }
    const ok = await copyTextWithFallback(formatSuggestionCopyText(built.record));
    setStatusMsg(ok ? 'Copied report to clipboard.' : 'Could not copy report.');
  };

  const handleWebShare = async () => {
    if (!canWebShare()) return;
    const built = buildPayloadForFallback();
    if (!built.ok) return;
    try {
      await navigator.share({
        title: 'CardPick rule report',
        text: formatSuggestionCopyText(built.record),
      });
    } catch {
      // Cancelled
    }
  };

  const handleSend = () => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (comment && containsSensitivePattern(comment)) {
      setErrorMsg('Please remove card numbers (12–19 digits) or email addresses.');
      return;
    }
    const res = onSubmitReport(comment, honeypot);
    if (res.ok) {
      setStatusMsg(res.message);
      setComment('');
      setTimeout(() => onClose(), 700);
    } else {
      setErrorMsg(res.message);
    }
  };

  return (
    <BottomSheet open={open} title="Wrong or missing? Tell us" onClose={onClose}>
      <div class="sync-sheet">
        <div class="override-card">
          <strong>{merchant}</strong>
          <p class="settings-note" style={{ margin: '4px 0 0' }}>
            Category: {categoryId} · Card: {cardId || 'none'} · Shown: {rateShown}
          </p>
        </div>

        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          class="sr-only"
          value={honeypot}
          onInput={(e) => setHoneypot(e.currentTarget.value)}
        />

        <div class="field-row">
          <label class="field-label" for="wrong-rule-comment">
            What looks wrong? (optional, max {MAX_SUGGESTION_COMMENT_LEN} chars)
          </label>
          <input
            id="wrong-rule-comment"
            type="text"
            maxLength={MAX_SUGGESTION_COMMENT_LEN}
            placeholder="e.g. Bank updated rate to 2%"
            class="text-input"
            value={comment}
            onInput={(e) => setComment(e.currentTarget.value)}
          />
        </div>

        {!suggestionsEnabled && (
          <p class="settings-note" style={{ margin: 0 }}>
            Auto-sending is off in Settings. Use &ldquo;Copy suggestion&rdquo; below, or turn on
            &ldquo;Allow sending suggestions&rdquo; in Settings &gt; Help improve CardPick.
          </p>
        )}

        {errorMsg && (
          <p class="util-warning util-warning--strong" role="alert">
            {errorMsg}
          </p>
        )}
        {statusMsg && (
          <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
            {statusMsg}
          </p>
        )}

        <div class="sync-sheet__actions">
          {formConfigured && suggestionsEnabled ? (
            <button type="button" class="btn btn--primary" onClick={handleSend}>
              Send
            </button>
          ) : (
            <>
              <button type="button" class="btn btn--primary" onClick={() => void handleCopy()}>
                Copy suggestion
              </button>
              {canWebShare() && (
                <button
                  type="button"
                  class="btn btn--surface"
                  onClick={() => void handleWebShare()}
                >
                  Share via app
                </button>
              )}
            </>
          )}
          <button type="button" class="btn btn--surface" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
