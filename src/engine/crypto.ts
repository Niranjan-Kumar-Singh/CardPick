import { type CardPickBackupPayload, parseBackupText } from './backup';

export const PIN_PBKDF2_ITERATIONS = 120_000;
export const BACKUP_PBKDF2_ITERATIONS = 310_000;
export const BACKGROUND_AUTO_LOCK_MS = 60_000;

export function shouldAutoLockOnResume(
  hiddenAtMs: number | null,
  nowMs: number,
  appLockEnabled: boolean
): boolean {
  if (!appLockEnabled || hiddenAtMs === null) return false;
  return nowMs - hiddenAtMs >= BACKGROUND_AUTO_LOCK_MS;
}

export interface PinHashRecord {
  saltHex: string;
  hashHex: string;
  iterations: number;
}

export interface EncryptedBackupEnvelope {
  encrypted: true;
  version: 1;
  kdf: 'PBKDF2';
  hash: 'SHA-256';
  iterations: number;
  salt: string; // base64
  iv: string; // base64
  ciphertext: string; // base64
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

function getSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) {
    throw new Error('WebCrypto API is unavailable in this browser.');
  }
  return c.subtle;
}

function randomBytes(len: number): Uint8Array {
  const out = new Uint8Array(len);
  globalThis.crypto.getRandomValues(out);
  return out;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePinBits(pin: string, salt: Uint8Array, iterations: number): Promise<string> {
  const subtle = getSubtle();
  const enc = new TextEncoder().encode(pin);
  const keyMaterial = await subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return toHex(new Uint8Array(bits));
}

export async function hashPin(
  pin: string,
  iterations: number = PIN_PBKDF2_ITERATIONS
): Promise<PinHashRecord> {
  if (!isValidPin(pin)) {
    throw new Error('PIN must be 4 to 6 digits.');
  }
  const salt = randomBytes(16);
  const hashHex = await derivePinBits(pin, salt, iterations);
  return {
    saltHex: toHex(salt),
    hashHex,
    iterations,
  };
}

export async function verifyPin(pin: string, stored: PinHashRecord): Promise<boolean> {
  if (!isValidPin(pin) || !stored.saltHex || !stored.hashHex || !stored.iterations) {
    return false;
  }
  const salt = fromHex(stored.saltHex);
  const derived = await derivePinBits(pin, salt, stored.iterations);
  return constantTimeEqual(derived, stored.hashHex);
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const enc = new TextEncoder().encode(passphrase);
  const material = await subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

export async function encryptBackupJson(
  payload: CardPickBackupPayload,
  passphrase: string,
  iterations: number = BACKUP_PBKDF2_ITERATIONS
): Promise<EncryptedBackupEnvelope> {
  if (!passphrase || passphrase.length < 1) {
    throw new Error('Enter a passphrase before encrypting.');
  }
  const subtle = getSubtle();
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveAesKey(passphrase, salt, iterations, ['encrypt']);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext
  );

  return {
    encrypted: true,
    version: 1,
    kdf: 'PBKDF2',
    hash: 'SHA-256',
    iterations,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
  };
}

export async function decryptBackupJson(
  rawEnvelope: Record<string, unknown>,
  passphrase: string
): Promise<CardPickBackupPayload> {
  if (!passphrase) {
    throw new Error('Enter your passphrase to unlock this backup.');
  }
  if (
    rawEnvelope.encrypted !== true ||
    typeof rawEnvelope.salt !== 'string' ||
    typeof rawEnvelope.iv !== 'string' ||
    typeof rawEnvelope.ciphertext !== 'string' ||
    typeof rawEnvelope.iterations !== 'number'
  ) {
    throw new Error('Backup file format is invalid.');
  }

  try {
    const subtle = getSubtle();
    const salt = fromBase64(rawEnvelope.salt);
    const iv = fromBase64(rawEnvelope.iv);
    const ciphertext = fromBase64(rawEnvelope.ciphertext);
    const key = await deriveAesKey(passphrase, salt, rawEnvelope.iterations, ['decrypt']);
    const decrypted = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const jsonText = new TextDecoder().decode(decrypted);
    const preview = parseBackupText(jsonText);
    if (!preview.valid || !preview.payload) {
      throw new Error('Decrypted backup is damaged.');
    }
    return preview.payload;
  } catch (err) {
    if (err instanceof Error && err.message === 'Decrypted backup is damaged.') {
      throw err;
    }
    throw new Error('Wrong passphrase or damaged backup file.');
  }
}
