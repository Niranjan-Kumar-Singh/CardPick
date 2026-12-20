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
import { formatRupeeCopy } from '../engine/format';
import { toTitleLabel } from '../engine/search';
import type {
  CapAdjustmentEntry,
  CategoryDef,
  MetaDef,
  Transaction,
  UserCard,
} from '../engine/types';
import type { PersistedState, ThemeMode } from '../state/storage';
import { BottomSheet } from './BottomSheet';
import {
  ChevronRightIcon,
  ClearIcon,
  CopyIcon,
  DownloadIcon,
  InfoIcon,
  MoonIcon,
  SunIcon,
  UploadIcon,
} from './Icons';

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
  rulesOpen: boolean;
  onOpenRules: () => void;
  onCloseRules: () => void;
  onThemeChange: (theme: ThemeMode) => void;
  onInstallClick: () => void;
  onImportState: (next: PersistedState) => void;
  onImportFullBackup: (payload: CardPickBackupPayload) => void;
  onBackupCompleted: () => void;
  onDeleteAlias: (word: string) => void;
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
  rulesOpen,
  onOpenRules,
  onCloseRules,
  onThemeChange,
  onInstallClick,
  onImportState,
  onImportFullBackup,
  onBackupCompleted,
  onDeleteAlias,
}: SettingsViewProps) {
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<BackupPreview | null>(null);
  const [unmatchedStatus, setUnmatchedStatus] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const categoryLabelMap = new Map(categories.map((c) => [c.id, c.label]));
  const customAliasEntries = Object.entries(state.customAliases ?? {});

  const handleExportJson = () => {
    const payload = buildBackupPayload({
      cards: userCards,
      transactions,
      capAdjustments,
      settings: state,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cardpick-backup-${meta.data_version}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onBackupCompleted();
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

  const confirmImport = () => {
    if (!pendingImport) return;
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
        <div class="list-group">
          <button type="button" class="list-row" onClick={handleExportJson}>
            <span class="list-row__label">Export all data (JSON)</span>
            <DownloadIcon size={17} class="list-row__trailing" />
          </button>
          <button type="button" class="list-row" onClick={handleExportCsv}>
            <span class="list-row__label">Export transactions (CSV)</span>
            <DownloadIcon size={17} class="list-row__trailing" />
          </button>
          <button
            type="button"
            class="list-row"
            onClick={() => fileRef.current?.click()}
          >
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

        {pendingImport && (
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
        {importStatus && <p class="settings-note" role="status">{importStatus}</p>}
        {unmatchedStatus && <p class="settings-note" role="status">{unmatchedStatus}</p>}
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
                  <span class="my-word-row__cat">
                    {categoryLabelMap.get(catId) ?? catId}
                  </span>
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
      <section class="settings-group">
        <div class="list-group">
          <button type="button" class="list-row" onClick={onOpenRules}>
            <span class="list-row__left">
              <InfoIcon size={17} />
              <span>{COPY.settings.goodToKnowButton}</span>
            </span>
            <ChevronRightIcon size={17} class="list-row__trailing" />
          </button>
        </div>
      </section>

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
