import { useEffect, useState } from 'preact/hooks';
import type { CardPickBackupPayload } from '../engine/backup';
import type { SyncStatus } from '../engine/types';
import { BottomSheet } from './BottomSheet';
import {
  AlertIcon,
  CheckIcon,
  GoogleGLogo,
  LockIcon,
  RefreshIcon,
  WifiOffIcon,
} from './Icons';

export type FirstSyncStrategy = 'merge' | 'use_drive' | 'keep_phone';

export type FirstSyncState =
  | {
      step: 'setup_new';
      email?: string;
      localCardsCount: number;
      localTxCount: number;
    }
  | {
      step: 'need_unlock';
      email?: string;
      error?: string;
    }
  | {
      step: 'choose_both';
      email?: string;
      localCardsCount: number;
      localTxCount: number;
      remoteCardsCount: number;
      remoteTxCount: number;
      remoteWasEncrypted: boolean;
      remoteFileId: string;
      remoteModifiedTime: string;
      remotePayload: CardPickBackupPayload;
    }
  | {
      step: 'confirm_restore_empty';
      email?: string;
      remoteCardsCount: number;
      remoteTxCount: number;
      remoteWasEncrypted: boolean;
      remoteFileId: string;
      remoteModifiedTime: string;
      remotePayload: CardPickBackupPayload;
    };

function formatCountsLabel(cards: number, txs: number): { cardsLabel: string; txLabel: string } {
  return {
    cardsLabel: `${cards} ${cards === 1 ? 'card' : 'cards'}`,
    txLabel: `${txs} ${txs === 1 ? 'transaction' : 'transactions'}`,
  };
}

