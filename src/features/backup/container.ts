/**
 * The backup container: one file that holds the whole book, sealed with the merchant's password and with a
 * recovery key he writes down.
 *
 * Layout (all integers big-endian):
 *
 *   "QYB1WEB1"            8 bytes of magic, so a foreign file is refused before anything is read
 *   header_len            u32
 *   header                UTF-8 JSON, exactly these bytes, never re-serialised
 *   chunk*                u32 length + AES-256-GCM(ciphertext || tag)
 *
 * The data key is 32 random bytes, generated per backup. It is wrapped twice: once with a key derived from
 * the password (PBKDF2-HMAC-SHA256, 600,000 rounds, salt in the header) and once with a key derived from the
 * recovery key (HKDF-SHA256, info "qyb1-recovery"). Either wrap opens the file; neither the password nor the
 * recovery key is stored.
 *
 * Each chunk is sealed with AES-256-GCM, a 12-byte nonce of nonce_prefix(4) || counter(8), and an AAD of
 * SHA-256(header) || counter(8) || last_flag(1). The counter and the flag stop a chunk being dropped, moved
 * or repeated, and the header hash binds the file to the parameters it was written with.
 *
 * The payload inside carries a SHA-256 of its own bytes in the header, checked after decryption: a file that
 * decrypts but does not match its digest is refused, not half-restored.
 *
 * This is the web format. The Android app's own .qyb container (docs/REWRITE-PLAN.md §4) is a different
 * producer; a file it wrote is refused with a clear reason until the port has fixtures to prove a reader
 * (S7). Writing a file that looks like the Android app's but is not would be worse than writing none.
 */

import { currentBook } from '../../lib/storage';
import { isKnown } from '../../domain/currencies';
import type { Mode } from '../../domain/types';
import {
  concat,
  decodeUtf8,
  equalBytes,
  fromBase64,
  hkdf,
  open as openSealed,
  pbkdf2,
  randomBytes,
  readU32,
  seal,
  sha256,
  toBase64,
  toHex,
  utf8,
  writeU32,
  writeU64,
} from './crypto';
import { RECOVERY_KEY_BYTES, formatRecoveryKey, newRecoveryKey, readRecoveryKey } from './recovery';

export const MAGIC = 'QYB1WEB1';
export const FORMAT = 1;
export const CHUNK_SIZE = 65_536;
export const KDF_ITERATIONS = 600_000;
export const KDF_ITERATIONS_MIN = 10_000;
export const KDF_ITERATIONS_MAX = 1_200_000;
export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;
export const MAX_HEADER_BYTES = 64 * 1024;
export const MAX_STORES = 64;
export const MIN_PASSWORD = 8;

export type BackupRefusalCode =
  | 'weak-password'
  | 'too-large'
  | 'bad-magic'
  | 'bad-version'
  | 'bad-header'
  | 'truncated'
  | 'no-wrap'
  | 'wrong-password'
  | 'wrong-recovery-key'
  | 'bad-digest'
  | 'bad-payload'
  | 'too-many-stores'
  | 'crypto-unavailable'
  | 'empty-payload';

export class BackupRefusal extends Error {
  readonly code: BackupRefusalCode;

  constructor(code: BackupRefusalCode, detail?: string) {
    super(detail === undefined ? code : code + ': ' + detail);
    this.name = 'BackupRefusal';
    this.code = code;
  }
}

export interface StoredPayload {
  readonly key: string;
  readonly v: number;
  readonly data: unknown;
}

export interface BackupBusiness {
  readonly name: string;
  readonly mode: Mode;
  readonly currency: string;
}

/** What a backup holds: the book's stores, one entry per key, exactly as the app stores them. */
export interface BackupPayload {
  readonly format: 'qybook/1';
  readonly app: string;
  readonly createdAt: number;
  readonly business: BackupBusiness | null;
  readonly stores: readonly StoredPayload[];
}

interface WrapEntry {
  readonly type: 'password' | 'recovery';
  readonly iv: string;
  readonly ct: string;
}

