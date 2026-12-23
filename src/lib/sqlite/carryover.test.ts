import { describe, expect, it } from 'vitest';
import { CARRY_OVER_FLAG, carryOverFromLocalStorage } from './carryover';
import type { SqlDriver } from './driver';
import { migrate } from './schema';
import { createMemorySource, createNodeDriver } from './test-driver';

const BOOK = '{"v":1,"data":[{"id":"a","amountMinor":500}]}';

async function open(): Promise<SqlDriver> {
  const driver = createNodeDriver();
  await migrate(driver);
  return driver;
}

async function valueOf(driver: SqlDriver, key: string): Promise<string | null> {
  const rows = await driver.all<{ value: string }>('SELECT value FROM qy_store WHERE key = ?', [key]);
  return rows[0]?.['value'] ?? null;
}

async function flagRows(driver: SqlDriver): Promise<number> {
  const rows = await driver.all<{ n: number }>('SELECT COUNT(*) AS n FROM qy_meta WHERE key = ?', [
    CARRY_OVER_FLAG,
  ]);
  return Number(rows[0]?.['n']);
}

describe('moving the old book out of localStorage', () => {
  it('copies the store keys, byte for byte, and leaves the device preferences alone', async () => {
    const driver = await open();
    const source = createMemorySource({
      'qy.cashbook.entries': BOOK,
      'qy.backup.state': '{"v":1,"data":{}}',
      'qy.prefs.theme': 'dark',
      'not-a-store': 'x',
    });

    const result = await carryOverFromLocalStorage(driver, source);

    expect(result.ran).toBe(true);
    expect(result.carried).toEqual(['qy.cashbook.entries', 'qy.backup.state']);
    expect(result.kept).toEqual([]);
    expect(await valueOf(driver, 'qy.cashbook.entries')).toBe(BOOK);
    expect(await valueOf(driver, 'qy.prefs.theme')).toBeNull();
    // The theme is read before the first paint, outside the storage edge, so it stays where it is.
    expect(source.getItem('qy.prefs.theme')).toBe('dark');
    expect(source.getItem('qy.cashbook.entries')).toBeNull();
    expect(source.getItem('not-a-store')).toBe('x');
    expect(result.cleared).toBe(2);
    await driver.close();
  });

  it('runs once: a second launch copies nothing and duplicates nothing', async () => {
    const driver = await open();
    const source = createMemorySource({ 'qy.cashbook.entries': BOOK });
    await carryOverFromLocalStorage(driver, source);

    source.map.set('qy.cashbook.entries', '{"v":1,"data":[{"id":"b","amountMinor":1}]}');
    const again = await carryOverFromLocalStorage(driver, source);

    expect(again.ran).toBe(false);
    expect(again.carried).toEqual([]);
    expect(await valueOf(driver, 'qy.cashbook.entries')).toBe(BOOK);
    expect(await flagRows(driver)).toBe(1);
    await driver.close();
  });

  it('keeps the value the database already has, and says which key it was', async () => {
    const driver = await open();
    await driver.run('INSERT INTO qy_store (key, value, updated_at) VALUES (?, ?, ?)', [
      'qy.cashbook.entries',
      '{"v":1,"data":[{"id":"newer","amountMinor":900}]}',
      1,
    ]);
    const source = createMemorySource({ 'qy.cashbook.entries': BOOK });

    const result = await carryOverFromLocalStorage(driver, source);

    expect(result.carried).toEqual([]);
    expect(result.kept).toEqual(['qy.cashbook.entries']);
    expect(await valueOf(driver, 'qy.cashbook.entries')).toContain('newer');
    // The old copy is not the newer one, so it is left where it is rather than deleted as if it had been moved.
    expect(source.getItem('qy.cashbook.entries')).toBe(BOOK);
    expect(result.cleared).toBe(0);
    await driver.close();
  });

  it('is harmless when the flag is lost after the copy landed', async () => {
    const driver = await open();
    const source = createMemorySource({ 'qy.cashbook.entries': BOOK });
    await carryOverFromLocalStorage(driver, source);
    await driver.run('DELETE FROM qy_meta WHERE key = ?', [CARRY_OVER_FLAG]);

    const again = await carryOverFromLocalStorage(driver, source);

    expect(again.carried).toEqual([]);
    const rows = await driver.all<{ n: number }>('SELECT COUNT(*) AS n FROM qy_store');
    expect(Number(rows[0]?.['n'])).toBe(1);
    expect(await valueOf(driver, 'qy.cashbook.entries')).toBe(BOOK);
    await driver.close();
  });

  it('carries a damaged payload as it is, so it stays damaged rather than becoming an empty book', async () => {
    const driver = await open();
    const source = createMemorySource({ 'qy.debts.entries': 'not json at all' });

    const result = await carryOverFromLocalStorage(driver, source);

    expect(result.carried).toEqual(['qy.debts.entries']);
    expect(await valueOf(driver, 'qy.debts.entries')).toBe('not json at all');
    await driver.close();
  });

  it('does nothing at all when there is no old book to read', async () => {
    const driver = await open();
    const result = await carryOverFromLocalStorage(driver, null);

    expect(result.ran).toBe(false);
    expect(await flagRows(driver)).toBe(0);
    await driver.close();
  });
});
