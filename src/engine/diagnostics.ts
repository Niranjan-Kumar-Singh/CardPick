export const DIAGNOSTIC_STORAGE_KEY = 'cardpick.diagnostics.v1';
export const MAX_DIAGNOSTIC_ERRORS = 10;

export interface DiagnosticEntry {
  at: number;
  code: string;
  message: string;
}

/** Strip anything resembling emails, URLs, tokens, or 6+ digit runs / card numbers / amounts. */
export function sanitizeDiagnosticText(input: string): string {
  return String(input ?? '')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[email]')
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/ya29\.[A-Za-z0-9._-]+/g, '[token]')
    .replace(/\b\d{6,}\b/g, '[digits]')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 140);
}

let memoryErrors: DiagnosticEntry[] = [];

export function getDiagnosticErrors(): DiagnosticEntry[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(DIAGNOSTIC_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          return parsed
            .filter(
              (item): item is DiagnosticEntry =>
                Boolean(item) &&
                typeof item === 'object' &&
                typeof (item as DiagnosticEntry).at === 'number' &&
                typeof (item as DiagnosticEntry).code === 'string' &&
                typeof (item as DiagnosticEntry).message === 'string'
            )
            .slice(0, MAX_DIAGNOSTIC_ERRORS);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
  return memoryErrors.slice(0, MAX_DIAGNOSTIC_ERRORS);
}

export function recordDiagnosticError(code: string, message: string, nowMs: number = Date.now()): void {
  const entry: DiagnosticEntry = {
    at: nowMs,
    code: sanitizeDiagnosticText(code || 'ERROR').slice(0, 32),
    message: sanitizeDiagnosticText(message || 'Unknown error'),
  };
  const next = [entry, ...getDiagnosticErrors()].slice(0, MAX_DIAGNOSTIC_ERRORS);
  memoryErrors = next;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DIAGNOSTIC_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Keep memory ring buffer if storage fails
  }
}

export function clearDiagnosticErrors(): void {
  memoryErrors = [];
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(DIAGNOSTIC_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}

export function buildDiagnosticsReport(input: {
  appVersion: string;
  cardsDataVersion: string;
  searchDataVersion?: string;
  displayMode: 'browser' | 'installed';
  storagePersistStatus: 'unknown' | 'granted' | 'denied';
  cardsCount: number;
  transactionsCount: number;
  syncStatus: string;
  errors?: DiagnosticEntry[];
  userAgent?: string;
}): string {
  const ua =
    input.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown');
  const errs = (input.errors ?? getDiagnosticErrors()).slice(0, MAX_DIAGNOSTIC_ERRORS);

  const lines = [
    'CardPick Diagnostics',
    `App version: ${input.appVersion}`,
    `Cards data version: ${input.cardsDataVersion}`,
    `Search data version: ${input.searchDataVersion ?? input.cardsDataVersion}`,
    `Display mode: ${input.displayMode}`,
    `Persistent storage: ${input.storagePersistStatus}`,
    `Cards count: ${Math.max(0, Math.floor(input.cardsCount))}`,
    `Transactions count: ${Math.max(0, Math.floor(input.transactionsCount))}`,
    `Sync status: ${input.syncStatus}`,
    `Browser: ${sanitizeDiagnosticText(ua)}`,
    `Recent errors (${errs.length}):`,
  ];

  if (errs.length === 0) {
    lines.push('- none');
  } else {
    for (const e of errs) {
      const iso = new Date(e.at).toISOString();
      lines.push(`- ${iso} [${sanitizeDiagnosticText(e.code)}] ${sanitizeDiagnosticText(e.message)}`);
    }
  }

  return lines.join('\n');
}