interface Header {
  readonly magic: string;
  readonly format: number;
  readonly producer: string;
  readonly backupId: string;
  readonly createdAt: number;
  readonly kdf: { readonly alg: string; readonly iterations: number; readonly salt: string };
  readonly cipher: { readonly alg: string; readonly chunkSize: number; readonly noncePrefix: string };
  readonly wraps: readonly WrapEntry[];
  readonly payload: { readonly bytes: number; readonly sha256: string; readonly chunks: number };
  readonly stores: number;
  readonly rows: number;
  /**
   * Which book the file was written from. It sits in the header, inside the bytes the file is bound to, so a
   * renamed file cannot change it. A file written before the two books were split carries no field and is read
   * as the business book: that is the book every pre-split install became (Mode.kt:8).
   */
  readonly book?: Mode;
}

export interface WriteOptions {
  readonly password: string;
  /** 32 bytes. A fresh key is made when this is left out. */
  readonly recoveryKey?: Uint8Array;
  readonly iterations?: number;
  readonly now?: number;
  readonly producer?: string;
}

export interface WrittenBackup {
  readonly bytes: Uint8Array;
  readonly fileName: string;
  readonly backupId: string;
  readonly createdAt: number;
  readonly recoveryKeyText: string;
  readonly storeCount: number;
  readonly rowCount: number;
}

export interface ReadOptions {
  readonly password?: string;
  readonly recoveryKeyText?: string;
}

export function countRows(stores: readonly StoredPayload[]): number {
  let rows = 0;
  for (const store of stores) {
    if (Array.isArray(store.data)) rows += store.data.length;
    else if (typeof store.data === 'object' && store.data !== null) rows += 1;
  }
  return rows;
}

function wrapAad(type: 'password' | 'recovery', backupId: string): Uint8Array {
  return utf8.encode('qyb1-wrap|' + type + '|' + backupId);
}

function chunkAad(headerHash: Uint8Array, counter: number, last: boolean): Uint8Array {
  return concat([headerHash, writeU64(counter), new Uint8Array([last ? 1 : 0])]);
}

function stamp(now: number): string {
  const date = new Date(now);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    String(date.getFullYear()) +
    pad(date.getMonth() + 1) +
    pad(date.getDate()) +
    '-' +
    pad(date.getHours()) +
    pad(date.getMinutes())
  );
}

function checkCrypto(): void {
  if (typeof globalThis.crypto === 'undefined' || typeof globalThis.crypto.subtle === 'undefined') {
    throw new BackupRefusal('crypto-unavailable');
  }
}

