import { useRef, useState } from 'preact/hooks';
import { COPY } from '../copy/en';
import type { MetaDef } from '../engine/types';
import type { PersistedState, ThemeMode } from '../state/storage';
import { BottomSheet } from './BottomSheet';

interface SettingsViewProps {
  meta: MetaDef;
  generalRules: string[];
  state: PersistedState;
  canInstallPrompt: boolean;
  isStandalone: boolean;
  isIos: boolean;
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
  onThemeChange,
  onInstallClick,
  onImportState,
}: SettingsViewProps) {
  const [rulesOpen, setRulesOpen] = useState(false);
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
      <h1 class="page-title">{COPY.settings.title}</h1>

      <section class="settings-section">
        <h2 class="section-heading">{COPY.settings.themeLabel}</h2>
        <div class="segmented" role="group" aria-label={COPY.settings.themeLabel}>
          {(['system', 'light', 'dark'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              class={`segmented__btn ${state.theme === mode ? 'is-active' : ''}`}
              aria-pressed={state.theme === mode}
              onClick={() => onThemeChange(mode)}
            >
              {mode === 'system'
                ? COPY.settings.themeSystem
                : mode === 'light'
                  ? COPY.settings.themeLight
                  : COPY.settings.themeDark}
            </button>
          ))}
        </div>
      </section>

      {!isStandalone && (canInstallPrompt || isIos) && (
        <section class="settings-section">
          <h2 class="section-heading">{COPY.settings.installTitle}</h2>
          {canInstallPrompt ? (
            <button type="button" class="btn btn--primary" onClick={onInstallClick}>
              {COPY.settings.installButton}
            </button>
          ) : (
            <p class="settings-note">{COPY.settings.iosInstallHint}</p>
          )}
        </section>
      )}

      <section class="settings-section">
        <h2 class="section-heading">{COPY.settings.freshnessTitle}</h2>
        <dl class="kv-list">
          <div class="kv-row">
            <dt>{COPY.settings.versionLabel}</dt>
            <dd>{meta.data_version}</dd>
          </div>
          <div class="kv-row">
            <dt>{COPY.settings.verifiedLabel}</dt>
            <dd>{meta.last_verified}</dd>
          </div>
        </dl>
      </section>

      <section class="settings-section">
        <h2 class="section-heading">{COPY.settings.backupTitle}</h2>
        <div class="btn-row">
          <button type="button" class="btn" onClick={handleExport}>
            {COPY.settings.exportButton}
          </button>
          <button
            type="button"
            class="btn"
            onClick={() => fileRef.current?.click()}
          >
            {COPY.settings.importButton}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            class="sr-only"
            onChange={handleFileChange}
          />
        </div>
        {importStatus && <p class="settings-note" role="status">{importStatus}</p>}
      </section>

      <section class="settings-section">
        <button type="button" class="btn" onClick={() => setRulesOpen(true)}>
          {COPY.settings.goodToKnowButton}
        </button>
      </section>

      <p class="privacy-line">{COPY.settings.privacyLine}</p>

      <BottomSheet
        open={rulesOpen}
        title={COPY.settings.goodToKnowButton}
        onClose={() => setRulesOpen(false)}
      >
        <ul class="note-list">
          {generalRules.map((rule) => (
            <li key={rule} class="note-item">
              {rule}
            </li>
          ))}
        </ul>
      </BottomSheet>
    </div>
  );
}
