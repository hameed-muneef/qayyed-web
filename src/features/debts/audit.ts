/**
 * The edit log's hash chain.
 *
 * Each row carries the hash of the row before it and a hash of its own fields, so a row edited in storage
 * after the fact no longer matches the chain and `firstBroken` points at it. This is a local tamper check on
 * one device's localStorage, not a signature: whoever can rewrite the whole chain can rewrite it consistently.
 *
 * The canonical form is this repo's: `len:value` parts joined by U+001F, the optional reason included only
 * when it is present, hashed together with the previous hash through SHA-256 (Web Crypto). It is NOT yet
 * proven byte-compatible with the Kotlin app's AuditChain.kt, which is not in this repository; that parity is
 * a separate task before a .qyb written by the Android app can be verified here.
 */

const SEP = '\u001F';

export interface AuditRow {
  readonly seq: number;
  readonly at: number;
  readonly actor: string;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly beforeJson: string | null;
  readonly afterJson: string | null;
  readonly reason: string | null;
  readonly prevHash: string;
  readonly hash: string;
}

export type AuditInput = Omit<AuditRow, 'seq' | 'prevHash' | 'hash'>;

function part(value: string): string {
  return value.length + ':' + value;
}

/** The fields of one row in a fixed order, with the reason only when the row has one. */
export function canonicalFields(row: Omit<AuditRow, 'hash'>): string {
  const parts = [
    part(String(row.seq)),
    part(String(row.at)),
    part(row.actor),
    part(row.action),
    part(row.entityType),
    part(row.entityId),
    part(row.beforeJson ?? ''),
    part(row.afterJson ?? ''),
  ];
  if (row.reason !== null) parts.push(part(row.reason));
  return parts.join(SEP);
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Append one row to the chain: the previous hash in, the new row out. Pure apart from the digest. */
export async function appendAudit(chain: readonly AuditRow[], input: AuditInput): Promise<AuditRow> {
  const last = chain.length === 0 ? null : (chain[chain.length - 1] ?? null);
  const seq = last === null ? 1 : last.seq + 1;
  const prevHash = last === null ? '' : last.hash;
  const body: Omit<AuditRow, 'hash'> = { ...input, seq, prevHash };
  const hash = await sha256Hex(prevHash + canonicalFields(body));
  return { ...body, hash };
}

/**
 * The index of the first row that does not match the chain, or -1 when the chain is whole.
 * `rehash` is injected so a test can prove the check can fail, rather than trusting a hash it computed.
 */
export async function firstBroken(
  chain: readonly AuditRow[],
  rehash: (text: string) => Promise<string> = sha256Hex,
): Promise<number> {
  let previous = '';
  for (let index = 0; index < chain.length; index += 1) {
    const row = chain[index];
    if (row === undefined) return index;
    if (row.prevHash !== previous) return index;
    const expected = await rehash(previous + canonicalFields(row));
    if (expected !== row.hash) return index;
    previous = row.hash;
  }
  return -1;
}