/** Write a backup. The returned recovery key text is the only time it exists outside the file. */
export async function writeBackup(payload: BackupPayload, options: WriteOptions): Promise<WrittenBackup> {
  checkCrypto();
  if (options.password.length < MIN_PASSWORD) throw new BackupRefusal('weak-password');
  if (payload.stores.length === 0) throw new BackupRefusal('empty-payload');
  if (payload.stores.length > MAX_STORES) throw new BackupRefusal('too-many-stores');

  const iterations = options.iterations ?? KDF_ITERATIONS;
  if (iterations < KDF_ITERATIONS_MIN || iterations > KDF_ITERATIONS_MAX) {
    throw new BackupRefusal('bad-header', 'iterations out of range');
  }
  const now = options.now ?? Date.now();
  const given = options.recoveryKey ?? (await newRecoveryKey()).bytes;
  if (given.length < RECOVERY_KEY_BYTES) throw new BackupRefusal('bad-header', 'recovery key too short');
  // Only the 32 key bytes wrap the file; the two check bytes are for the merchant's eyes, not for the KDF.
  const recovery = given.slice(0, RECOVERY_KEY_BYTES);
  const recoveryText = formatRecoveryKey(given);

  const payloadBytes = utf8.encode(JSON.stringify(payload));
  if (payloadBytes.length === 0) throw new BackupRefusal('empty-payload');
  const payloadDigest = await sha256(payloadBytes);
  const chunks: Uint8Array[] = [];
  for (let at = 0; at < payloadBytes.length; at += CHUNK_SIZE) {
    chunks.push(payloadBytes.slice(at, at + CHUNK_SIZE));
  }

  const dataKey = randomBytes(32);
  const salt = randomBytes(16);
  const noncePrefix = randomBytes(4);
  const backupId = toHex(randomBytes(16));

  const passwordKey = await pbkdf2(options.password, salt, iterations, 256);
  const passwordIv = randomBytes(12);
  const passwordCt = await seal(passwordKey, passwordIv, dataKey, wrapAad('password', backupId));

  const recoveryKey = await hkdf(recovery, salt, 'qyb1-recovery', 256);
  const recoveryIv = randomBytes(12);
  const recoveryCt = await seal(recoveryKey, recoveryIv, dataKey, wrapAad('recovery', backupId));

  const header: Header = {
    magic: MAGIC,
    format: FORMAT,
    producer: options.producer ?? 'qayyed-web',
    backupId,
    createdAt: now,
    kdf: { alg: 'PBKDF2-SHA256', iterations, salt: toBase64(salt) },
    cipher: { alg: 'AES-256-GCM', chunkSize: CHUNK_SIZE, noncePrefix: toBase64(noncePrefix) },
    wraps: [
      { type: 'password', iv: toBase64(passwordIv), ct: toBase64(passwordCt) },
      { type: 'recovery', iv: toBase64(recoveryIv), ct: toBase64(recoveryCt) },
    ],
    payload: { bytes: payloadBytes.length, sha256: toBase64(payloadDigest), chunks: chunks.length },
    stores: payload.stores.length,
    rows: countRows(payload.stores),
    // The book is part of the file, not of its name: a renamed file still says which book it came from.
    book: currentBook(),
  };
  const headerBytes = utf8.encode(JSON.stringify(header));
  if (headerBytes.length > MAX_HEADER_BYTES) throw new BackupRefusal('bad-header', 'header too large');
  const headerHash = await sha256(headerBytes);

  const parts: Uint8Array[] = [utf8.encode(MAGIC), writeU32(headerBytes.length), headerBytes];
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    if (chunk === undefined) continue;
    const counter = index + 1;
    const last = index === chunks.length - 1;
    const nonce = concat([noncePrefix, writeU64(counter)]);
    const sealed = await seal(dataKey, nonce, chunk, chunkAad(headerHash, counter, last));
    parts.push(writeU32(sealed.length), sealed);
  }

  const bytes = concat(parts);
  if (bytes.length > MAX_BACKUP_BYTES) throw new BackupRefusal('too-large');

  return {
    bytes,
    fileName: 'qayyed-' + stamp(now) + (currentBook() === 'personal' ? '-personal' : '') + '.qyb',
    backupId,
    createdAt: now,
    recoveryKeyText: recoveryText,
    storeCount: payload.stores.length,
    rowCount: header.rows,
  };
}

