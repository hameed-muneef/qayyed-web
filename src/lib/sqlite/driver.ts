/**
 * The one thing the SQLite layer needs from a database: statements in, rows out.
 *
 * It is a seam, not a wrapper: the migrations, the backend and the carry-over are written against this
 * interface, so the unit tests can run them against a real SQLite (Node's own driver) and the phone runs them
 * against the Capacitor plugin's connection, without either side knowing about the other. Nothing above
 * src/lib/storage.ts sees this file.
 */

export type SqlValue = string | number | null;

export interface SqlDriver {
  /** Runs SQL that takes no parameters: one DDL statement, or one migration step. */
  exec(sql: string): Promise<void>;
  /** Reads rows. */
  all<T extends Record<string, unknown>>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  /** Writes, and returns how many rows changed. */
  run(sql: string, params?: readonly SqlValue[]): Promise<number>;
  begin(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Runs `work` inside one transaction. A step that throws is rolled back, so a schema is never left half
 * written: either the version and the tables that go with it both move, or neither does.
 */
export async function inTransaction<T>(driver: SqlDriver, work: () => Promise<T>): Promise<T> {
  await driver.begin();
  try {
    const result = await work();
    await driver.commit();
    return result;
  } catch (error) {
    try {
      await driver.rollback();
    } catch {
      /* the failure that brought us here is the one worth reporting */
    }
    throw error;
  }
}
