import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, MIGRATIONS, SchemaTooNewError, migrate, schemaVersion } from './schema';
import type { Migration } from './schema';
import { createNodeDriver } from './test-driver';
import type { SqlDriver } from './driver';

async function tablesOf(driver: SqlDriver): Promise<string[]> {
  const rows = await driver.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  );
  return rows.map((row) => String(row['name']));
}

const THREE_STEPS: readonly Migration[] = [
  {
    to: 1,
    statements: [
      'CREATE TABLE IF NOT EXISTS qy_schema (version INTEGER PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL)',
    ],
  },
  {
    to: 2,
    statements: [
      'CREATE TABLE IF NOT EXISTS qy_store (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL)',
    ],
  },
  {
    to: 3,
    statements: ['CREATE TABLE IF NOT EXISTS qy_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)'],
  },
];

describe('the database schema', () => {
  it('creates the tables on a database that has never been opened', async () => {
    const driver = createNodeDriver();
    expect(await schemaVersion(driver)).toBe(0);

    const state = await migrate(driver);

    expect(state.from).toBe(0);
    expect(state.version).toBe(CURRENT_SCHEMA_VERSION);
    expect(state.applied).toEqual([1]);
    expect(await tablesOf(driver)).toEqual(['qy_meta', 'qy_schema', 'qy_store']);
    await driver.close();
  });

  it('writes nothing on a launch where the database is already current', async () => {
    const driver = createNodeDriver();
    await migrate(driver);
    const again = await migrate(driver);

    expect(again.applied).toEqual([]);
    expect(again.from).toBe(CURRENT_SCHEMA_VERSION);
    const ledger = await driver.all<{ n: number }>('SELECT COUNT(*) AS n FROM qy_schema');
    expect(Number(ledger[0]?.['n'])).toBe(1);
    await driver.close();
  });

  it('applies only the steps a database is missing, and records each once', async () => {
    const driver = createNodeDriver();
    const first = await migrate(driver, { migrations: THREE_STEPS, target: 1 });
    expect(first.applied).toEqual([1]);

    const rest = await migrate(driver, { migrations: THREE_STEPS, target: 3 });
    expect(rest.from).toBe(1);
    expect(rest.applied).toEqual([2, 3]);

    const ledger = await driver.all<{ version: number }>('SELECT version FROM qy_schema ORDER BY version');
    expect(ledger.map((row) => Number(row['version']))).toEqual([1, 2, 3]);
    await driver.close();
  });

  it('refuses a database written by a newer build instead of guessing at it', async () => {
    const driver = createNodeDriver();
    await migrate(driver, { migrations: THREE_STEPS, target: 3 });

    await expect(migrate(driver, { migrations: THREE_STEPS, target: 1 })).rejects.toBeInstanceOf(
      SchemaTooNewError,
    );
    expect(await schemaVersion(driver)).toBe(3);
    await driver.close();
  });

  it('rolls a failing step back and leaves the version where it was', async () => {
    const driver = createNodeDriver();
    const broken: readonly Migration[] = [
      {
        to: 1,
        statements: ['CREATE TABLE qy_store (key TEXT PRIMARY KEY NOT NULL)', 'CREATE TABLE broken ('],
      },
    ];

    await expect(migrate(driver, { migrations: broken, target: 1 })).rejects.toThrow();
    expect(await schemaVersion(driver)).toBe(0);
    expect(await tablesOf(driver)).toEqual([]);
    await driver.close();
  });

  it('refuses a migration list with a gap or an empty step', async () => {
    const driver = createNodeDriver();
    await expect(
      migrate(driver, { migrations: [{ to: 2, statements: ['SELECT 1'] }], target: 2 }),
    ).rejects.toThrow(/gap/);
    await expect(migrate(driver, { migrations: [{ to: 1, statements: [] }], target: 1 })).rejects.toThrow(
      /no statements/,
    );
    await driver.close();
  });

  it('ships one migration for the version this build expects', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
    expect(MIGRATIONS.map((step) => step.to)).toEqual([1]);
  });
});
