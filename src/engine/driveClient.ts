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
  constructor(message = 'Needs sign-in') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export class DriveNetworkError extends Error {
  constructor(message = 'Network unavailable') {
    super(message);
    this.name = 'DriveNetworkError';
  }
}

/** Real Google Drive API v3 client using hidden appDataFolder only. */
export class GoogleDriveClient implements DriveClient {
  private readonly getToken: () => Promise<string>;

  constructor(getToken: () => Promise<string>) {
    this.getToken = getToken;
  }

  private async authFetch(url: string, init: RequestInit = {}): Promise<Response> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new DriveNetworkError('Offline');
    }
    const token = await this.getToken();
    if (!token) throw new DriveAuthError();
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
      throw new DriveNetworkError('Could not reach Google Drive.');
    }
    if (res.status === 401 || res.status === 403) {
      throw new DriveAuthError('Google session expired');
    }
    if (!res.ok) {
      throw new Error(`Drive HTTP ${res.status}`);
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
