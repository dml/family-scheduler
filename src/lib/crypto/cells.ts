import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Encryption for the system spreadsheet.
 *
 * Every row of every tab is ONE cell: base64( version | iv(12) | tag(16) | ciphertext ).
 * - AES-256-GCM, fresh random IV per write; GCM's auth tag makes any edit fail to decrypt.
 * - The logical tab name is GCM associated data, so a row copied into another tab does not decrypt.
 * - The version byte names the key, so keys can be rotated (see scripts/rotate-key.ts).
 */

export interface KeyRing {
  current: number;
  keys: Map<number, Buffer>;
}

const IV_LEN = 12;
const TAG_LEN = 16;

function decodeKey(b64: string, label: string): Buffer {
  const key = Buffer.from(b64.trim(), 'base64');
  if (key.length !== 32) throw new Error(`${label} must be base64 of exactly 32 bytes (got ${key.length})`);
  return key;
}

/** Build a key ring from the current key and an optional "version:base64,…" list of old keys. */
export function parseKeyRing(currentB64: string, currentVersion: number, oldKeys = ''): KeyRing {
  if (!Number.isInteger(currentVersion) || currentVersion < 1 || currentVersion > 255) {
    throw new Error('Key version must be an integer 1-255');
  }
  const keys = new Map<number, Buffer>();
  for (const part of oldKeys.split(',').map((s) => s.trim()).filter(Boolean)) {
    const idx = part.indexOf(':');
    if (idx < 1) throw new Error('APP_ENCRYPTION_OLD_KEYS entries must look like "version:base64"');
    const version = Number(part.slice(0, idx));
    keys.set(version, decodeKey(part.slice(idx + 1), `Old key v${version}`));
  }
  keys.set(currentVersion, decodeKey(currentB64, 'APP_ENCRYPTION_KEY'));
  return { current: currentVersion, keys };
}

function aad(tab: string): Buffer {
  return Buffer.from(`family-scheduler:${tab}`, 'utf8');
}

export function encryptCell(ring: KeyRing, tab: string, record: unknown): string {
  const key = ring.keys.get(ring.current);
  if (!key) throw new Error(`No key for current version ${ring.current}`);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad(tab));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(record), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from([ring.current]), iv, tag, ciphertext]).toString('base64');
}

export function decryptCell<T = unknown>(ring: KeyRing, tab: string, cell: string): T {
  const buf = Buffer.from(cell, 'base64');
  if (buf.length < 1 + IV_LEN + TAG_LEN) throw new Error('Cell too short to be an encrypted record');
  const version = buf[0];
  const key = ring.keys.get(version);
  if (!key) throw new Error(`No key for version ${version}; add it to APP_ENCRYPTION_OLD_KEYS`);
  const iv = buf.subarray(1, 1 + IV_LEN);
  const tag = buf.subarray(1 + IV_LEN, 1 + IV_LEN + TAG_LEN);
  const ciphertext = buf.subarray(1 + IV_LEN + TAG_LEN);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(aad(tab));
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plain.toString('utf8')) as T;
}

export function cellKeyVersion(cell: string): number {
  return Buffer.from(cell, 'base64')[0];
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/** Random URL-safe secret (invite codes, MCP tokens). */
export function randomSecret(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && ab.length > 0 && timingSafeEqual(ab, bb);
}

/** Hash chain for the append-only points ledger. */
export const GENESIS_HASH = '0'.repeat(64);

export function chainHash(prevHash: string, entry: Record<string, unknown>): string {
  return sha256Hex(prevHash + '|' + stableStringify(entry));
}

/** Deterministic JSON (sorted keys) so a hash does not depend on property order. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',')}}`;
}
