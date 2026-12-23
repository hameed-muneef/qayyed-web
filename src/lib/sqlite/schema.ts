/**
 * The database's own schema: which version it is at, and how a database written by an older build gets there.
 *
 * Two versions exist in this app and they are not the same thing:
 *  - this one, the schema version, is about tables. It is recorded in `qy_schema`, one row per step applied,
 *    and it only ever moves forward: a database written by a newer build is refused, never guessed at.
 *  - the version inside each stored payload (`{"v": <n>, "data": ...}`) belongs to the store that owns the
 *    key, and is handled by defineStore in src/lib/storage.ts exactly as it was on localStorage. The schema
 *    keeps the payload as an opaque string so that no store's own migration has to be rewritten here.
 *
 * A step is a list of statements plus the version it produces. They are applied in order inside one
 * transaction each, so a build that crashes mid-upgrade comes back to a database that is either at the old
 * version or at the new one.
 */
import { inTransaction, type SqlDriver } from './driver';

export interface Migration {
  /** The schema version this step produces. Steps run 1..n with no gaps. */
  readonly to: number;
  readonly statements: readonly string[];
}

export const CURRENT_SCHEMA_VERSION = 1;

/** One row per applied step. The current version is the highest row, so the history is readable after the fact. */
const SCHEMA_TABLE = `CREATE TABLE IF NOT EXISTS qy_schema (
  version INTEGER PRIMARY KEY NOT NULL,
  applied_at TEXT NOT NULL
)`;

/** The book itself: the same key and the same envelope string the app kept in localStorage. */
const STORE_TABLE = `CREATE TABLE IF NOT EXISTS qy_store (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
)`;

/** What the app knows about this device rather than about the book: the schema version's siblings, like the
 * one-time carry-over flag. */
const META_TABLE = `CREATE TABLE IF NOT EXISTS qy_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
)`;

export const MIGRATIONS: readonly Migration[] = [
  { to: 1, statements: [SCHEMA_TABLE, STORE_TABLE, META_TABLE] },
];

/** The database says it is newer than this build can read. Refused, and the app says so instead of writing. */
export class SchemaTooNewError extends Error {
  readonly found: number;
  readonly supported: number;

  constructor(found: number, supported: number) {
    super(`the database is at schema ${found} and this build knows ${supported}`);
    this.name = 'SchemaTooNewError';
    this.found = found;
    this.supported = supported;
  }
}

export interface SchemaState {
  /** What the database was at before this run. */
  readonly from: number;
  /** What it is at now. */
  readonly version: number;
  /** The steps this run applied, in order. Empty when the database was already current. */
  readonly applied: readonly number[];
}

export interface MigrateOptions {
  readonly migrations?: readonly Migration[];
  readonly target?: number;
  readonly now?: () => number;
}

/** Steps must be 1..n with no gap and no empty step: a hole is a version nothing can migrate from. */
function orderedSteps(migrations: readonly Migration[]): Migration[] {
  const steps = [...migrations].sort((a, b) => a.to - b.to);
  steps.forEach((step, index) => {
    const expected = index + 1;
    if (step.to !== expected) {
      throw new Error(`migrations must run 1..n without a gap: expected ${expected}, found ${step.to}`);
    }
    if (step.statements.length === 0) throw new Error(`migration ${step.to} has no statements`);
  });
  return steps;
}

/**
 * The schema version of this database. A database that has never been created has no ledger table yet and is
 * at 0; asking must not throw, because that is the normal first-run case.
 */
export async function schemaVersion(driver: SqlDriver): Promise<number> {
  const table = await driver.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'qy_schema'",
  );
  if (table.length === 0) return 0;
  const rows = await driver.all<{ version: number }>(
    'SELECT COALESCE(MAX(version), 0) AS version FROM qy_schema',
  );
  return Number(rows[0]?.['version'] ?? 0);
}

/**
 * Brings the database up to the current schema. On a database that already has it, this reads one row and
 * writes nothing, so it is safe to call on every launch.
 */
export async function migrate(driver: SqlDriver, options: MigrateOptions = {}): Promise<SchemaState> {
  const steps = orderedSteps(options.migrations ?? MIGRATIONS);
  const target = options.target ?? CURRENT_SCHEMA_VERSION;
  const now = options.now ?? Date.now;
  const from = await schemaVersion(driver);
  if (from > target) throw new SchemaTooNewError(from, target);

  const applied: number[] = [];
  for (const step of steps) {
    if (step.to <= from) continue;
    if (step.to > target) break;
    await inTransaction(driver, async () => {
      for (const statement of step.statements) await driver.exec(statement);
      await driver.run('INSERT INTO qy_schema (version, applied_at) VALUES (?, ?)', [
        step.to,
        new Date(now()).toISOString(),
      ]);
    });
    applied.push(step.to);
  }
  return { from, version: Math.max(from, target), applied };
}