export function formatSyncTimestamp(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return 'Never';
  const diffMs = Date.now() - ts;
  if (diffMs < 60_000) return 'Just now';
  if (diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)}m ago`;
  return new Date(ts).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function SyncStatusChip({
  status,
  lastSyncedAt,
  compact = false,
  onRetry,
  onReconnect,
}: {
  status: SyncStatus;
  lastSyncedAt?: number;
  compact?: boolean;
  onRetry?: () => void;
  onReconnect?: () => void;
}) {
  if (status === 'syncing') {
    return (
      <span
        class={`sync-chip sync-chip--syncing ${compact ? 'sync-chip--compact' : ''}`}
        role="status"
      >
        <RefreshIcon size={13} class="sync-spin" />
        <span>Syncing</span>
      </span>
    );
  }

  if (status === 'offline') {
    return (
      <span
        class={`sync-chip sync-chip--muted ${compact ? 'sync-chip--compact' : ''}`}
        role="status"
      >
        <WifiOffIcon size={13} />
        <span>Offline (will sync later)</span>
      </span>
    );
  }

  if (status === 'needs_signin') {
    return (
      <span
        class={`sync-chip sync-chip--warn ${compact ? 'sync-chip--compact' : ''}`}
        role="status"
      >
        <AlertIcon size={13} />
        <span>Needs sign-in</span>
        {onReconnect && (
          <button type="button" class="sync-chip__action" onClick={onReconnect}>
            Tap to reconnect
          </button>
        )}
      </span>
    );
  }

  if (status === 'error') {
    return (
      <span
        class={`sync-chip sync-chip--error ${compact ? 'sync-chip--compact' : ''}`}
        role="status"
      >
        <AlertIcon size={13} />
        <span>Sync failed</span>
        {onRetry && (
          <button type="button" class="sync-chip__action" onClick={onRetry}>
            Retry
          </button>
        )}
      </span>
    );
  }

  if (status === 'idle') {
    const label = lastSyncedAt ? `Synced ${formatSyncTimestamp(lastSyncedAt)}` : 'Ready to sync';
    return (
      <span
        class={`sync-chip sync-chip--muted ${compact ? 'sync-chip--compact' : ''}`}
        role="status"
      >
        <CheckIcon size={13} />
        <span>{label}</span>
      </span>
    );
  }

  const label =
    status === 'synced' || (lastSyncedAt && Date.now() - lastSyncedAt < 120_000)
      ? 'Synced just now'
      : lastSyncedAt
        ? `Synced ${formatSyncTimestamp(lastSyncedAt)}`
        : 'Synced just now';

  return (
    <span
      class={`sync-chip sync-chip--ok ${compact ? 'sync-chip--compact' : ''}`}
      role="status"
    >
      <CheckIcon size={13} />
      <span>{label}</span>
    </span>
  );
}

export function NotBackedUpChip({
  onBackupNow,
  busy = false,
  compact = false,
}: {
  onBackupNow: () => void;
  busy?: boolean;
  compact?: boolean;
}) {
  return (
    <span
      class={`sync-chip sync-chip--warn ${compact ? 'sync-chip--compact' : ''}`}
      role="status"
    >
      <AlertIcon size={13} />
      <span>Not backed up</span>
      <button
        type="button"
        class="sync-chip__action"
        disabled={busy}
        onClick={onBackupNow}
      >
        {busy ? 'Backing up...' : 'Back up now'}
      </button>
    </span>
  );
}

export function GoogleSignInButton({
  onClick,
  disabled = false,
  busy = false,
  label = 'Sign in with Google',
}: {
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      class="gsi-btn"
      disabled={disabled || busy}
      onClick={onClick}
    >
      <span class="gsi-btn__icon">
        <GoogleGLogo size={18} />
      </span>
      <span class="gsi-btn__label">{busy ? 'Connecting to Google...' : label}</span>
    </button>
  );
}

export function FirstSyncSheet({
  state,
  busy,
  onUnlock,
  onConfirmStrategy,
  onConfirmRestoreEmpty,
  onConfirmSetupNew,
  onCancel,
}: {
  state: FirstSyncState | null;
  busy: boolean;
  onUnlock: (passphrase: string) => void;
  onConfirmStrategy: (strategy: FirstSyncStrategy, passphrase?: string) => void;
  onConfirmRestoreEmpty: () => void;
  onConfirmSetupNew: (passphrase?: string) => void;
  onCancel: () => void;
}) {
  const [strategy, setStrategy] = useState<FirstSyncStrategy>('merge');
  const [unlockPass, setUnlockPass] = useState('');
  const [encryptNew, setEncryptNew] = useState(false);
  const [pass1, setPass1] = useState('');
  const [pass2, setPass2] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setStrategy('merge');
    setUnlockPass('');
    setEncryptNew(false);
    setPass1('');
    setPass2('');
    setFormError(null);
  }, [state?.step]);

  const validateNewPassphrase = (): string | undefined | null => {
    if (!encryptNew) return undefined;
    if (pass1.trim().length < 6) {
      setFormError('Passphrase must be at least 6 characters.');
      return null;
    }
    if (pass1 !== pass2) {
      setFormError('Passphrases do not match.');
      return null;
    }
    setFormError(null);
    return pass1;
  };

  const title =
    state?.step === 'need_unlock'
      ? 'Unlock encrypted Drive backup'
      : state?.step === 'choose_both'
        ? 'Google Drive backup found'
        : state?.step === 'confirm_restore_empty'
          ? 'Restore from Google Drive?'
          : 'Set up Google Drive backup';

  return (
    <BottomSheet open={state !== null} title={title} onClose={onCancel}>
      {state && (
        <div class="sync-sheet">
          {state.email && (
            <p class="settings-note" style={{ margin: 0 }}>
              Signed in as <strong>{state.email}</strong>
            </p>
          )}

          {state.step === 'need_unlock' && (
            <>
              <p class="sync-sheet__copy">
                Your Drive file is encrypted. Enter your passphrase to inspect it without changing
                local data.
              </p>
              <div class="field-row">
                <label class="field-label" for="first-sync-unlock-pass">
                  Backup passphrase
                </label>
                <input
                  id="first-sync-unlock-pass"
                  type="password"
                  class="text-input"
                  placeholder="Enter passphrase"
                  value={unlockPass}
                  onInput={(e) => setUnlockPass(e.currentTarget.value)}
                />
              </div>
              {state.error && (
                <p class="util-warning util-warning--strong" role="alert">
                  {state.error}
                </p>
              )}
              <div class="sync-sheet__actions">
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={busy || unlockPass.length === 0}
                  onClick={() => onUnlock(unlockPass)}
                >
                  {busy ? 'Unlocking...' : 'Unlock & inspect'}
                </button>
                <button type="button" class="btn btn--surface" onClick={onCancel}>
                  Cancel
                </button>
              </div>
            </>
          )}

          {state.step === 'confirm_restore_empty' && (
            <>
              <div class="sync-counts-grid">
                <div class="sync-count-box">
                  <span class="sync-count-box__label">On this phone</span>
                  <strong class="sync-count-box__val tabular">Empty</strong>
                  <span class="sync-count-box__sub">0 cards, 0 transactions</span>
                </div>
                <div class="sync-count-box sync-count-box--highlight">
                  <span class="sync-count-box__label">In Google Drive</span>
                  <strong class="sync-count-box__val tabular">
                    {formatCountsLabel(state.remoteCardsCount, state.remoteTxCount).cardsLabel}
                  </strong>
                  <span class="sync-count-box__sub tabular">
                    {formatCountsLabel(state.remoteCardsCount, state.remoteTxCount).txLabel}
                    {state.remoteWasEncrypted ? ' · Encrypted' : ''}
                  </span>
                </div>
              </div>
              <p class="sync-sheet__copy">
                Restore your cards, transactions, and preferences from Google Drive to this phone?
              </p>
              <div class="sync-sheet__actions">
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={busy}
                  onClick={onConfirmRestoreEmpty}
                >
                  {busy ? 'Restoring...' : 'Restore Drive data'}
                </button>
                <button type="button" class="btn btn--surface" onClick={onCancel}>
                  Cancel
                </button>
              </div>
            </>
          )}

          {state.step === 'choose_both' && (
            <>
              <div class="sync-counts-grid">
                <div class="sync-count-box">
                  <span class="sync-count-box__label">On this phone</span>
                  <strong class="sync-count-box__val tabular">
                    {formatCountsLabel(state.localCardsCount, state.localTxCount).cardsLabel}
                  </strong>
                  <span class="sync-count-box__sub tabular">
                    {formatCountsLabel(state.localCardsCount, state.localTxCount).txLabel}
                  </span>
                </div>
                <div class="sync-count-box">
                  <span class="sync-count-box__label">In Google Drive</span>
                  <strong class="sync-count-box__val tabular">
                    {formatCountsLabel(state.remoteCardsCount, state.remoteTxCount).cardsLabel}
                  </strong>
                  <span class="sync-count-box__sub tabular">
                    {formatCountsLabel(state.remoteCardsCount, state.remoteTxCount).txLabel}
                    {state.remoteWasEncrypted ? ' · Encrypted' : ''}
                  </span>
                </div>
              </div>

              <div class="sync-choice-list" role="radiogroup" aria-label="First sync choice">
                <label class={`sync-choice-item ${strategy === 'merge' ? 'is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="firstSyncStrategy"
                    value="merge"
                    checked={strategy === 'merge'}
                    onChange={() => setStrategy('merge')}
                  />
                  <div>
                    <strong>Merge (recommended)</strong>
                    <p>Keep both and merge newer edits by record ID. Saves a 24h undo snapshot.</p>
                  </div>
                </label>

                <label class={`sync-choice-item ${strategy === 'use_drive' ? 'is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="firstSyncStrategy"
                    value="use_drive"
                    checked={strategy === 'use_drive'}
                    onChange={() => setStrategy('use_drive')}
                  />
                  <div>
                    <strong>Use Drive data</strong>
                    <p>Replace local data on this phone with your Google Drive backup.</p>
                  </div>
                </label>

                <label class={`sync-choice-item ${strategy === 'keep_phone' ? 'is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="firstSyncStrategy"
                    value="keep_phone"
                    checked={strategy === 'keep_phone'}
                    onChange={() => setStrategy('keep_phone')}
                  />
                  <div>
                    <strong>Keep this phone&apos;s data</strong>
                    <p>Overwrite your Google Drive backup with what is on this phone.</p>
                  </div>
                </label>
              </div>

              {!state.remoteWasEncrypted && strategy !== 'use_drive' && (
                <div class="security-card">
                  <label class="sync-check-row" for="first-sync-encrypt-toggle">
                    <input
                      id="first-sync-encrypt-toggle"
                      type="checkbox"
                      checked={encryptNew}
                      onChange={(e) => {
                        setEncryptNew(e.currentTarget.checked);
                        setFormError(null);
                      }}
                    />
                    <span>
                      <strong>Encrypt backup (recommended)</strong>
                    </span>
                  </label>
                  <p class="settings-note" style={{ margin: 0 }}>
                    If you forget this passphrase, your backup cannot be recovered.
                  </p>
                  {encryptNew && (
                    <div class="field-grid-2">
                      <div class="field-row">
                        <label class="field-label" for="first-sync-pass1">
                          Passphrase
                        </label>
                        <input
                          id="first-sync-pass1"
                          type="password"
                          class="text-input"
                          placeholder="Min 6 characters"
                          value={pass1}
                          onInput={(e) => setPass1(e.currentTarget.value)}
                        />
                      </div>
                      <div class="field-row">
                        <label class="field-label" for="first-sync-pass2">
                          Confirm
                        </label>
                        <input
                          id="first-sync-pass2"
                          type="password"
                          class="text-input"
                          placeholder="Re-enter"
                          value={pass2}
                          onInput={(e) => setPass2(e.currentTarget.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {formError && (
                <p class="util-warning util-warning--strong" role="alert">
                  {formError}
                </p>
              )}

              <div class="sync-sheet__actions">
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={busy}
                  onClick={() => {
                    const pass =
                      !state.remoteWasEncrypted && strategy !== 'use_drive'
                        ? validateNewPassphrase()
                        : undefined;
                    if (pass === null) return;
                    onConfirmStrategy(strategy, pass);
                  }}
                >
                  {busy ? 'Syncing...' : 'Continue'}
                </button>
                <button type="button" class="btn btn--surface" onClick={onCancel}>
                  Cancel
                </button>
              </div>
            </>
          )}

          {state.step === 'setup_new' && (
            <>
              <p class="sync-sheet__copy">
                Creates <code>cardpick-backup.json</code> (
                {formatCountsLabel(state.localCardsCount, state.localTxCount).cardsLabel},{' '}
                {formatCountsLabel(state.localCardsCount, state.localTxCount).txLabel}) inside a
                hidden folder in your own Google Drive that only you can access.
              </p>

              <div class="security-card">
                <label class="sync-check-row" for="setup-new-encrypt-toggle">
                  <input
                    id="setup-new-encrypt-toggle"
                    type="checkbox"
                    checked={encryptNew}
                    onChange={(e) => {
                      setEncryptNew(e.currentTarget.checked);
                      setFormError(null);
                    }}
                  />
                  <span>
                    <LockIcon size={15} />{' '}
                    <strong>Encrypt backup with passphrase (recommended)</strong>
                  </span>
                </label>
                <p class="settings-note" style={{ margin: 0 }}>
                  If you forget this passphrase, your backup cannot be recovered.
                </p>
                {encryptNew && (
                  <div class="field-grid-2">
                    <div class="field-row">
                      <label class="field-label" for="setup-new-pass1">
                        Passphrase
                      </label>
                      <input
                        id="setup-new-pass1"
                        type="password"
                        class="text-input"
                        placeholder="Min 6 characters"
                        value={pass1}
                        onInput={(e) => setPass1(e.currentTarget.value)}
                      />
                    </div>
                    <div class="field-row">
                      <label class="field-label" for="setup-new-pass2">
                        Confirm
                      </label>
                      <input
                        id="setup-new-pass2"
                        type="password"
                        class="text-input"
                        placeholder="Re-enter"
                        value={pass2}
                        onInput={(e) => setPass2(e.currentTarget.value)}
                      />
                    </div>
                  </div>
                )}
              </div>

              {formError && (
                <p class="util-warning util-warning--strong" role="alert">
                  {formError}
                </p>
              )}

              <div class="sync-sheet__actions">
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={busy}
                  onClick={() => {
                    const pass = validateNewPassphrase();
                    if (pass === null) return;
                    onConfirmSetupNew(pass);
                  }}
                >
                  {busy ? 'Backing up...' : 'Back up to Google Drive'}
                </button>
                <button type="button" class="btn btn--surface" onClick={onCancel}>
                  Cancel
                </button>
              </div>
            </>
          )}

          <p class="sync-privacy-footer">
            Nothing is sent to our servers.{' '}
            <a href="/privacy.html" target="_blank" rel="noopener noreferrer">
              Read Privacy Policy
            </a>
          </p>
        </div>
      )}
    </BottomSheet>
  );
}

export type PassphrasePromptState =
  | { mode: 'unlock'; error?: string }
  | { mode: 'enable_encryption'; error?: string }
  | { mode: 'disable_encryption'; error?: string };

export function SyncPassphraseSheet({
  state,
  busy,
  onSubmit,
  onCancel,
}: {
  state: PassphrasePromptState | null;
  busy: boolean;
  onSubmit: (passphrase: string) => void;
  onCancel: () => void;
}) {
  const [pass1, setPass1] = useState('');
  const [pass2, setPass2] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setPass1('');
    setPass2('');
    setLocalError(null);
  }, [state?.mode, state?.error]);

  const title =
    state?.mode === 'unlock'
      ? 'Enter sync passphrase'
      : state?.mode === 'enable_encryption'
        ? 'Encrypt Google Drive backup'
        : 'Turn off Drive encryption?';

  return (
    <BottomSheet open={state !== null} title={title} onClose={onCancel}>
      {state && (
        <div class="sync-sheet">
          {state.mode === 'unlock' && (
            <>
              <p class="sync-sheet__copy">
                Your Drive backup is encrypted. Enter your passphrase to sync.
              </p>
              <div class="field-row">
                <label class="field-label" for="sync-unlock-pass">
                  Passphrase
                </label>
                <input
                  id="sync-unlock-pass"
                  type="password"
                  class="text-input"
                  placeholder="Enter passphrase"
                  value={pass1}
                  onInput={(e) => setPass1(e.currentTarget.value)}
                />
              </div>
              {(localError || state.error) && (
                <p class="util-warning util-warning--strong" role="alert">
                  {localError ?? state.error}
                </p>
              )}
              <div class="sync-sheet__actions">
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={busy || pass1.length === 0}
                  onClick={() => onSubmit(pass1)}
                >
                  {busy ? 'Syncing...' : 'Unlock & sync'}
                </button>
                <button type="button" class="btn btn--surface" onClick={onCancel}>
                  Cancel
                </button>
              </div>
            </>
          )}

          {state.mode === 'enable_encryption' && (
            <>
              <p class="sync-sheet__copy">
                If you forget this passphrase, your backup cannot be recovered.
              </p>
              <div class="field-grid-2">
                <div class="field-row">
                  <label class="field-label" for="sync-enc-pass1">
                    Passphrase
                  </label>
                  <input
                    id="sync-enc-pass1"
                    type="password"
                    class="text-input"
                    placeholder="Min 6 characters"
                    value={pass1}
                    onInput={(e) => setPass1(e.currentTarget.value)}
                  />
                </div>
                <div class="field-row">
                  <label class="field-label" for="sync-enc-pass2">
                    Confirm
                  </label>
                  <input
                    id="sync-enc-pass2"
                    type="password"
                    class="text-input"
                    placeholder="Re-enter"
                    value={pass2}
                    onInput={(e) => setPass2(e.currentTarget.value)}
                  />
                </div>
              </div>
              {(localError || state.error) && (
                <p class="util-warning util-warning--strong" role="alert">
                  {localError ?? state.error}
                </p>
              )}
              <div class="sync-sheet__actions">
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={busy}
                  onClick={() => {
                    if (pass1.trim().length < 6) {
                      setLocalError('Passphrase must be at least 6 characters.');
                      return;
                    }
                    if (pass1 !== pass2) {
                      setLocalError('Passphrases do not match.');
                      return;
                    }
                    setLocalError(null);
                    onSubmit(pass1);
                  }}
                >
                  {busy ? 'Encrypting...' : 'Encrypt & sync now'}
                </button>
                <button type="button" class="btn btn--surface" onClick={onCancel}>
                  Cancel
                </button>
              </div>
            </>
          )}

          {state.mode === 'disable_encryption' && (
            <>
              <p class="sync-sheet__copy">
                Your Drive backup will be re-uploaded as plain JSON inside your private Drive
                appDataFolder.
              </p>
              <div class="sync-sheet__actions">
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={busy}
                  onClick={() => onSubmit('')}
                >
                  {busy ? 'Updating...' : 'Upload unencrypted'}
                </button>
                <button type="button" class="btn btn--surface" onClick={onCancel}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </BottomSheet>
  );
}

export function SignOutConfirmSheet({
  open,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  busy: boolean;
  onConfirm: (keepLocalData: boolean) => void;
  onCancel: () => void;
}) {
  const [keepLocal, setKeepLocal] = useState(true);

  useEffect(() => {
    if (open) setKeepLocal(true);
  }, [open]);

  return (
    <BottomSheet open={open} title="Sign out of Google sync?" onClose={onCancel}>
      <div class="sync-sheet">
        <p class="sync-sheet__copy">
          This disconnects Google Drive sync and revokes the browser access token. Your existing
          Drive backup stays untouched.
        </p>
        <label class="sync-check-row" for="signout-keep-local">
          <input
            id="signout-keep-local"
            type="checkbox"
            checked={keepLocal}
            onChange={(e) => setKeepLocal(e.currentTarget.checked)}
          />
          <span>Keep local cards and transactions on this phone (recommended)</span>
        </label>
        <div class="sync-sheet__actions">
          <button
            type="button"
            class={keepLocal ? 'btn btn--primary' : 'btn btn--danger'}
            disabled={busy}
            onClick={() => onConfirm(keepLocal)}
          >
            {busy ? 'Signing out...' : keepLocal ? 'Sign out' : 'Sign out & erase phone data'}
          </button>
          <button type="button" class="btn btn--surface" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

export function DeleteDriveConfirmSheet({
  open,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <BottomSheet open={open} title="Delete my Drive backup?" onClose={onCancel}>
      <div class="sync-sheet">
        <p class="sync-sheet__copy">
          This permanently deletes <code>cardpick-backup.json</code> from your Google Drive app
          folder and turns off sync. Your local cards and transactions on this phone are not
          deleted.
        </p>
        <div class="sync-sheet__actions">
          <button
            type="button"
            class="btn btn--danger"
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? 'Deleting...' : 'Delete my Drive backup'}
          </button>
          <button type="button" class="btn btn--surface" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

export function GoogleTestingGuidanceSheet({
  open,
  onContinue,
  onCancel,
}: {
  open: boolean;
  onContinue: (dontShowAgain: boolean) => void;
  onCancel: () => void;
}) {
  const [dontShowAgain, setDontShowAgain] = useState(false);

  useEffect(() => {
    if (open) setDontShowAgain(false);
  }, [open]);

  return (
    <BottomSheet open={open} title="Before you continue" onClose={onCancel}>
      <div class="sync-sheet">
        <ol class="sync-guidance-list">
          <li>
            Google may say &ldquo;Google hasn&apos;t verified this app&rdquo;. This is normal while
            CardPick is being tested. Tap <strong>Continue</strong>.
          </li>
          <li>
            Keep the Google Drive permission ticked. It only lets CardPick use its own hidden
            folder.
          </li>
        </ol>
        <p class="sync-privacy-footer">
          <a href="/privacy.html" target="_blank" rel="noopener noreferrer">
            Read Privacy Policy
          </a>
        </p>
        <label class="sync-check-row" for="google-testing-dont-show">
          <input
            id="google-testing-dont-show"
            type="checkbox"
            checked={dontShowAgain}
            onChange={(e) => setDontShowAgain(e.currentTarget.checked)}
          />
          <span>Don&apos;t show this again</span>
        </label>
        <div class="sync-sheet__actions">
          <button
            type="button"
            class="btn btn--primary"
            onClick={() => onContinue(dontShowAgain)}
          >
            Continue to Google
          </button>
          <button type="button" class="btn btn--surface" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
