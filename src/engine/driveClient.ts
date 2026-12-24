import { recordDiagnosticError } from './diagnostics';
import { GOOGLE_AUTH_MESSAGES, GoogleAuthError } from './googleAuth';

export const DRIVE_BACKUP_FILENAME = 'cardpick-backup.json';

export interface RemoteFileMeta {
  id: string;
  modifiedTime: string;
}

export interface DriveClient {
  findBackupFile(): Promise<RemoteFileMeta | null>;
  readFile(fileId: string): Promise<{ meta: RemoteFileMeta; content: string }>;
  createFile(name: string, content: string): Promise<RemoteFileMeta>;
  updateFile(fileId: string, content: string): Promise<RemoteFileMeta>;
  deleteFile(fileId: string): Promise<void>;
}

export class DriveAuthError extends Error {
  public readonly code: 'TOKEN_EXPIRED' | 'INSUFFICIENT_SCOPE';

  constructor(
    message: string = GOOGLE_AUTH_MESSAGES.tokenExpired,
    code: 'TOKEN_EXPIRED' | 'INSUFFICIENT_SCOPE' = 'TOKEN_EXPIRED'
  ) {
    super(message);
    this.name = 'DriveAuthError';
    this.code = code;
  }
}

export class DriveNetworkError extends Error {
  constructor(message: string = GOOGLE_AUTH_MESSAGES.offline) {
    super(message);
    this.name = 'DriveNetworkError';
  }
}

export class DriveUnavailableError extends Error {
  constructor(message: string = GOOGLE_AUTH_MESSAGES.driveUnavailable) {
    super(message);
    this.name = 'DriveUnavailableError';
  }
}

export function mapSyncErrorMessage(err: unknown): {
  kind: 'offline' | 'needs_signin' | 'insufficient_scope' | 'unavailable' | 'unknown';
  message: string;
} {
  if (err instanceof DriveNetworkError) {
    return { kind: 'offline', message: GOOGLE_AUTH_MESSAGES.offline };
  }
  if (err instanceof DriveUnavailableError) {
    return { kind: 'unavailable', message: GOOGLE_AUTH_MESSAGES.driveUnavailable };
  }
  if (err instanceof DriveAuthError) {
    if (err.code === 'INSUFFICIENT_SCOPE') {
      return { kind: 'insufficient_scope', message: GOOGLE_AUTH_MESSAGES.missingDriveScope };
    }
    return { kind: 'needs_signin', message: GOOGLE_AUTH_MESSAGES.tokenExpired };
  }
  if (err instanceof GoogleAuthError) {
    if (err.code === 'OFFLINE') {
      return { kind: 'offline', message: GOOGLE_AUTH_MESSAGES.offline };
    }
    if (err.code === 'TOKEN_EXPIRED') {
      return { kind: 'needs_signin', message: GOOGLE_AUTH_MESSAGES.tokenExpired };
    }
    if (err.code === 'INSUFFICIENT_SCOPE') {
      return { kind: 'insufficient_scope', message: GOOGLE_AUTH_MESSAGES.missingDriveScope };
    }
    if (err.code === 'DRIVE_UNAVAILABLE') {
      return { kind: 'unavailable', message: GOOGLE_AUTH_MESSAGES.driveUnavailable };
    }
    return { kind: 'unknown', message: err.message };
  }
  return { kind: 'unknown', message: GOOGLE_AUTH_MESSAGES.unknown };
}

/** Real Google Drive API v3 client using hidden appDataFolder only. */
export class GoogleDriveClient implements DriveClient {
  private readonly getToken: () => Promise<string>;

  constructor(getToken: () => Promise<string>) {
    this.getToken = getToken;
  }