function parseHeader(bytes: Uint8Array): { header: Header; headerBytes: Uint8Array; at: number } {
  const magic = decodeUtf8(bytes.slice(0, MAGIC.length));
  if (magic !== MAGIC) throw new BackupRefusal('bad-magic');
  const headerLen = readU32(bytes, MAGIC.length);
  if (headerLen === null) throw new BackupRefusal('truncated');
  if (headerLen === 0 || headerLen > MAX_HEADER_BYTES) throw new BackupRefusal('bad-header');
  const start = MAGIC.length + 4;
  const end = start + headerLen;
  if (end > bytes.length) throw new BackupRefusal('truncated');
  const headerBytes = bytes.slice(start, end);
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeUtf8(headerBytes));
  } catch {
    throw new BackupRefusal('bad-header', 'not JSON');
  }
  const header = parsed as Header;
  if (typeof header !== 'object' || header === null) throw new BackupRefusal('bad-header');
  if (header.magic !== MAGIC) throw new BackupRefusal('bad-magic');
  if (header.format !== FORMAT) throw new BackupRefusal('bad-version');
  if (
    typeof header.kdf !== 'object' ||
    header.kdf === null ||
    header.kdf.alg !== 'PBKDF2-SHA256' ||
    !Number.isInteger(header.kdf.iterations) ||
    header.kdf.iterations < KDF_ITERATIONS_MIN ||
    header.kdf.iterations > KDF_ITERATIONS_MAX ||
    typeof header.kdf.salt !== 'string'
  ) {
    throw new BackupRefusal('bad-header', 'kdf');
  }
  if (
    typeof header.cipher !== 'object' ||
    header.cipher === null ||
    header.cipher.alg !== 'AES-256-GCM' ||
    header.cipher.chunkSize !== CHUNK_SIZE ||
    typeof header.cipher.noncePrefix !== 'string'
  ) {
    throw new BackupRefusal('bad-header', 'cipher');
  }
  if (
    typeof header.payload !== 'object' ||
    header.payload === null ||
    !Number.isInteger(header.payload.bytes) ||
    header.payload.bytes <= 0 ||
    !Number.isInteger(header.payload.chunks) ||
    header.payload.chunks <= 0 ||
    typeof header.payload.sha256 !== 'string'
  ) {
    throw new BackupRefusal('bad-header', 'payload');
  }
  if (!Array.isArray(header.wraps) || header.wraps.length === 0) throw new BackupRefusal('no-wrap');
  return { header, headerBytes, at: end };
}

function readChunks(bytes: Uint8Array, at: number, expected: number): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  let cursor = at;
  while (cursor < bytes.length) {
    if (chunks.length >= expected) throw new BackupRefusal('bad-header', 'more chunks than declared');
    const length = readU32(bytes, cursor);
    if (length === null) throw new BackupRefusal('truncated');
    if (length < 16 || length > CHUNK_SIZE + 16) throw new BackupRefusal('bad-header', 'chunk length');
    const start = cursor + 4;
    const end = start + length;
    if (end > bytes.length) throw new BackupRefusal('truncated');
    chunks.push(bytes.slice(start, end));
    cursor = end;
  }
  if (chunks.length !== expected) throw new BackupRefusal('truncated', 'chunk count');
  return chunks;
}

async function unwrapKey(
  header: Header,
  password: string | undefined,
  recoveryKeyText: string | undefined,
): Promise<Uint8Array> {
  const salt = fromBase64(header.kdf.salt);
  if (password !== undefined && password !== '') {
    const wrap = header.wraps.find((entry) => entry.type === 'password');
    if (wrap === undefined) throw new BackupRefusal('no-wrap', 'password');
    const key = await pbkdf2(password, salt, header.kdf.iterations, 256);
    try {
      return await openSealed(
        key,
        fromBase64(wrap.iv),
        fromBase64(wrap.ct),
        wrapAad('password', header.backupId),
      );
    } catch {
      throw new BackupRefusal('wrong-password');
    }
  }
  if (recoveryKeyText !== undefined && recoveryKeyText.trim() !== '') {
    const wrap = header.wraps.find((entry) => entry.type === 'recovery');
    if (wrap === undefined) throw new BackupRefusal('no-wrap', 'recovery');
    const recovery = await readRecoveryKey(recoveryKeyText);
    if (recovery === null) throw new BackupRefusal('wrong-recovery-key');
    const key = await hkdf(recovery, salt, 'qyb1-recovery', 256);
    try {
      return await openSealed(
        key,
        fromBase64(wrap.iv),
        fromBase64(wrap.ct),
        wrapAad('recovery', header.backupId),
      );
    } catch {
      throw new BackupRefusal('wrong-recovery-key');
    }
  }
  throw new BackupRefusal('no-wrap', 'neither a password nor a recovery key was given');
}

