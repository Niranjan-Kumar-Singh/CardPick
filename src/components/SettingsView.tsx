import { useRef, useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import {
  type BackupPreview,
  type CardPickBackupPayload,
  buildBackupPayload,
  exportTransactionsCsv,
  parseBackupText,
} from '../engine/backup';
import { copyTextWithFallback } from '../engine/clipboard';
import {
  decryptBackupJson,
  encryptBackupJson,
  hashPin,
  isValidPin,
} from '../engine/crypto';
import { formatRupeeCopy } from '../engine/format';
import { toTitleLabel } from '../engine/search';
import type {
  CapAdjustmentEntry,
  CategoryDef,
  MetaDef,
  SyncStatus,
  Transaction,
  UserCard,
} from '../engine/types';
import { GOOGLE_AUTH_MESSAGES, isRegisteredGoogleOrigin } from '../engine/googleAuth';
import type { AppLockConfig, PersistedState, ThemeMode } from '../state/storage';
import { BottomSheet } from './BottomSheet';
import {
  AlertIcon,
  ChevronRightIcon,
  ClearIcon,
  CloudIcon,
  CopyIcon,
  DownloadIcon,
  EyeOffIcon,
  InfoIcon,
  LockIcon,
  MoonIcon,
  RefreshIcon,
  SunIcon,
  TrashIcon,
  UndoIcon,
  UploadIcon,
} from './Icons';
import { shouldShowPersistentStorageWarning } from '../engine/round7';
import { getAffectedUserCards, type ChangelogEntry } from '../engine/changelog';
import { buildDiagnosticsReport } from '../engine/diagnostics';
import {
  formatSuggestionCopyText,
  getDefaultSuggestionsState,
  getSuggestFormConfig,
} from '../engine/suggestions';
import {
  GoogleSignInButton,
  SyncStatusChip,
  formatSyncTimestamp,
} from './SyncComponents';

export type StoragePersistStatus = 'unknown' | 'granted' | 'denied';

interface SettingsViewProps {
  meta: MetaDef;
  categories: CategoryDef[];
  generalRules: string[];
  state: PersistedState;
  userCards: UserCard[];
  transactions: Transaction[];
  capAdjustments: CapAdjustmentEntry[];
  canInstallPrompt: boolean;
  isStandalone: boolean;
  isIos: boolean;
  storagePersistStatus: StoragePersistStatus;
  rulesOpen: boolean;
  onOpenRules: () => void;
  onCloseRules: () => void;
  onThemeChange: (theme: ThemeMode) => void;
  onTogglePrivacyMode: (enabled: boolean) => void;
  onUpdateAppLock: (appLock?: AppLockConfig) => void;
  onLockNow: () => void;
  onInstallClick: () => void;
  onImportState: (next: PersistedState) => void;
  onImportFullBackup: (payload: CardPickBackupPayload) => void;
  onBackupCompleted: () => void;
  onDeleteAlias: (word: string) => void;
  syncStatus: SyncStatus;
  syncError: string | null;
  syncNotice: string | null;
  syncBusy: boolean;
  hasPreSyncUndo: boolean;
  preSyncCreatedAt?: number;
  onStartGoogleSignIn: () => void;
  onReconnectGoogle: () => void;
  onSyncNow: () => void;
  onToggleDriveEncryption: () => void;
  onRequestSignOut: () => void;
  onRequestDeleteDriveBackup: () => void;
  onUndoLastSync: () => void;
  suggestionsNotice: string | null;
  suggestionsBusy: boolean;
  isOffline: boolean;
  onToggleSuggestions: (enabled: boolean) => void;
  onDeleteSuggestion: (id: string) => void;
  onSendSuggestionsNow: () => void;
  changelogEntries: ChangelogEntry[];
  hasUnseenWhatsNew: boolean;
  onMarkChangelogSeen: () => void;
}

export function SettingsView({
  meta,
  categories,
  generalRules,
  state,
  userCards,
  transactions,
  capAdjustments,
  canInstallPrompt,
  isStandalone,
  isIos,
  storagePersistStatus,
  rulesOpen,
  onOpenRules,
  onCloseRules,
  onThemeChange,
  onTogglePrivacyMode,
  onUpdateAppLock,
  onLockNow,
  onInstallClick,
  onImportState,
  onImportFullBackup,
  onBackupCompleted,
  onDeleteAlias,
  syncStatus,
  syncError,
  syncNotice,
  syncBusy,
  hasPreSyncUndo,
  preSyncCreatedAt,
  onStartGoogleSignIn,
  onReconnectGoogle,
  onSyncNow,
  onToggleDriveEncryption,
  onRequestSignOut,
  onRequestDeleteDriveBackup,
  onUndoLastSync,
  suggestionsNotice,
  suggestionsBusy,
  isOffline,
  onToggleSuggestions,
  onDeleteSuggestion,
  onSendSuggestionsNow,
  changelogEntries,
  hasUnseenWhatsNew,
  onMarkChangelogSeen,
}: SettingsViewProps) {
  const originSupported = isRegisteredGoogleOrigin();
  const syncMeta = state.sync;
  const suggestionsState = state.suggestions ?? getDefaultSuggestionsState();
  const suggestFormConfigured = Boolean(getSuggestFormConfig());
  const [copySuggestStatus, setCopySuggestStatus] = useState<string | null>(null);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [diagStatus, setDiagStatus] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<BackupPreview | null>(null);
  const [unmatchedStatus, setUnmatchedStatus] = useState<string | null>(null);

  // Phase D: App Lock & Encrypted Backup state
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinStatus, setPinStatus] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);

  const [exportPassphrase, setExportPassphrase] = useState('');
  const [importPassphrase, setImportPassphrase] = useState('');
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const [cryptoBusy, setCryptoBusy] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);

  const categoryLabelMap = new Map(categories.map((c) => [c.id, c.label]));
  const customAliasEntries = Object.entries(state.customAliases ?? {});
  const appLockEnabled = Boolean(state.appLock?.enabled);

  const handleSavePin = async () => {
    setPinError(null);
    setPinStatus(null);
    const clean = pinInput.trim();
    if (!isValidPin(clean)) {
      setPinError('Enter a 4 to 6 digit numeric PIN.');
      return;
    }
    if (clean !== pinConfirm.trim()) {
      setPinError('Both PIN entries must match.');
      return;
    }
    setPinBusy(true);
    try {
      const rec = await hashPin(clean);
      onUpdateAppLock({ enabled: true, ...rec });
      setPinInput('');
      setPinConfirm('');
      setPinStatus('App lock PIN saved. Auto-locks after 1 minute in the background.');
    } catch {
      setPinError('Could not set PIN in this browser.');
    } finally {
      setPinBusy(false);
    }
  };

  const handleRemovePin = () => {
    onUpdateAppLock(undefined);
    setPinInput('');
    setPinConfirm('');
    setPinError(null);
    setPinStatus('App lock disabled.');
  };

  const handleExportJson = async () => {
    setImportStatus(null);
    setCryptoBusy(true);
    try {
      const payload = buildBackupPayload({
        cards: userCards,
        transactions,
        capAdjustments,
        settings: state,
      });
      const pass = exportPassphrase.trim();
      const outputData = pass ? await encryptBackupJson(payload, pass) : payload;
      const blob = new Blob([JSON.stringify(outputData, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pass
        ? `cardpick-encrypted-backup-${meta.data_version}.json`
        : `cardpick-backup-${meta.data_version}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onBackupCompleted();
      if (pass) {
        setImportStatus('Encrypted backup downloaded.');
      }
    } catch {
      setImportStatus('Could not encrypt backup.');
    } finally {
      setCryptoBusy(false);
    }
  };

  const handleExportCsv = () => {
    const csv = exportTransactionsCsv(transactions, userCards, categories);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cardpick-transactions-${meta.data_version}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onBackupCompleted();
  };

  const handleFileChange = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setDecryptError(null);
    setImportPassphrase('');
    try {
      const text = await file.text();
      const preview = parseBackupText(text);
      if (!preview.valid) {
        setImportStatus(COPY.settings.importError);
        setPendingImport(null);
      } else {
        setImportStatus(null);
        setPendingImport(preview);
      }
    } catch {
      setImportStatus(COPY.settings.importError);
    }
    input.value = '';
  };

  const handleDecryptPending = async () => {
    if (!pendingImport?.rawObject) return;
    setDecryptError(null);
    setCryptoBusy(true);
    try {
      const payload = await decryptBackupJson(pendingImport.rawObject, importPassphrase);
      setPendingImport({
        valid: true,
        isEncrypted: false,
        cardsCount: payload.cards.length,
        transactionsCount: payload.transactions.length,
        payload,
      });
      setImportPassphrase('');
    } catch (err) {
      setDecryptError(
        err instanceof Error ? err.message : 'Wrong passphrase or damaged backup file.'
      );
    } finally {
      setCryptoBusy(false);
    }
  };

  const confirmImport = () => {
    if (!pendingImport || pendingImport.isEncrypted) return;
    if (pendingImport.payload) {
      onImportFullBackup(pendingImport.payload);
      setImportStatus(
        `Restored ${pendingImport.cardsCount} cards and ${pendingImport.transactionsCount} transactions`
      );
      setPendingImport(null);
      return;
    }
    if (pendingImport.rawObject) {
      const parsed = pendingImport.rawObject as unknown as PersistedState;
      onImportState({
        ...parsed,
        customAliases:
          parsed.customAliases && typeof parsed.customAliases === 'object'
            ? parsed.customAliases
            : {},
        unmatchedSearches: Array.isArray(parsed.unmatchedSearches)
          ? parsed.unmatchedSearches.filter((s): s is string => typeof s === 'string').slice(0, 50)
          : [],
      });
      setImportStatus(COPY.settings.importSuccess);
      setPendingImport(null);
    }
  };

  const handleCopyUnmatched = async () => {
    const list = state.unmatchedSearches ?? [];
    if (list.length === 0) {
      setUnmatchedStatus(COPY.settings.noUnmatched);
      setTimeout(() => setUnmatchedStatus(null), 2200);
      return;
    }
    const ok = await copyTextWithFallback(list.join('\n'));
    if (ok) {
      setUnmatchedStatus(COPY.settings.unmatchedCopied(list.length));
      setTimeout(() => setUnmatchedStatus(null), 2500);
    }
  };

  return (
    <div class="settings-view">
      <div class="page-head">
        <h1 class="page-title">{COPY.settings.title}</h1>
      </div>

      {/* Privacy & Security */}
      <section class="settings-group">
        <h2 class="section-heading">Privacy &amp; security</h2>

        {shouldShowPersistentStorageWarning({
          storagePersistStatus,
          isStandalone,
          userCards,
          transactions,
        }) && (
          <div class="callout callout--warn storage-warn-callout" role="status">
            <div class="storage-warn-callout__body">
              <AlertIcon size={16} class="callout__icon" />
              <span>
                Your browser may delete CardPick&apos;s data if it runs low on space. Back up to
                Google or export a file to stay safe.
              </span>
            </div>
            <button
              type="button"
              class="btn btn--surface btn--compact"
              onClick={() => {
                document
                  .getElementById('google-sync-heading')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            >
              Back up now
            </button>
          </div>
        )}

        <div class="list-group">
          <div class="list-row">
            <span class="list-row__left">
              <EyeOffIcon size={17} />
              <span>Privacy mode (hide ₹ &amp; last 4)</span>
            </span>
            <label class="toggle-switch" for="toggle-privacy-mode">
              <span class="sr-only">Hide amounts and last 4 digits</span>
              <input
                id="toggle-privacy-mode"
                type="checkbox"
                class="toggle-switch__input"
                checked={Boolean(state.privacyMode)}
                onChange={(e) => onTogglePrivacyMode(e.currentTarget.checked)}
              />
              <span class="toggle-switch__track" aria-hidden="true">
                <span class="toggle-switch__thumb" />
              </span>
            </label>
          </div>
        </div>

        <div class="security-card">
          <div class="security-card__head">
            <span class="list-row__left">
              <LockIcon size={17} />
              <strong>{appLockEnabled ? 'App lock enabled' : 'App lock (optional)'}</strong>
            </span>
            {appLockEnabled && (
              <button type="button" class="btn btn--surface btn--compact" onClick={onLockNow}>
                Lock now
              </button>
            )}
          </div>
          <p class="settings-note" style={{ margin: 0 }}>
            Protect wallet &amp; transactions with a 4–6 digit PIN. Auto-locks after 1 minute in the
            background.
          </p>

          <div class="field-grid-2">
            <div class="field-row">
              <label class="field-label" for="pin-setup-input">
                {appLockEnabled ? 'New PIN (4–6 digits)' : 'PIN (4–6 digits)'}
              </label>
              <input
                id="pin-setup-input"
                type="password"
                inputMode="numeric"
                maxLength={6}
                placeholder="••••"
                class="text-input tabular"
                value={pinInput}
                onInput={(e) =>
                  setPinInput(e.currentTarget.value.replace(/\D/g, '').slice(0, 6))
                }
              />
            </div>
            <div class="field-row">
              <label class="field-label" for="pin-confirm-input">
                Confirm PIN
              </label>
              <input
                id="pin-confirm-input"
                type="password"
                inputMode="numeric"
                maxLength={6}
                placeholder="••••"
                class="text-input tabular"
                value={pinConfirm}
                onInput={(e) =>
                  setPinConfirm(e.currentTarget.value.replace(/\D/g, '').slice(0, 6))
                }
              />
            </div>
          </div>

          {pinError && (
            <p class="util-warning util-warning--strong" role="alert">
              {pinError}
            </p>
          )}
          {pinStatus && (
            <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
              {pinStatus}
            </p>
          )}

          <div class="archived-actions">
            <button
              type="button"
              class="btn btn--primary btn--compact"
              disabled={pinBusy}
              onClick={() => void handleSavePin()}
            >
              {appLockEnabled ? 'Change PIN' : 'Enable PIN lock'}
            </button>
            {appLockEnabled && (
              <button
                type="button"
                class="btn btn--danger btn--compact"
                onClick={handleRemovePin}
              >
                Remove PIN
              </button>
            )}
          </div>
        </div>

        <p class="privacy-statement">
          Your data stays on this phone unless you turn on Google sync. Then it is saved only to
          your own Google Drive, never to our servers.{' '}
          <a href="/privacy.html" target="_blank" rel="noopener noreferrer">
            Privacy policy
          </a>
        </p>
      </section>

      {/* Back up and sync with Google */}
      <section class="settings-group" aria-labelledby="google-sync-heading">
        <h2 id="google-sync-heading" class="section-heading">
          Back up and sync with Google
        </h2>

        <div class="security-card sync-card">
          {!originSupported ? (
            <>
              <div class="callout callout--warn" role="status">
                <AlertIcon size={16} class="callout__icon" />
                <span>Sign-in is not available on this address</span>
              </div>
              <p class="settings-note" style={{ margin: 0 }}>
                Open CardPick on the main app address to connect Google Drive backup and sync. Your
                local cards and offline features continue to work normally here.
              </p>
            </>
          ) : !syncMeta?.enabled ? (
            <>
              <div class="security-card__head">
                <span class="list-row__left">
                  <CloudIcon size={17} />
                  <strong>Sync between devices (optional)</strong>
                </span>
              </div>
              <p class="settings-note" style={{ margin: 0 }}>
                Saves <code>cardpick-backup.json</code> inside a hidden app folder in your own
                Google Drive. CardPick runs no servers and never sees your data.
              </p>
              <GoogleSignInButton
                onClick={onStartGoogleSignIn}
                busy={syncBusy}
              />
              {syncError && (
                <div class="callout callout--warn delete-confirm-box" role="alert">
                  <span>{syncError}</span>
                  {syncError === GOOGLE_AUTH_MESSAGES.missingDriveScope && (
                    <button
                      type="button"
                      class="btn btn--primary btn--compact"
                      disabled={syncBusy}
                      onClick={onStartGoogleSignIn}
                    >
                      Sign in again
                    </button>
                  )}
                </div>
              )}
              {syncNotice && (
                <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
                  {syncNotice}
                </p>
              )}
            </>
          ) : (
            <>
              <div class="sync-account-row">
                <div class="sync-account-row__info">
                  <span class="sync-account-row__email">
                    {syncMeta.email ?? 'Signed in with Google'}
                  </span>
                  <span class="sync-account-row__time tabular">
                    Last synced: {formatSyncTimestamp(syncMeta.lastSyncedAt)}
                  </span>
                </div>
                <SyncStatusChip
                  status={syncStatus}
                  lastSyncedAt={syncMeta.lastSyncedAt}
                  onRetry={onSyncNow}
                  onReconnect={onReconnectGoogle}
                />
              </div>

              <div class="sync-setting-row">
                <span class="list-row__left">
                  <LockIcon size={16} />
                  <span>
                    Encryption: <strong>{syncMeta.encrypted ? 'On (AES-GCM)' : 'Off'}</strong>
                  </span>
                </span>
                <button
                  type="button"
                  class="btn btn--surface btn--compact"
                  disabled={syncBusy}
                  onClick={onToggleDriveEncryption}
                >
                  {syncMeta.encrypted ? 'Turn off' : 'Turn on'}
                </button>
              </div>

              {syncError && (
                <div class="callout callout--warn" role="alert">
                  <AlertIcon size={16} class="callout__icon" />
                  <span>{syncError}</span>
                </div>
              )}

              {syncNotice && (
                <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
                  {syncNotice}
                </p>
              )}

              <div class="sync-actions-grid">
                <button
                  type="button"
                  class="btn btn--primary btn--compact"
                  disabled={syncBusy || syncStatus === 'syncing'}
                  onClick={onSyncNow}
                >
                  <RefreshIcon size={15} class={syncStatus === 'syncing' ? 'sync-spin' : undefined} />
                  <span>{syncStatus === 'syncing' ? 'Syncing...' : 'Sync now'}</span>
                </button>

                <button
                  type="button"
                  class="btn btn--surface btn--compact"
                  disabled={syncBusy}
                  onClick={onRequestSignOut}
                >
                  <span>Sign out</span>
                </button>
              </div>

              {hasPreSyncUndo && (
                <button
                  type="button"
                  class="btn btn--surface btn--compact sync-full-btn"
                  disabled={syncBusy}
                  onClick={onUndoLastSync}
                >
                  <UndoIcon size={15} />
                  <span>
                    Undo last sync
                    {preSyncCreatedAt ? ` (before ${formatSyncTimestamp(preSyncCreatedAt)})` : ''}
                  </span>
                </button>
              )}

              <button
                type="button"
                class="sync-danger-link"
                disabled={syncBusy}
                onClick={onRequestDeleteDriveBackup}
              >
                <TrashIcon size={14} />
                <span>Delete my Drive backup</span>
              </button>
            </>
          )}

          <p class="sync-privacy-footer">
            No analytics or tracking.{' '}
            <a href="/privacy.html" target="_blank" rel="noopener noreferrer">
              Read Privacy Policy
            </a>
          </p>
        </div>
      </section>

      {/* Theme */}
      <section class="settings-group">
        <h2 class="section-heading">{COPY.settings.themeLabel}</h2>
        <div class="segmented segmented--full" role="group" aria-label={COPY.settings.themeLabel}>
          {(['system', 'light', 'dark'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              class={`segmented__btn ${state.theme === mode ? 'is-active' : ''}`}
              aria-pressed={state.theme === mode}
              onClick={() => onThemeChange(mode)}
            >
              {mode === 'light' && <SunIcon size={15} />}
              {mode === 'dark' && <MoonIcon size={15} />}
              <span>
                {mode === 'system'
                  ? COPY.settings.themeSystem
                  : mode === 'light'
                    ? COPY.settings.themeLight
                    : COPY.settings.themeDark}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Install */}
      {!isStandalone && (canInstallPrompt || isIos) && (
        <section class="settings-group">
          <h2 class="section-heading">{COPY.settings.installTitle}</h2>
          <div class="list-group">
            {canInstallPrompt ? (
              <button type="button" class="list-row" onClick={onInstallClick}>
                <span class="list-row__label">{COPY.settings.installButton}</span>
                <DownloadIcon size={17} class="list-row__trailing" />
              </button>
            ) : (
              <div class="list-row list-row--static">
                <span class="list-row__label">{COPY.settings.iosInstallHint}</span>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Card data */}
      <section class="settings-group">
        <h2 class="section-heading">{COPY.settings.freshnessTitle}</h2>
        <dl class="list-group kv-list">
          <div class="list-row list-row--static">
            <dt>{COPY.settings.versionLabel}</dt>
            <dd class="tabular">{meta.data_version}</dd>
          </div>
          <div class="list-row list-row--static">
            <dt>{COPY.settings.verifiedLabel}</dt>
            <dd class="tabular">{meta.last_verified}</dd>
          </div>
        </dl>
      </section>

      {/* Backup & restore */}
      <section class="settings-group">
        <h2 class="section-heading">{COPY.settings.backupTitle}</h2>

        <div class="security-card" style={{ marginBottom: '8px' }}>
          <div class="field-row">
            <label class="field-label" for="export-passphrase-input">
              Encryption passphrase (optional)
            </label>
            <input
              id="export-passphrase-input"
              type="password"
              placeholder="Leave blank for unencrypted JSON"
              class="text-input"
              value={exportPassphrase}
              onInput={(e) => setExportPassphrase(e.currentTarget.value)}
            />
          </div>
          <p class="settings-note" style={{ margin: 0 }}>
            If you set a passphrase, your JSON backup is encrypted on this device with AES-GCM. If
            you forget this passphrase, your backup cannot be recovered.
          </p>
        </div>

        <div class="list-group">
          <button
            type="button"
            class="list-row"
            disabled={cryptoBusy}
            onClick={() => void handleExportJson()}
          >
            <span class="list-row__label">
              {exportPassphrase.trim()
                ? 'Export encrypted backup (JSON)'
                : 'Export all data (JSON)'}
            </span>
            <DownloadIcon size={17} class="list-row__trailing" />
          </button>
          <button type="button" class="list-row" onClick={handleExportCsv}>
            <span class="list-row__label">Export transactions (CSV)</span>
            <DownloadIcon size={17} class="list-row__trailing" />
          </button>
          <button type="button" class="list-row" onClick={() => fileRef.current?.click()}>
            <span class="list-row__label">Import backup (JSON)</span>
            <UploadIcon size={17} class="list-row__trailing" />
          </button>
          <button type="button" class="list-row" onClick={handleCopyUnmatched}>
            <span class="list-row__label">
              {COPY.settings.copyUnmatched}
              {(state.unmatchedSearches?.length ?? 0) > 0
                ? ` (${state.unmatchedSearches.length})`
                : ''}
            </span>
            <CopyIcon size={17} class="list-row__trailing" />
          </button>
        </div>

        {pendingImport && pendingImport.isEncrypted && (
          <div class="callout callout--warn delete-confirm-box" role="alertdialog">
            <span>This backup is encrypted. Enter its passphrase to preview and restore.</span>
            <input
              id="import-passphrase-input"
              type="password"
              placeholder="Backup passphrase"
              class="text-input"
              aria-label="Backup passphrase"
              value={importPassphrase}
              onInput={(e) => setImportPassphrase(e.currentTarget.value)}
            />
            {decryptError && (
              <p class="util-warning util-warning--strong" role="alert">
                {decryptError}
              </p>
            )}
            <div class="archived-actions">
              <button
                type="button"
                class="btn btn--primary btn--compact"
                disabled={cryptoBusy || !importPassphrase}
                onClick={() => void handleDecryptPending()}
              >
                {cryptoBusy ? 'Decrypting...' : 'Decrypt & preview'}
              </button>
              <button
                type="button"
                class="btn btn--surface btn--compact"
                onClick={() => {
                  setPendingImport(null);
                  setDecryptError(null);
                  setImportPassphrase('');
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {pendingImport && !pendingImport.isEncrypted && (
          <div class="callout callout--warn delete-confirm-box" role="alertdialog">
            <span>
              Backup contains {pendingImport.cardsCount} cards, {pendingImport.transactionsCount}{' '}
              transactions. Replace current data?
            </span>
            <div class="archived-actions">
              <button type="button" class="btn btn--primary btn--compact" onClick={confirmImport}>
                Replace data
              </button>
              <button
                type="button"
                class="btn btn--surface btn--compact"
                onClick={() => setPendingImport(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <label class="sr-only" for="import-backup-file">
          {COPY.settings.importButton}
        </label>
        <input
          id="import-backup-file"
          name="importBackup"
          ref={fileRef}
          type="file"
          accept="application/json"
          class="sr-only"
          onChange={handleFileChange}
        />
        {importStatus && (
          <p class="settings-note" role="status">
            {importStatus}
          </p>
        )}
        {unmatchedStatus && (
          <p class="settings-note" role="status">
            {unmatchedStatus}
          </p>
        )}
      </section>

      {/* My words (saved custom aliases) */}
      <section class="settings-group">
        <h2 class="section-heading">{COPY.settings.myWordsTitle}</h2>
        {customAliasEntries.length === 0 ? (
          <p class="settings-note">{COPY.settings.myWordsEmpty}</p>
        ) : (
          <div class="list-group">
            {customAliasEntries.map(([word, catId]) => (
              <div key={word} class="list-row list-row--static">
                <div class="my-word-row">
                  <span class="list-row__label">{toTitleLabel(word)}</span>
                  <span class="my-word-row__cat">{categoryLabelMap.get(catId) ?? catId}</span>
                </div>
                <button
                  type="button"
                  class="icon-btn icon-btn--ghost"
                  aria-label={COPY.settings.removeWord(toTitleLabel(word))}
                  onClick={() => onDeleteAlias(word)}
                >
                  <ClearIcon size={16} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Good to know */}
      <section class="settings-group" aria-labelledby="improve-cardpick-heading">
        <h2 id="improve-cardpick-heading" class="section-heading">
          Help improve CardPick
        </h2>
        <div class="security-card sync-card">
          <div class="list-row list-row--static" style={{ padding: 0, border: 0, background: 'transparent' }}>
            <span class="list-row__label">Allow sending suggestions</span>
            <label class="toggle-switch" for="toggle-suggestions-enabled">
              <span class="sr-only">Allow sending suggestions</span>
              <input
                id="toggle-suggestions-enabled"
                type="checkbox"
                class="toggle-switch__input"
                checked={suggestionsState.enabled}
                onChange={(e) => onToggleSuggestions(e.currentTarget.checked)}
              />
              <span class="toggle-switch__track" aria-hidden="true">
                <span class="toggle-switch__thumb" />
              </span>
            </label>
          </div>
          <p class="settings-note" style={{ margin: 0 }}>
            Off by default. Nothing leaves this phone while off. When turned on, only what you
            explicitly choose to share is sent: unknown words/merchants + category, custom card
            name and reward rules (never nicknames, last 4 digits, limits, dates, notes or
            spending), or wrong-rule reports. Max 10 per day.
          </p>

          {suggestionsState.queue.length > 0 && (
            <div class="list-group" role="list" aria-label="Queued suggestions">
              {suggestionsState.queue.map((item) => (
                <div key={item.id} class="list-row list-row--static" role="listitem">
                  <div class="my-word-row">
                    <span class="list-row__label">
                      <strong>{item.type}</strong>: {item.text}
                    </span>
                    <span class="my-word-row__cat">{item.categoryId ?? 'general'}</span>
                  </div>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    {!suggestFormConfigured && (
                      <button
                        type="button"
                        class="icon-btn icon-btn--ghost"
                        aria-label={`Copy ${item.text}`}
                        onClick={() => {
                          void copyTextWithFallback(formatSuggestionCopyText(item)).then((ok) => {
                            setCopySuggestStatus(ok ? 'Copied suggestion.' : 'Could not copy.');
                            setTimeout(() => setCopySuggestStatus(null), 2200);
                          });
                        }}
                      >
                        <CopyIcon size={15} />
                      </button>
                    )}
                    <button
                      type="button"
                      class="icon-btn icon-btn--ghost"
                      aria-label={`Delete queued suggestion ${item.text}`}
                      onClick={() => onDeleteSuggestion(item.id)}
                    >
                      <ClearIcon size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {suggestionsState.enabled && suggestFormConfigured && (
            <button
              type="button"
              class="btn btn--primary btn--compact"
              disabled={suggestionsBusy || isOffline || suggestionsState.queue.length === 0}
              onClick={onSendSuggestionsNow}
            >
              {suggestionsBusy
                ? 'Sending...'
                : isOffline
                  ? 'Offline — queued'
                  : `Send now (${suggestionsState.queue.length})`}
            </button>
          )}

          {!suggestFormConfigured && (
            <p class="settings-note" style={{ margin: 0 }}>
              Direct form sending is not configured on this build — you can use &ldquo;Copy
              suggestion&rdquo; on any report or queued item instead.
            </p>
          )}

          {(suggestionsNotice || copySuggestStatus) && (
            <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
              {copySuggestStatus ?? suggestionsNotice}
            </p>
          )}
        </div>
      </section>

      {/* Good to know */}
      <section class="settings-group">
        <div class="list-group">
          <button
            type="button"
            class="list-row"
            onClick={() => {
              setWhatsNewOpen(true);
              onMarkChangelogSeen();
            }}
          >
            <span class="list-row__left">
              <InfoIcon size={17} />
              <span>What&apos;s new</span>
              {hasUnseenWhatsNew && (
                <span class="unseen-dot" aria-label="New updates available" />
              )}
            </span>
            <ChevronRightIcon size={17} class="list-row__trailing" />
          </button>
          <button
            type="button"
            class="list-row"
            onClick={() => {
              const report = buildDiagnosticsReport({
                appVersion: '1.0.0',
                cardsDataVersion: meta.data_version,
                searchDataVersion: meta.data_version,
                displayMode: isStandalone ? 'installed' : 'browser',
                storagePersistStatus,
                cardsCount: userCards.filter((c) => !c.archivedAt).length,
                transactionsCount: transactions.length,
                syncStatus,
              });
              void copyTextWithFallback(report).then((ok) => {
                setDiagStatus(
                  ok ? 'Copied diagnostics (no personal data included).' : 'Could not copy.'
                );
                setTimeout(() => setDiagStatus(null), 2600);
              });
            }}
          >
            <span class="list-row__left">
              <CopyIcon size={17} />
              <span>Copy diagnostics</span>
            </span>
            <ChevronRightIcon size={17} class="list-row__trailing" />
          </button>
          <button type="button" class="list-row" onClick={onOpenRules}>
            <span class="list-row__left">
              <InfoIcon size={17} />
              <span>{COPY.settings.goodToKnowButton}</span>
            </span>
            <ChevronRightIcon size={17} class="list-row__trailing" />
          </button>
        </div>
        {diagStatus && (
          <p class="settings-note" role="status" style={{ color: 'var(--ok-text)' }}>
            {diagStatus}
          </p>
        )}
      </section>

      <BottomSheet
        open={whatsNewOpen}
        title="What's new"
        onClose={() => setWhatsNewOpen(false)}
      >
        {changelogEntries.length === 0 ? (
          <p class="settings-note">No rule update notes yet.</p>
        ) : (
          <ul class="why-list">
            {changelogEntries.map((entry) => {
              const affected = getAffectedUserCards(entry, userCards);
              return (
                <li key={`${entry.date}-${entry.title}`} class="why-item">
                  <div class="why-item__top">
                    <span class="why-item__name">{entry.title}</span>
                    <span class="why-item__value tabular changelog-date">{entry.date}</span>
                  </div>
                  <p class="why-item__note">{entry.details}</p>
                  {affected.length > 0 && (
                    <div class="changelog-affected-row">
                      {affected.map((c) => (
                        <span key={c.id} class="changelog-affected-badge">
                          Affects your {c.short || c.nickname}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </BottomSheet>

      <p class="privacy-line">{COPY.settings.privacyLine}</p>

      <BottomSheet
        open={rulesOpen}
        title={COPY.settings.goodToKnowButton}
        onClose={onCloseRules}
      >
        <ul class="why-list">
          {generalRules.map((rule) => (
            <li key={rule} class="why-item">
              <p class="why-item__note">{formatRupeeCopy(rule)}</p>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </div>
  );
}
