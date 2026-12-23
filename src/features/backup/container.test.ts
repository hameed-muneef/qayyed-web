import { describe, expect, it } from 'vitest';
import { setBook } from '../../lib/storage';
import { restoreBookRefusal } from './book';
import {
  BackupRefusal,
  countRows,
  readBackup,
  readSummary,
  writeBackup,
  type BackupPayload,
} from './container';

const FAST = 10_000;

function payload(rows = 2): BackupPayload {
  return {
    format: 'qybook/1',
    app: 'qayyed-web',
    createdAt: 1_700_000_000_000,
    business: { name: 'بقالة النور', mode: 'business', currency: 'EGP' },
    stores: [
      {
        key: 'qy.debts.entries',
        v: 1,
        data: Array.from({ length: rows }, (_, index) => ({ id: 'e' + String(index), amountMinor: 1000 })),
      },
      { key: 'qy.settings.business', v: 1, data: { name: 'بقالة النور', country: 'EG', createdAt: 1 } },
    ],
  };
}

async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'no-refusal';
  } catch (error) {
    return error instanceof BackupRefusal ? error.code : 'other';
  }
}

describe('the backup container', () => {
  it('writes a file and reads it back with the password', async () => {
    const written = await writeBackup(payload(), { password: 'a long password', iterations: FAST });
    const read = await readBackup(written.bytes, { password: 'a long password' });
    expect(read).toEqual(payload());
    expect(written.storeCount).toBe(2);
    expect(written.rowCount).toBe(3);
    expect(written.fileName).toMatch(/^qayyed-\d{8}-\d{4}\.qyb$/);
  });

  it('reads back with the recovery key instead of the password', async () => {
    const written = await writeBackup(payload(), { password: 'a long password', iterations: FAST });
    const read = await readBackup(written.bytes, { recoveryKeyText: written.recoveryKeyText });
    expect(read.stores).toHaveLength(2);
  });

  it('refuses the wrong password', async () => {
    const written = await writeBackup(payload(), { password: 'a long password', iterations: FAST });
    expect(await refusal(readBackup(written.bytes, { password: 'a long passworD' }))).toBe('wrong-password');
  });

  it('refuses a recovery key that is not this file\u2019s', async () => {
    const written = await writeBackup(payload(), { password: 'a long password', iterations: FAST });
    const other = await writeBackup(payload(), { password: 'a long password', iterations: FAST });
    expect(await refusal(readBackup(written.bytes, { recoveryKeyText: other.recoveryKeyText }))).toBe(
      'wrong-recovery-key',
    );
  });

  it('refuses a file whose bytes were changed', async () => {
    const written = await writeBackup(payload(), { password: 'a long password', iterations: FAST });
    const tampered = new Uint8Array(written.bytes);
    const last = tampered.length - 1;
    tampered[last] = (tampered[last] ?? 0) ^ 0x01;
    expect(await refusal(readBackup(tampered, { password: 'a long password' }))).toBe('bad-digest');
  });

  it('refuses a file that is not ours before asking for a password', async () => {
    const foreign = new TextEncoder().encode('PK\u0003\u0004 and a lot of other bytes that are not a backup');
    expect(await refusal(readBackup(foreign, { password: 'a long password' }))).toBe('bad-magic');
  });

  it('refuses a truncated file', async () => {
    const written = await writeBackup(payload(200), { password: 'a long password', iterations: FAST });
    const cut = written.bytes.slice(0, Math.floor(written.bytes.length / 2));
    expect(['truncated', 'bad-digest', 'bad-header']).toContain(
      await refusal(readBackup(cut, { password: 'a long password' })),
    );
  });

  it('refuses a short password and an empty book', async () => {
    expect(await refusal(writeBackup(payload(), { password: 'short', iterations: FAST }))).toBe(
      'weak-password',
    );
    expect(
      await refusal(
        writeBackup({ ...payload(), stores: [] }, { password: 'a long password', iterations: FAST }),
      ),
    ).toBe('empty-payload');
  });

  it('refuses a store key that is not shaped like a store key', async () => {
    const bad: BackupPayload = {
      ...payload(),
      stores: [{ key: 'not-a-key', v: 1, data: {} }],
    };
    const written = await writeBackup(bad, { password: 'a long password', iterations: FAST });
    expect(await refusal(readBackup(written.bytes, { password: 'a long password' }))).toBe('bad-payload');
  });

  it('says what is in a file before a password is typed', async () => {
    const written = await writeBackup(payload(5), { password: 'a long password', iterations: FAST });
    const summary = readSummary(written.bytes);
    expect(summary.stores).toBe(2);
    expect(summary.rows).toBe(6);
  });

  it('counts rows the way the screens report them', () => {
    expect(
      countRows([
        { key: 'qy.a.b', v: 1, data: [1, 2, 3] },
        { key: 'qy.a.c', v: 1, data: { name: 'x' } },
        { key: 'qy.a.d', v: 1, data: 'text' },
      ]),
    ).toBe(4);
  });
});

describe('the book a backup came from', () => {
  it('is written into the file itself, not into its name', async () => {
    setBook('personal');
    const file = await writeBackup(
      {
        format: 'qybook/1',
        app: 'qayyed-web',
        createdAt: 1,
        business: null,
        stores: [{ key: 'qy.debts.parties', v: 1, data: [] }],
      },
      { password: 'secret-passphrase', iterations: FAST },
    );
    expect(readSummary(file.bytes).book).toBe('personal');
    setBook('business');
    // The bytes still say personal, although the business book is the one open.
    expect(readSummary(file.bytes).book).toBe('personal');
  });
});

describe('restoreBookRefusal', () => {
  it('refuses a file from the other book, in both directions', () => {
    expect(restoreBookRefusal('personal', 'business')).toBe('wrongBook');
    expect(restoreBookRefusal('business', 'personal')).toBe('wrongBook');
  });

  it('allows a file from the book that is open', () => {
    expect(restoreBookRefusal('business', 'business')).toBeNull();
    expect(restoreBookRefusal('personal', 'personal')).toBeNull();
  });
});
