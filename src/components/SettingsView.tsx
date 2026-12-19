import { useRef, useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import { formatRupeeCopy } from '../engine/format';
import type { MetaDef } from '../engine/types';
import type { PersistedState, ThemeMode } from '../state/storage';
import { BottomSheet } from './BottomSheet';
import {
  ChevronRightIcon,
  DownloadIcon,
  InfoIcon,
  MoonIcon,
  SunIcon,
  UploadIcon,
} from './Icons';

interface SettingsViewProps {
  meta: MetaDef;
  generalRules: string[];
  state: PersistedState;
  canInstallPrompt: boolean;
  isStandalone: boolean;
  isIos: boolean;
  rulesOpen: boolean;
  onOpenRules: () => void;
  onCloseRules: () => void;
  onThemeChange: (theme: ThemeMode) => void;
  onInstallClick: () => void;
  onImportState: (next: PersistedState) => void;
}

export function SettingsView({
  meta,
  generalRules,
  state,
  canInstallPrompt,
  isStandalone,
  isIos,
  rulesOpen,
  onOpenRules,
  onCloseRules,
  onThemeChange,
  onInstallClick,
  onImportState,
}: SettingsViewProps) {
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cardpick-backup-${meta.data_version}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as PersistedState;
      if (parsed.version !== 1 || typeof parsed.enabledCards !== 'object') {
        throw new Error('Invalid');
      }
      onImportState(parsed);
      setImportStatus(COPY.settings.importSuccess);
    } catch {
      setImportStatus(COPY.settings.importError);
    }
    input.value = '';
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
          <button type="button" class="list-row" onClick={handleExport}>
            <span class="list-row__label">{COPY.settings.exportButton}</span>
            <DownloadIcon size={17} class="list-row__trailing" />
          </button>
          <button
            type="button"
            class="list-row"
            onClick={() => fileRef.current?.click()}
          >
            <span class="list-row__label">{COPY.settings.importButton}</span>
            <UploadIcon size={17} class="list-row__trailing" />
          </button>
        </div>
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