  private async authFetch(url: string, init: RequestInit = {}): Promise<Response> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new DriveNetworkError(GOOGLE_AUTH_MESSAGES.offline);
    }
    const token = await this.getToken();
    if (!token) throw new DriveAuthError(GOOGLE_AUTH_MESSAGES.tokenExpired, 'TOKEN_EXPIRED');
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers: {
          ...(init.headers ?? {}),
          Authorization: `Bearer ${token}`,
        },
      });
    } catch {
      throw new DriveNetworkError(GOOGLE_AUTH_MESSAGES.offline);
    }
    if (res.status === 401) {
      throw new DriveAuthError(GOOGLE_AUTH_MESSAGES.tokenExpired, 'TOKEN_EXPIRED');
    }
    if (res.status === 403) {
      let bodyText = '';
      try {
        bodyText = await res.clone().text();
      } catch {
        // Ignore unreadable body
      }
      const lower = bodyText.toLowerCase();
      if (
        lower.includes('insufficientpermissions') ||
        lower.includes('access_token_scope_insufficient') ||
        lower.includes('insufficient authentication scopes')
      ) {
        recordDiagnosticError('DRIVE_403_SCOPE', 'Drive returned insufficient scope');
        throw new DriveAuthError(GOOGLE_AUTH_MESSAGES.missingDriveScope, 'INSUFFICIENT_SCOPE');
      }
      recordDiagnosticError(
        'DRIVE_403_UNAVAILABLE',
        lower.includes('quota') || lower.includes('ratelimit')
          ? 'Drive quota or rate limit exceeded'
          : 'Drive API disabled or forbidden (403)'
      );
      throw new DriveUnavailableError(GOOGLE_AUTH_MESSAGES.driveUnavailable);
    }
    if (!res.ok) {
      recordDiagnosticError(`DRIVE_HTTP_${res.status}`, `Drive HTTP ${res.status}`);
      throw new Error(GOOGLE_AUTH_MESSAGES.unknown);
    }
    return res;
  }

  async findBackupFile(): Promise<RemoteFileMeta | null> {
    const q = encodeURIComponent(`name='${DRIVE_BACKUP_FILENAME}' and trashed=false`);
    const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&pageSize=1`;
    const res = await this.authFetch(url);
    const data = (await res.json()) as { files?: Array<{ id?: string; modifiedTime?: string }> };
    const first = data.files?.[0];
    if (!first?.id || !first.modifiedTime) return null;
    return { id: first.id, modifiedTime: first.modifiedTime };
  }

  async readFile(fileId: string): Promise<{ meta: RemoteFileMeta; content: string }> {
    const metaRes = await this.authFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,modifiedTime`
    );
    const metaJson = (await metaRes.json()) as { id: string; modifiedTime: string };
    const contentRes = await this.authFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
    );
    const content = await contentRes.text();
    return {
      meta: { id: metaJson.id, modifiedTime: metaJson.modifiedTime },
      content,
    };
  }

  private buildMultipartBody(metadata: Record<string, unknown>, content: string): {
    body: string;
    contentType: string;
  } {
    const boundary = `cardpick_boundary_${Date.now().toString(36)}`;
    const body =
      `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      `${content}\r\n` +
      `--${boundary}--`;
    return { body, contentType: `multipart/related; boundary=${boundary}` };
  }

  async createFile(name: string, content: string): Promise<RemoteFileMeta> {
    const { body, contentType } = this.buildMultipartBody(
      { name, parents: ['appDataFolder'] },
      content
    );
    const res = await this.authFetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime',
      {
        method: 'POST',
        headers: { 'Content-Type': contentType },
        body,
      }
    );
    const json = (await res.json()) as { id: string; modifiedTime: string };
    return { id: json.id, modifiedTime: json.modifiedTime };
  }

  async updateFile(fileId: string, content: string): Promise<RemoteFileMeta> {
    const { body, contentType } = this.buildMultipartBody({}, content);
    const res = await this.authFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,modifiedTime`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': contentType },
        body,
      }
    );
    const json = (await res.json()) as { id: string; modifiedTime: string };
    return { id: json.id, modifiedTime: json.modifiedTime };
  }

  async deleteFile(fileId: string): Promise<void> {
    await this.authFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
      { method: 'DELETE' }
    );
  }
}

/** In-memory fake Drive appDataFolder client for unit and integration tests. */
export class InMemoryDriveClient implements DriveClient {
  private files = new Map<string, { name: string; content: string; modifiedTime: string }>();
  private nextId = 1;
  private clock = 1_700_000_000_000;
  public offline = false;
  public authExpired = false;
  public onBeforeUpdateHook?: () => void;

  private checkState(): void {
    if (this.offline) throw new DriveNetworkError('Offline');
    if (this.authExpired) throw new DriveAuthError('Token expired');
  }

  private bumpModified(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  async findBackupFile(): Promise<RemoteFileMeta | null> {
    this.checkState();
    for (const [id, f] of this.files.entries()) {
      if (f.name === DRIVE_BACKUP_FILENAME) {
        return { id, modifiedTime: f.modifiedTime };
      }
    }
    return null;
  }

  async readFile(fileId: string): Promise<{ meta: RemoteFileMeta; content: string }> {
    this.checkState();
    const entry = this.files.get(fileId);
    if (!entry) throw new Error('File not found');
    return {
      meta: { id: fileId, modifiedTime: entry.modifiedTime },
      content: entry.content,
    };
  }

  async createFile(name: string, content: string): Promise<RemoteFileMeta> {
    this.checkState();
    const id = `drive_file_${this.nextId++}`;
    const modifiedTime = this.bumpModified();
    this.files.set(id, { name, content, modifiedTime });
    return { id, modifiedTime };
  }

  async updateFile(fileId: string, content: string): Promise<RemoteFileMeta> {
    this.onBeforeUpdateHook?.();
    this.checkState();
    const existing = this.files.get(fileId);
    if (!existing) throw new Error('File not found');
    const modifiedTime = this.bumpModified();
    this.files.set(fileId, { ...existing, content, modifiedTime });
    return { id: fileId, modifiedTime };
  }

  async deleteFile(fileId: string): Promise<void> {
    this.checkState();
    this.files.delete(fileId);
  }

  /** Inspection helper for tests only. */
  getFileCount(): number {
    return this.files.size;
  }

  /** Inspection helper for tests only. */
  getRawBackupContent(): string | undefined {
    for (const f of this.files.values()) {
      if (f.name === DRIVE_BACKUP_FILENAME) return f.content;
    }
    return undefined;
  }
}
