import { useRef, useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import {
  applyAppUpdate,
  checkForAppUpdate,
  getCurrentAppBuildId,
  type UpdateCheckResult,
} from '../engine/appUpdate';
import {
  type BackupPreview,
  type CardPickBackupPayload,
  buildBackupPayload,
  exportTransactionsCsv,
  parseBackupText,
} from '../engine/backup';
import { downloadTextFile } from '../engine/download';
import { getAffectedUserCards, type ChangelogEntry } from '../engine/changelog';
import { copyTextWithFallback } from '../engine/clipboard';
import {
  decryptBackupJson,
  encryptBackupJson,
  hashPin,
  isValidPin,
} from '../engine/crypto';
import { buildDiagnosticsReport } from '../engine/diagnostics';
import { formatRupeeCopy } from '../engine/format';
import {
  clearGeminiKey,
  DEFAULT_GEMINI_MODEL,
  loadGeminiSettings,
  saveGeminiSettings,
  testGeminiApiKey,
} from '../engine/gemini';
import {
  getEffectiveAndroidGoogleClientId,
  GOOGLE_AUTH_MESSAGES,
  hasNativeGoogleAuthBridge,
  isEmbeddedWebView,
  isRegisteredGoogleOrigin,
  saveAndroidGoogleClientId,
} from '../engine/googleAuth';
import { shouldShowPersistentStorageWarning } from '../engine/round7';
import { toTitleLabel } from '../engine/search';
import {
  formatSuggestionCopyText,
  getDefaultSuggestionsState,
  getSuggestFormConfig,
} from '../engine/suggestions';
import type {
  CapAdjustmentEntry,
  CategoryDef,
  MetaDef,
  SyncStatus,
  Transaction,
  UserCard,
} from '../engine/types';
import type { AppLockConfig, PersistedState, ThemeMode } from '../state/storage';
import { BottomSheet } from './BottomSheet';
import { ConfirmModal } from './ConfirmModal';
import {
  AlertIcon,
  ChevronRightIcon,
  ClearIcon,
  CloudIcon,
  CopyIcon,
  DownloadIcon,
  InfoIcon,
  LockIcon,
  MoonIcon,
  RefreshIcon,
  SunIcon,
  TrashIcon,
  UndoIcon,
  UploadIcon,
} from './Icons';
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
  onDeleteUnmatched: (word: string) => void;
  onClearUnmatched: () => void;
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

type SettingsSectionId = 'backup' | 'privacy' | 'appearance' | 'help';

function formatBackupSummary(lastBackupAt?: number, lastSyncedAt?: number): string {
  const best = Math.max(lastBackupAt ?? 0, lastSyncedAt ?? 0);
  if (!best) return 'Not backed up yet';
  const diffMs = Date.now() - best;
  if (diffMs < 86_400_000) return 'Last backed up today';
  return `Last backed up ${new Date(best).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  })}`;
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
  onUpdateAppLock,
  onLockNow,
  onInstallClick,
  onImportState,
  onImportFullBackup,
  onBackupCompleted,
  onDeleteAlias,
  onDeleteUnmatched,
  onClearUnmatched,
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
  const inWebView = isEmbeddedWebView();
  const nativeAuthSupported = hasNativeGoogleAuthBridge();
  const [savedAndroidClientId, setSavedAndroidClientId] = useState(() =>
    getEffectiveAndroidGoogleClientId()
  );
  const [androidClientIdInput, setAndroidClientIdInput] = useState(() =>
    getEffectiveAndroidGoogleClientId()
  );
  const [editNativeClientOpen, setEditNativeClientOpen] = useState(false);
  const [appBackupMsg, setAppBackupMsg] = useState<string | null>(null);
  const nativeAuthReady = nativeAuthSupported && Boolean(savedAndroidClientId.trim());
  const syncMeta = state.sync;
  const suggestionsState = state.suggestions ?? getDefaultSuggestionsState();
  const suggestFormConfigured = Boolean(getSuggestFormConfig());

  // Only the first section (Backup and sync) is open by default to keep Settings calm (~1.3 screens)
  const [openSection, setOpenSection] = useState<SettingsSectionId | null>('backup');
  const [pinFormOpen, setPinFormOpen] = useState(false);
  const [confirmClearUnmatched, setConfirmClearUnmatched] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState(() => loadGeminiSettings().apiKey);
  const [geminiKeyVisible, setGeminiKeyVisible] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<string | null>(null);
  const [geminiError, setGeminiError] = useState<string | null>(null);
  const [geminiTesting, setGeminiTesting] = useState(false);

  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<BackupPreview | null>(null);
  const [unmatchedStatus, setUnmatchedStatus] = useState<string | null>(null);
  const [copySuggestStatus, setCopySuggestStatus] = useState<string | null>(null);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [diagStatus, setDiagStatus] = useState<string | null>(null);
  const [updateState, setUpdateState] = useState<UpdateCheckResult | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateApplying, setUpdateApplying] = useState(false);
  const [helpGuideOpen, setHelpGuideOpen] = useState(false);
  const nativeApkVersion =
    typeof window !== 'undefined' ? window.CardPickNative?.getAppVersion?.() : undefined;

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
  const customAliasEntries = Object.entries(state.customAliases ?? {}).sort((a, b) =>
    a[0].localeCompare(b[0])
  );
  const appLockEnabled = Boolean(state.appLock?.enabled);

  const toggleSection = (id: SettingsSectionId) => {
    setOpenSection((cur) => (cur === id ? null : id));
  };

  const handleSavePin = async () => {
    setPinError(null);
    setPinStatus(null);
    if (!isValidPin(pinInput)) {
      setPinError('Enter a 4 to 6 digit numeric PIN.');
      return;
    }
    if (pinInput !== pinConfirm) {
      setPinError('PIN entries do not match.');
      return;
    }
    setPinBusy(true);
    try {
      const hashed = await hashPin(pinInput);
      onUpdateAppLock({ enabled: true, ...hashed });
      setPinInput('');
      setPinConfirm('');
      setPinStatus('App lock enabled.');
      setPinFormOpen(false);
    } catch {
      setPinError('Could not save PIN on this browser.');
    } finally {
      setPinBusy(false);
    }
  };

  const handleRemovePin = () => {
    onUpdateAppLock(undefined);
    setPinInput('');
    setPinConfirm('');
    setPinError(null);
    setPinStatus('App lock turned off.');
    setPinFormOpen(false);
  };

  const handleExportJson = async () => {
    try {
      const payload = buildBackupPayload({
        cards: userCards,
        transactions,
        capAdjustments,
        settings: state,
      });
      const pass = exportPassphrase.trim();
      let jsonText: string;
      if (pass) {
        setCryptoBusy(true);
        try {
          const encrypted = await encryptBackupJson(payload, pass);
          jsonText = JSON.stringify(encrypted, null, 2);
        } finally {
          setCryptoBusy(false);
        }
      } else {
        jsonText = JSON.stringify(payload, null, 2);
      }

      const filename = `cardpick-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const res = downloadTextFile(filename, 'application/json', jsonText);
      if (!res.ok) {
        setImportStatus(res.error ?? 'Could not save backup file.');
        return;
      }
      onBackupCompleted();
      setImportStatus(
        pass
          ? `Encrypted backup saved (${res.location}).`
          : `Backup saved (${res.location}).`
      );
    } catch {
      setImportStatus('Could not export backup file. Try again.');
    }
  };

  const handleExportCsv = () => {
    const csv = exportTransactionsCsv(transactions, userCards, categories);
    const filename = `cardpick-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    const res = downloadTextFile(filename, 'text/csv;charset=utf-8', csv);
    setImportStatus(
      res.ok ? `Spreadsheet saved (${res.location}).` : (res.error ?? 'Could not save CSV file.')
    );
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

  const backupSummary = formatBackupSummary(state.lastBackupAt, syncMeta?.lastSyncedAt);

  return (
    <div class="settings-view">
      <div class="page-head">
        <h1 class="page-title">{COPY.settings.title}</h1>
      </div>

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
              Your browser may delete CardPick&apos;s data if it runs low on space. Back up to Google
              or export a file to stay safe.
            </span>
          </div>
          <button
            type="button"
            class="btn btn--surface btn--compact"
            onClick={() => setOpenSection('backup')}
          >
            Back up now
          </button>
        </div>
      )}

      {/* 1. Backup and sync (open by default) */}
      <section class="settings-accordion">
        <button
          id="google-sync-heading"
          type="button"
          class="settings-accordion__head"
          aria-expanded={openSection === 'backup'}
          onClick={() => toggleSection('backup')}
        >
          <span class="settings-accordion__title-wrap">
            <strong>Backup and sync</strong>
            <span class="field-helper">{backupSummary}</span>
          </span>
          <ChevronRightIcon
            size={18}
            class={`settings-accordion__chev ${openSection === 'backup' ? 'is-open' : ''}`}
          />
        </button>

        {openSection === 'backup' && (
          <div class="settings-accordion__body">
            {/* Google Sync */}
            <div class="security-card sync-card">
              {!originSupported ? (
                <>
                  <div class="callout callout--warn" role="status">
                    <AlertIcon size={16} class="callout__icon" />
                    <span>Sign-in is not available on this address</span>
                  </div>
                  <p class="settings-note" style={{ margin: 0 }}>
                    Open the main app address to use Google sync.
                  </p>
                </>
              ) : inWebView && !nativeAuthReady && !syncMeta?.enabled ? (
                <>
                  <div class="security-card__head">
                    <span class="list-row__left">
                      <CloudIcon size={17} />
                      <strong>App folder &amp; Google Drive backup</strong>
                    </span>
                  </div>
                  <p class="field-helper" style={{ margin: 0 }}>
                    CardPick keeps an automatic backup file in your phone&apos;s{' '}
                    <strong>Documents/CardPick</strong> folder. Tap below to save a copy straight
                    to your Google Drive app.
                  </p>
                  <div class="sync-actions-grid">
                    <button
                      type="button"
                      class="btn btn--primary btn--compact"
                      onClick={() => {
                        const payload = buildBackupPayload({
                          cards: userCards,
                          transactions,
                          capAdjustments,
                          settings: state,
                        });
                        const json = JSON.stringify(payload, null, 2);
                        const fn = `cardpick-backup-${new Date().toISOString().slice(0, 10)}.json`;
                        if (window.CardPickNative?.shareBackupToDrive) {
                          const r = window.CardPickNative.shareBackupToDrive(fn, json);
                          setAppBackupMsg(
                            r.startsWith('OK:')
                              ? `Opened ${r.slice(3)} to save ${fn}.`
                              : r.replace(/^ERR:/, '')
                          );
                        } else {
                          const dl = downloadTextFile(fn, 'application/json', json);
                          setAppBackupMsg(dl.ok ? `Saved ${dl.location}.` : (dl.error ?? 'Failed.'));
                        }
                      }}
                    >
                      Save to Google Drive
                    </button>
                    <button
                      type="button"
                      class="btn btn--surface btn--compact"
                      onClick={() => {
                        const payload = buildBackupPayload({
                          cards: userCards,
                          transactions,
                          capAdjustments,
                          settings: state,
                        });
                        const json = JSON.stringify(payload, null, 2);
                        if (window.CardPickNative?.autoSaveAppBackup) {
                          const r = window.CardPickNative.autoSaveAppBackup(json);
                          setAppBackupMsg(
                            r.startsWith('OK:')
                              ? `Mirrored to ${r.slice(3)}.`
                              : r.replace(/^ERR:/, '')
                          );
                        } else {
                          const dl = downloadTextFile('cardpick-backup.json', 'application/json', json);
                          setAppBackupMsg(dl.ok ? `Saved ${dl.location}.` : (dl.error ?? 'Failed.'));
                        }
                      }}
                    >
                      Save to app folder
                    </button>
                  </div>
                  {appBackupMsg && (
                    <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
                      {appBackupMsg}
                    </p>
                  )}

                  <div style={{ borderTop: '1px solid var(--hairline)', paddingTop: '12px' }} class="form-stack">
                    <div class="field-row" style={{ margin: 0 }}>
                      <label class="field-label" for="android-oauth-client-id">
                        Android OAuth Client ID (for Google Sign-In)
                      </label>
                      {nativeAuthSupported ? (
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input
                            id="android-oauth-client-id"
                            type="text"
                            class="text-input"
                            placeholder="123456-abc.apps.googleusercontent.com"
                            aria-label="Android OAuth Client ID"
                            value={androidClientIdInput}
                            onInput={(e) => setAndroidClientIdInput(e.currentTarget.value)}
                          />
                          <button
                            type="button"
                            class="btn btn--primary btn--compact"
                            disabled={!androidClientIdInput.trim()}
                            onClick={() => {
                              const cleaned = androidClientIdInput.trim();
                              if (cleaned.startsWith('GOCSPX-')) {
                                setAppBackupMsg('That looks like a Client Secret. Paste the Client ID ending in .apps.googleusercontent.com.');
                                return;
                              }
                              if (!cleaned.endsWith('.apps.googleusercontent.com')) {
                                setAppBackupMsg('Client ID should end with .apps.googleusercontent.com');
                                return;
                              }
                              saveAndroidGoogleClientId(cleaned);
                              setSavedAndroidClientId(cleaned);
                              setAndroidClientIdInput(cleaned);
                              setEditNativeClientOpen(false);
                              setAppBackupMsg('Android Google Sign-In enabled! Tap Sign in with Google.');
                            }}
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <div class="callout callout--warn" role="status">
                          <AlertIcon size={16} class="callout__icon" />
                          <span>
                            Install the latest <strong>CardPick.apk (v1.3.1)</strong> to paste your
                            Android Client ID and turn on automatic Google Sign-In.
                          </span>
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span class="field-helper" style={{ margin: 0, fontSize: '0.72rem' }}>
                        Package: <code>app.cardpick.android</code>
                      </span>
                      <button
                        type="button"
                        class="text-btn"
                        style={{ padding: 0, minHeight: '28px', fontSize: '0.75rem' }}
                        onClick={() => {
                          void copyTextWithFallback(
                            '86:40:F2:9B:C4:E3:3E:F7:41:72:9E:C5:8B:F8:B5:CA:57:62:11:AB'
                          ).then((ok) =>
                            setAppBackupMsg(ok ? 'Copied SHA-1 fingerprint.' : 'Could not copy SHA-1.')
                          );
                        }}
                      >
                        Copy SHA-1
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    class="btn btn--surface btn--compact"
                    onClick={() => {
                      const url = 'https://personalcardpick.vercel.app/';
                      if (window.CardPickNative?.openExternal) {
                        window.CardPickNative.openExternal(url);
                      } else {
                        window.open(url, '_blank', 'noopener,noreferrer');
                      }
                    }}
                  >
                    Open in Chrome for web Google sync
                  </button>
                </>
              ) : !syncMeta?.enabled ? (
                <>
                  <div class="security-card__head">
                    <span class="list-row__left">
                      <CloudIcon size={17} />
                      <strong>Google Drive sync</strong>
                    </span>
                  </div>
                  <p class="field-helper">
                    Keeps an encrypted copy in your own private Drive space.
                  </p>
                  <GoogleSignInButton onClick={onStartGoogleSignIn} busy={syncBusy} />
                  {inWebView && nativeAuthSupported && (
                    <div class="form-stack" style={{ gap: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span class="field-helper" style={{ margin: 0, fontSize: '0.72rem' }}>
                          Android ID: <code>{savedAndroidClientId.slice(0, 12)}…googleusercontent.com</code>
                        </span>
                        <button
                          type="button"
                          class="text-btn"
                          style={{ padding: 0, minHeight: '28px', fontSize: '0.75rem' }}
                          onClick={() => setEditNativeClientOpen((v) => !v)}
                        >
                          {editNativeClientOpen ? 'Hide' : 'Change ID'}
                        </button>
                      </div>
                      {editNativeClientOpen && (
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input
                            type="text"
                            class="text-input"
                            placeholder="123456-abc.apps.googleusercontent.com"
                            aria-label="Edit Android OAuth Client ID"
                            value={androidClientIdInput}
                            onInput={(e) => setAndroidClientIdInput(e.currentTarget.value)}
                          />
                          <button
                            type="button"
                            class="btn btn--surface btn--compact"
                            onClick={() => {
                              const cleaned = saveAndroidGoogleClientId(androidClientIdInput);
                              setSavedAndroidClientId(cleaned);
                              setAndroidClientIdInput(cleaned);
                              setEditNativeClientOpen(false);
                              setAppBackupMsg(cleaned ? 'Updated Android Client ID.' : 'Cleared Client ID.');
                            }}
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {appBackupMsg && (
                    <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
                      {appBackupMsg}
                    </p>
                  )}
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
                        Encryption: <strong>{syncMeta.encrypted ? 'On' : 'Off'}</strong>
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

                  {syncStatus === 'idle' && !syncError && (
                    <p class="field-helper" style={{ margin: 0 }}>
                      For security, CardPick keeps your Google sign-in in memory only. Tap Sync now
                      whenever you want to back up or sync after reopening the app.
                    </p>
                  )}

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
                      <RefreshIcon
                        size={15}
                        class={syncStatus === 'syncing' ? 'sync-spin' : undefined}
                      />
                      <span>{syncStatus === 'syncing' ? 'Syncing...' : 'Sync now'}</span>
                    </button>
                    <button
                      type="button"
                      class="btn btn--surface btn--compact"
                      disabled={syncBusy}
                      onClick={onRequestSignOut}
                    >
                      Sign out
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
            </div>

              <div class="callout callout--info" role="note" style={{ marginBottom: '4px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%' }}>
                  <span style={{ fontSize: '0.8125rem' }}>
                    <strong>Separate storage:</strong> The Android app and the Chrome app keep
                    separate local data on your phone.
                  </span>
                  <button
                    type="button"
                    class="text-btn"
                    style={{ alignSelf: 'flex-start', padding: 0, minHeight: '28px', fontSize: '0.8125rem' }}
                    onClick={() => {
                      const el = document.getElementById('export-import-file-group');
                      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                  >
                    Export or import to move data &darr;
                  </button>
                </div>
              </div>

            {/* File Backup & Restore */}
            <div id="export-import-file-group" class="list-group">
              <button
                type="button"
                class="list-row"
                disabled={cryptoBusy}
                onClick={() => void handleExportJson()}
              >
                <span class="list-row__label">
                  {exportPassphrase.trim() ? 'Export encrypted backup' : 'Export backup file'}
                </span>
                <DownloadIcon size={17} class="list-row__trailing" />
              </button>
              <button type="button" class="list-row" onClick={handleExportCsv}>
                <span class="list-row__label">Export spending spreadsheet</span>
                <DownloadIcon size={17} class="list-row__trailing" />
              </button>
              <button type="button" class="list-row" onClick={() => fileRef.current?.click()}>
                <span class="list-row__label">Import backup file</span>
                <UploadIcon size={17} class="list-row__trailing" />
              </button>
            </div>

            <div class="field-row">
              <label class="field-label" for="export-passphrase-input">
                File backup passphrase (optional)
              </label>
              <input
                id="export-passphrase-input"
                type="password"
                placeholder="Leave blank for plain backup"
                class="text-input hint-input"
                value={exportPassphrase}
                onInput={(e) => setExportPassphrase(e.currentTarget.value)}
              />
            </div>

            <ConfirmModal
              open={Boolean(pendingImport && pendingImport.isEncrypted)}
              title="Unlock encrypted backup"
              message="Enter the passphrase you used when exporting this backup."
              cancelLabel="Cancel"
              onCancel={() => {
                setPendingImport(null);
                setDecryptError(null);
                setImportPassphrase('');
              }}
            >
              <div class="field-row">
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
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={cryptoBusy || !importPassphrase}
                  onClick={() => void handleDecryptPending()}
                >
                  {cryptoBusy ? 'Decrypting...' : 'Unlock'}
                </button>
              </div>
            </ConfirmModal>

            <ConfirmModal
              open={Boolean(pendingImport && !pendingImport.isEncrypted)}
              title="Replace current data?"
              message={
                pendingImport && !pendingImport.isEncrypted
                  ? `Backup has ${pendingImport.cardsCount} cards and ${pendingImport.transactionsCount} transactions. Replace current data?`
                  : ''
              }
              confirmLabel="Replace data"
              cancelLabel="Cancel"
              danger
              onConfirm={confirmImport}
              onCancel={() => setPendingImport(null)}
            />

            <label class="sr-only" for="import-backup-file">
              Import backup file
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
              <p class="settings-note" role="status" style={{ margin: 0 }}>
                {importStatus}
              </p>
            )}
          </div>
        )}
      </section>

      {/* 2. Privacy and security (collapsed) */}
      <section class="settings-accordion">
        <button
          type="button"
          class="settings-accordion__head"
          aria-expanded={openSection === 'privacy'}
          onClick={() => toggleSection('privacy')}
        >
          <span class="settings-accordion__title-wrap">
            <strong>Privacy and security</strong>
            <span class="field-helper">
              {appLockEnabled ? 'PIN lock on' : 'Optional PIN lock'}
            </span>
          </span>
          <ChevronRightIcon
            size={18}
            class={`settings-accordion__chev ${openSection === 'privacy' ? 'is-open' : ''}`}
          />
        </button>

        {openSection === 'privacy' && (
          <div class="settings-accordion__body">
            <div class="security-card">
              <div class="security-card__head">
                <span class="list-row__left">
                  <LockIcon size={17} />
                  <strong>{appLockEnabled ? 'App lock enabled' : 'App lock'}</strong>
                </span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {appLockEnabled && (
                    <button type="button" class="btn btn--surface btn--compact" onClick={onLockNow}>
                      Lock
                    </button>
                  )}
                  <button
                    type="button"
                    class="btn btn--primary btn--compact"
                    onClick={() => setPinFormOpen((p) => !p)}
                  >
                    {pinFormOpen ? 'Close' : appLockEnabled ? 'Change PIN' : 'Set up PIN'}
                  </button>
                </div>
              </div>
              <p class="field-helper">Auto-locks after 1 minute in the background.</p>

              {pinFormOpen && (
                <div class="form-stack">
                  <div class="field-grid-2">
                    <div class="field-row">
                      <label class="field-label" for="pin-setup-input">
                        PIN (4–6 digits)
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
                  <div class="archived-actions">
                    <button
                      type="button"
                      class="btn btn--primary btn--compact"
                      disabled={pinBusy}
                      onClick={() => void handleSavePin()}
                    >
                      Save PIN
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
              )}

              {pinStatus && (
                <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
                  {pinStatus}
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 3. Appearance (collapsed) */}
      <section class="settings-accordion">
        <button
          type="button"
          class="settings-accordion__head"
          aria-expanded={openSection === 'appearance'}
          onClick={() => toggleSection('appearance')}
        >
          <span class="settings-accordion__title-wrap">
            <strong>Appearance</strong>
            <span class="field-helper">
              Theme: {state.theme === 'system' ? 'System' : state.theme === 'light' ? 'Light' : 'Dark'}
            </span>
          </span>
          <ChevronRightIcon
            size={18}
            class={`settings-accordion__chev ${openSection === 'appearance' ? 'is-open' : ''}`}
          />
        </button>

        {openSection === 'appearance' && (
          <div class="settings-accordion__body">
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
            {!isStandalone && (canInstallPrompt || isIos) && (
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
            )}
          </div>
        )}
      </section>

      {/* 4. Help and data (collapsed) */}
      <section class="settings-accordion">
        <button
          type="button"
          class="settings-accordion__head"
          aria-expanded={openSection === 'help'}
          onClick={() => toggleSection('help')}
        >
          <span class="settings-accordion__title-wrap">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <strong>Help and data</strong>
              {hasUnseenWhatsNew && (
                <span class="unseen-dot" aria-label="New updates available" />
              )}
            </span>
            <span class="field-helper">Updates, saved words, suggestions &amp; diagnostics</span>
          </span>
          <ChevronRightIcon
            size={18}
            class={`settings-accordion__chev ${openSection === 'help' ? 'is-open' : ''}`}
          />
        </button>

        {openSection === 'help' && (
          <div class="settings-accordion__body">
            <div class="list-group">
              <button
                type="button"
                class="list-row"
                disabled={updateChecking || updateApplying}
                onClick={() => {
                  setUpdateChecking(true);
                  void checkForAppUpdate()
                    .then((res) => setUpdateState(res))
                    .finally(() => setUpdateChecking(false));
                }}
              >
                <span class="list-row__left">
                  <RefreshIcon size={17} class={updateChecking ? 'sync-spin' : undefined} />
                  <span>
                    {updateChecking ? 'Checking for updates...' : 'Check for update'}
                    <span class="field-helper" style={{ display: 'block', margin: 0 }}>
                      Web build: {getCurrentAppBuildId()}
                      {inWebView
                        ? ` · APK: ${nativeApkVersion ? `v${nativeApkVersion}` : 'older (update APK)'}`
                        : ' · Chrome PWA'}
                    </span>
                  </span>
                </span>
                <ChevronRightIcon size={17} class="list-row__trailing" />
              </button>
              {updateState && (
                <div
                  class={`callout ${
                    updateState.status === 'update_available'
                      ? 'callout--perk'
                      : updateState.status === 'offline' || updateState.status === 'error'
                        ? 'callout--warn'
                        : 'callout--info'
                  }`}
                  role="status"
                  style={{
                    margin: '8px 12px',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <span>{updateState.message}</span>
                  {updateState.status === 'update_available' && (
                    <button
                      type="button"
                      class="btn btn--primary btn--compact"
                      disabled={updateApplying}
                      onClick={() => {
                        setUpdateApplying(true);
                        void applyAppUpdate();
                      }}
                    >
                      {updateApplying ? 'Updating...' : 'Update now'}
                    </button>
                  )}
                </div>
              )}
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
              <button type="button" class="list-row" onClick={handleCopyUnmatched}>
                <span class="list-row__label">
                  Copy unmatched searches
                  {(state.unmatchedSearches?.length ?? 0) > 0
                    ? ` (${state.unmatchedSearches.length})`
                    : ''}
                </span>
                <CopyIcon size={17} class="list-row__trailing" />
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
                      ok ? 'Copied diagnostics (no personal data).' : 'Could not copy.'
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
              <a
                href="/privacy.html"
                target="_blank"
                rel="noopener noreferrer"
                class="list-row"
                style={{ textDecoration: 'none', color: 'inherit' }}
              >
                <span class="list-row__label">Privacy policy</span>
                <ChevronRightIcon size={17} class="list-row__trailing" />
              </a>
              <div class="list-row list-row--static">
                <span class="list-row__label">About CardPick</span>
                <span class="field-helper tabular">
                  v1.0.0 · Data {meta.data_version} · Checked {meta.last_verified}
                </span>
              </div>
            </div>

            {unmatchedStatus && (
              <p class="settings-note" role="status" style={{ margin: 0 }}>
                {unmatchedStatus}
              </p>
            )}
            {diagStatus && (
              <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
                {diagStatus}
              </p>
            )}

            {/* Setup & Help Guide for New Users */}
            <div class="security-card" style={{ gap: '8px' }}>
              <button
                type="button"
                class="list-row list-row--static"
                style={{ padding: 0, border: 0, background: 'transparent', cursor: 'pointer', width: '100%' }}
                aria-expanded={helpGuideOpen}
                onClick={() => setHelpGuideOpen((v) => !v)}
              >
                <strong>Setup &amp; Help guide</strong>
                <ChevronRightIcon
                  size={17}
                  class={`settings-accordion__chev ${helpGuideOpen ? 'is-open' : ''}`}
                />
              </button>
              {helpGuideOpen && (
                <div class="form-stack" style={{ fontSize: '0.8125rem', gap: '10px' }}>
                  <div>
                    <strong>1. Chrome PWA vs Android APK</strong>
                    <p class="field-helper" style={{ margin: '2px 0 0' }}>
                      The <strong>Chrome PWA</strong> gives Google Drive sync with zero install warnings.
                      The <strong>Android APK</strong> adds automatic SMS &amp; bank notification logging
                      plus local app-folder backups in <code>Documents/CardPick</code> and{' '}
                      <code>Android/data/app.cardpick.android/files/CardPick</code>.
                    </p>
                  </div>
                  <div>
                    <strong>2. Allowing SMS / Notification access (Android 13–15)</strong>
                    <p class="field-helper" style={{ margin: '2px 0 0' }}>
                      If Android says <em>&ldquo;App was denied access to SMS&rdquo;</em>, open phone{' '}
                      <strong>Settings &rarr; Apps &rarr; CardPick &rarr; &#8942; (top right) &rarr; Allow restricted settings</strong>,
                      then allow SMS and enable <strong>CardPick Bank Alert Reader</strong> inside
                      My cards &rarr; Import SMS.
                    </p>
                  </div>
                  <div>
                    <strong>3. Google Drive sync (APK one-time setup)</strong>
                    <p class="field-helper" style={{ margin: '2px 0 0' }}>
                      On the APK, paste your Android OAuth Client ID (package{' '}
                      <code>app.cardpick.android</code>) in <strong>Backup and sync</strong>, tap{' '}
                      <strong>Save</strong>, and sign in once. CardPick stores your refresh token in
                      encrypted Android Keystore and syncs automatically thereafter.
                    </p>
                  </div>
                  <div>
                    <strong>4. Gemini AI Assistant (optional)</strong>
                    <p class="field-helper" style={{ margin: '2px 0 0' }}>
                      Consumer Gemini app plans do not cover API calls from third-party apps. Create a free API key at{' '}
                      <strong>aistudio.google.com/apikey</strong> and paste it below. If live web search
                      hits free-tier quota, CardPick automatically falls back to its built-in reward engine.
                    </p>
                  </div>
                  <div>
                    <strong>5. How updates work</strong>
                    <p class="field-helper" style={{ margin: '2px 0 0' }}>
                      Screens, card rules, and fixes update <strong>automatically</strong> via the web
                      build above. Native Android features (SMS reader, notifications, OAuth) require
                      installing the latest <code>CardPick.apk</code> file.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Unmatched searches */}
            <div class="security-card">
              <div class="list-row list-row--static" style={{ padding: 0, border: 0, background: 'transparent' }}>
                <strong>
                  Unmatched searches
                  {(state.unmatchedSearches?.length ?? 0) > 0
                    ? ` (${state.unmatchedSearches.length})`
                    : ''}
                </strong>
                {(state.unmatchedSearches?.length ?? 0) > 1 && (
                  <button
                    type="button"
                    class="text-btn"
                    style={{ minHeight: '32px', padding: '0 4px', fontSize: '0.8125rem' }}
                    onClick={() => setConfirmClearUnmatched(true)}
                  >
                    Clear all
                  </button>
                )}
              </div>
              {(state.unmatchedSearches?.length ?? 0) === 0 ? (
                <p class="field-helper">Words CardPick didn&apos;t recognise appear here.</p>
              ) : (
                <div class="list-group" role="list" aria-label="Unmatched searches">
                  {state.unmatchedSearches.map((word) => (
                    <div key={word} class="list-row list-row--static" role="listitem">
                      <span class="list-row__label">{word}</span>
                      <button
                        type="button"
                        class="icon-btn icon-btn--ghost"
                        aria-label={`Delete unmatched search ${word}`}
                        onClick={() => onDeleteUnmatched(word)}
                      >
                        <ClearIcon size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <ConfirmModal
              open={confirmClearUnmatched}
              title="Clear unmatched searches?"
              message="Remove all saved unmatched search words permanently?"
              confirmLabel="Clear all"
              cancelLabel="Cancel"
              danger
              onConfirm={() => {
                onClearUnmatched();
                setConfirmClearUnmatched(false);
              }}
              onCancel={() => setConfirmClearUnmatched(false)}
            />

            {/* Words I taught CardPick */}
            <div class="security-card">
              <strong>Words I taught CardPick</strong>
              {customAliasEntries.length === 0 ? (
                <p class="field-helper">Words you pick for unknown shops appear here.</p>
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
            </div>

            {/* AI Assistant (Gemini) */}
            <div class="security-card sync-card">
              <strong>AI Assistant (Gemini)</strong>
              <p class="field-helper" style={{ margin: 0 }}>
                Consumer Gemini app subscriptions don&apos;t cover API calls from third-party apps
                or websites. To enable AI inside CardPick, create a{' '}
                <strong>free Gemini API key</strong> at{' '}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--ok-text)' }}
                >
                  aistudio.google.com/apikey
                </a>{' '}
                and paste it below. Stored on your phone only (never backed up or sent to us).
              </p>
              <div class="field-row">
                <label class="field-label" for="gemini-api-key">
                  Gemini API key
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {geminiKeyVisible ? (
                    <input
                      id="gemini-api-key"
                      class="text-input hint-input"
                      type="text"
                      autoComplete="off"
                      placeholder="e.g. AQ... or AIza..."
                      value={geminiKeyInput}
                      onInput={(e) => {
                        setGeminiKeyInput(e.currentTarget.value);
                        setGeminiStatus(null);
                        setGeminiError(null);
                      }}
                    />
                  ) : (
                    <input
                      id="gemini-api-key"
                      class="text-input hint-input"
                      type="password"
                      autoComplete="off"
                      placeholder="e.g. AQ... or AIza..."
                      value={geminiKeyInput}
                      onInput={(e) => {
                        setGeminiKeyInput(e.currentTarget.value);
                        setGeminiStatus(null);
                        setGeminiError(null);
                      }}
                    />
                  )}
                  <button
                    type="button"
                    class="btn btn--surface btn--compact"
                    onClick={() => setGeminiKeyVisible((v) => !v)}
                  >
                    {geminiKeyVisible ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>
              {geminiStatus && (
                <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
                  {geminiStatus}
                </p>
              )}
              {geminiError && (
                <p class="util-warning util-warning--strong" role="alert" style={{ margin: 0 }}>
                  {geminiError}
                </p>
              )}
              <div class="sync-actions-grid">
                <button
                  type="button"
                  class="btn btn--primary btn--compact"
                  onClick={() => {
                    const existingModel = loadGeminiSettings().model;
                    const modelToSave =
                      existingModel && existingModel !== 'gemini-2.5-flash'
                        ? existingModel
                        : DEFAULT_GEMINI_MODEL;
                    saveGeminiSettings({ apiKey: geminiKeyInput, model: modelToSave });
                    setGeminiError(null);
                    setGeminiStatus(geminiKeyInput.trim() ? 'API key saved on this phone.' : 'Key cleared.');
                  }}
                >
                  Save key
                </button>
                <button
                  type="button"
                  class="btn btn--surface btn--compact"
                  disabled={geminiTesting || !geminiKeyInput.trim()}
                  onClick={() => {
                    setGeminiTesting(true);
                    setGeminiStatus(null);
                    setGeminiError(null);
                    void testGeminiApiKey(geminiKeyInput, loadGeminiSettings().model)
                      .then((res) => {
                        setGeminiStatus(`Connected to Gemini (${res.model})! Key saved.`);
                      })
                      .catch((err) => {
                        setGeminiError(err instanceof Error ? err.message : 'Test failed.');
                      })
                      .finally(() => setGeminiTesting(false));
                  }}
                >
                  {geminiTesting ? 'Testing...' : 'Test key'}
                </button>
              </div>
              {geminiKeyInput.trim() && (
                <button
                  type="button"
                  class="sync-danger-link"
                  onClick={() => {
                    clearGeminiKey();
                    setGeminiKeyInput('');
                    setGeminiStatus('Gemini API key removed.');
                    setGeminiError(null);
                  }}
                >
                  <TrashIcon size={14} />
                  <span>Remove API key</span>
                </button>
              )}
            </div>

            {/* Help improve CardPick */}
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
              <p class="field-helper">
                Off by default. Shares only what you choose to send, never personal details. Max 10
                per day.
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

              {(suggestionsNotice || copySuggestStatus) && (
                <p class="settings-note" role="status" style={{ margin: 0, color: 'var(--ok-text)' }}>
                  {copySuggestStatus ?? suggestionsNotice}
                </p>
              )}
            </div>
          </div>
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
