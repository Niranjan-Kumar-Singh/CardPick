import { type CardPickBackupPayload, parseBackupText } from './backup';
import { BACKUP_PBKDF2_ITERATIONS, decryptBackupJson, encryptBackupJson } from './crypto';
import { DRIVE_BACKUP_FILENAME, type DriveClient, type RemoteFileMeta } from './driveClient';
import { mergeSyncPayloads } from './sync';

export class SyncPassphraseError extends Error {
  public readonly code: 'PASSPHRASE_REQUIRED' | 'WRONG_PASSPHRASE';

  constructor(code: 'PASSPHRASE_REQUIRED' | 'WRONG_PASSPHRASE', message: string) {
    super(message);
    this.name = 'SyncPassphraseError';
    this.code = code;
  }
}

export interface DecodedRemoteBackup {
  meta: RemoteFileMeta;
  payload: CardPickBackupPayload;
  wasEncrypted: boolean;
}

export async function serializePayloadForDrive(
  payload: CardPickBackupPayload,
  passphrase?: string
): Promise<string> {
  if (passphrase && passphrase.length > 0) {
    const env = await encryptBackupJson(payload, passphrase, BACKUP_PBKDF2_ITERATIONS);
    return JSON.stringify(env);
  }
  return JSON.stringify(payload);
}

export async function parseRemoteDriveContent(
  rawText: string,
  passphrase?: string
): Promise<{ payload: CardPickBackupPayload; wasEncrypted: boolean }> {
  const preview = parseBackupText(rawText);
  if (!preview.valid) {
    throw new Error('Remote backup file is damaged.');
  }
  if (preview.isEncrypted && preview.rawObject) {
    if (!passphrase) {
      throw new SyncPassphraseError(
        'PASSPHRASE_REQUIRED',
        'Enter your backup passphrase to decrypt Drive data.'
      );
    }
    try {
      const decrypted = await decryptBackupJson(preview.rawObject, passphrase);
      return { payload: decrypted, wasEncrypted: true };
    } catch {
      throw new SyncPassphraseError(
        'WRONG_PASSPHRASE',
        'Wrong passphrase or damaged backup file. Local data was not changed.'
      );
    }
  }
  if (!preview.payload) {
    throw new Error('Remote backup format unsupported.');
  }
  return { payload: preview.payload, wasEncrypted: false };
}

export async function inspectRemoteBackup(
  drive: DriveClient,
  passphrase?: string
): Promise<DecodedRemoteBackup | null> {
  const fileMeta = await drive.findBackupFile();
  if (!fileMeta) return null;
  const { meta, content } = await drive.readFile(fileMeta.id);
  const decoded = await parseRemoteDriveContent(content, passphrase);
  return { meta, payload: decoded.payload, wasEncrypted: decoded.wasEncrypted };
}

/**
 * Push local state to Drive with modifiedTime check before updating and up to 3 merge retries.
 */
export async function pushBackupWithRetry(
  drive: DriveClient,
  localPayload: CardPickBackupPayload,
  options: {
    knownFileId?: string;
    knownModifiedTime?: string;
    passphrase?: string;
    readPassphrase?: string;
  } = {}
): Promise<{
  meta: RemoteFileMeta;
  mergedPayload: CardPickBackupPayload;
  hadConflict: boolean;
}> {
  let workingPayload = localPayload;
  let knownId = options.knownFileId;
  let knownMod = options.knownModifiedTime;
  let hadConflict = false;

  for (let attempt = 0; attempt < 3; attempt++) {
    const currentRemote = await drive.findBackupFile();

    if (!currentRemote) {
      const text = await serializePayloadForDrive(workingPayload, options.passphrase);
      const created = await drive.createFile(DRIVE_BACKUP_FILENAME, text);
      return { meta: created, mergedPayload: workingPayload, hadConflict };
    }

    knownId = currentRemote.id;
    // If remote was modified outside our last known modifiedTime (or first push to existing file), pull & merge
    if (!knownMod || currentRemote.modifiedTime !== knownMod) {
      hadConflict = Boolean(knownMod);
      const { meta, content } = await drive.readFile(currentRemote.id);
      const decryptPass =
        options.readPassphrase !== undefined ? options.readPassphrase : options.passphrase;
      const decoded = await parseRemoteDriveContent(content, decryptPass);
      const mergedRes = mergeSyncPayloads(workingPayload, decoded.payload);
      workingPayload = mergedRes.merged;
      knownMod = meta.modifiedTime;
    }

    // Re-check modifiedTime immediately before updating; retry up to 3 times if another device updated concurrently
    const beforeWriteMeta = await drive.findBackupFile();
    if (beforeWriteMeta && beforeWriteMeta.modifiedTime !== knownMod) {
      hadConflict = true;
      continue;
    }

    const serialized = await serializePayloadForDrive(workingPayload, options.passphrase);
    const updated = await drive.updateFile(knownId, serialized);
    return { meta: updated, mergedPayload: workingPayload, hadConflict };
  }

  throw new Error('Drive file kept changing during sync. Tap Sync now to retry.');
}

/**
 * Full pull-and-merge cycle:
 * - Reads remote file if present.
 * - Decrypts (fails cleanly on wrong passphrase without calling `onBeforeMutateLocal` or `applyMerged`).
 * - Merges with local payload.
 * - Only pushes back if local had additions or remote did not exist yet.
 */
export async function pullAndMergeBackup(
  drive: DriveClient,
  localPayload: CardPickBackupPayload,
  options: {
    passphrase?: string;
    knownModifiedTime?: string;
    onBeforeMutateLocal?: () => Promise<void>;
  } = {}
): Promise<{
  finalPayload: CardPickBackupPayload;
  meta: RemoteFileMeta;
  remoteWasEncrypted: boolean;
  localChanged: boolean;
}> {
  const remoteMeta = await drive.findBackupFile();

  if (!remoteMeta) {
    const serialized = await serializePayloadForDrive(localPayload, options.passphrase);
    const created = await drive.createFile(DRIVE_BACKUP_FILENAME, serialized);
    return {
      finalPayload: localPayload,
      meta: created,
      remoteWasEncrypted: Boolean(options.passphrase),
      localChanged: false,
    };
  }

  const { meta, content } = await drive.readFile(remoteMeta.id);
  // Step 1: decrypt BEFORE touching local state so wrong passphrase aborts cleanly
  const decoded = await parseRemoteDriveContent(content, options.passphrase);
  const mergeRes = mergeSyncPayloads(localPayload, decoded.payload);

  if (mergeRes.changed) {
    await options.onBeforeMutateLocal?.();
  }

  // Check whether remote needs update (did local contribute anything not in remote?)
  const checkRemoteDiff = mergeSyncPayloads(decoded.payload, mergeRes.merged);
  if (checkRemoteDiff.changed) {
    const pushed = await pushBackupWithRetry(drive, mergeRes.merged, {
      knownFileId: meta.id,
      knownModifiedTime: meta.modifiedTime,
      passphrase: options.passphrase,
    });
    return {
      finalPayload: pushed.mergedPayload,
      meta: pushed.meta,
      remoteWasEncrypted: decoded.wasEncrypted || Boolean(options.passphrase),
      localChanged: mergeRes.changed,
    };
  }

  return {
    finalPayload: mergeRes.merged,
    meta,
    remoteWasEncrypted: decoded.wasEncrypted,
    localChanged: mergeRes.changed,
  };
}