function checkPayload(value: unknown): BackupPayload {
  if (typeof value !== 'object' || value === null) throw new BackupRefusal('bad-payload');
  const payload = value as BackupPayload;
  if (payload.format !== 'qybook/1') throw new BackupRefusal('bad-payload', 'format');
  if (typeof payload.app !== 'string') throw new BackupRefusal('bad-payload', 'app');
  if (typeof payload.createdAt !== 'number' || !Number.isFinite(payload.createdAt)) {
    throw new BackupRefusal('bad-payload', 'createdAt');
  }
  if (!Array.isArray(payload.stores) || payload.stores.length === 0) {
    throw new BackupRefusal('bad-payload', 'stores');
  }
  if (payload.stores.length > MAX_STORES) throw new BackupRefusal('too-many-stores');
  for (const store of payload.stores) {
    if (typeof store !== 'object' || store === null) throw new BackupRefusal('bad-payload', 'store');
    if (typeof store.key !== 'string' || !/^qy\.[a-z0-9]+(\.[a-z0-9]+)+$/.test(store.key)) {
      throw new BackupRefusal('bad-payload', 'store key');
    }
    if (!Number.isInteger(store.v) || store.v < 1 || store.v > 1000) {
      throw new BackupRefusal('bad-payload', 'store version');
    }
    if (!('data' in store)) throw new BackupRefusal('bad-payload', 'store data');
  }
  const business = payload.business;
  if (business !== null && business !== undefined) {
    if (typeof business !== 'object') throw new BackupRefusal('bad-payload', 'business');
    if (typeof business.name !== 'string') throw new BackupRefusal('bad-payload', 'business name');
    if (business.mode !== 'business' && business.mode !== 'personal') {
      throw new BackupRefusal('bad-payload', 'business mode');
    }
    if (typeof business.currency !== 'string' || (business.currency !== '' && !isKnown(business.currency))) {
      throw new BackupRefusal('bad-payload', 'business currency');
    }
  }
  return payload;
}

/**
 * Read a backup. Everything is checked before a single row reaches the book: the magic, the header, the
 * wraps, every chunk's tag and counter, the payload digest, and the shape of every store.
 */
export async function readBackup(bytes: Uint8Array, options: ReadOptions): Promise<BackupPayload> {
  checkCrypto();
  if (bytes.length > MAX_BACKUP_BYTES) throw new BackupRefusal('too-large');
  if (bytes.length < MAGIC.length + 4) throw new BackupRefusal('truncated');
  const { header, headerBytes, at } = parseHeader(bytes);
  const chunks = readChunks(bytes, at, header.payload.chunks);
  const dataKey = await unwrapKey(header, options.password, options.recoveryKeyText);
  const headerHash = await sha256(headerBytes);
  const plain: Uint8Array[] = [];
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    if (chunk === undefined) throw new BackupRefusal('truncated');
    const counter = index + 1;
    const last = index === chunks.length - 1;
    const nonce = concat([fromBase64(header.cipher.noncePrefix), writeU64(counter)]);
    try {
      plain.push(await openSealed(dataKey, nonce, chunk, chunkAad(headerHash, counter, last)));
    } catch {
      throw new BackupRefusal('bad-digest', 'chunk ' + String(counter) + ' did not authenticate');
    }
  }
  const payloadBytes = concat(plain);
  if (payloadBytes.length !== header.payload.bytes) throw new BackupRefusal('bad-digest', 'length');
  const digest = await sha256(payloadBytes);
  if (!equalBytes(digest, fromBase64(header.payload.sha256))) {
    throw new BackupRefusal('bad-digest', 'payload digest');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeUtf8(payloadBytes));
  } catch {
    throw new BackupRefusal('bad-payload', 'not JSON');
  }
  return checkPayload(parsed);
}

/** The header of a file, for a screen that wants to say what it is looking at before asking for a password. */
export interface BackupSummary {
  readonly producer: string;
  readonly createdAt: number;
  readonly stores: number;
  readonly rows: number;
  /** The book the file was written from; a file from before the split is the business book. */
  readonly book: Mode;
}

export function readSummary(bytes: Uint8Array): BackupSummary {
  if (bytes.length > MAX_BACKUP_BYTES) throw new BackupRefusal('too-large');
  const { header } = parseHeader(bytes);
  return {
    producer: typeof header.producer === 'string' ? header.producer : '',
    createdAt: header.createdAt,
    stores: header.stores,
    rows: header.rows,
    book: header.book === 'personal' ? 'personal' : 'business',
  };
}
