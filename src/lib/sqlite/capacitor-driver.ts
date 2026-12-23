/**
 * The phone's SQLite, through the Capacitor plugin.
 *
 * Only types are imported at the top: the plugin itself comes in with a dynamic import, so the web build and
 * the browser tests never load a native plugin, and a browser without it still runs the app on localStorage.
 *
 * The connection is opened with the plugin's own version argument left at 1. That number is the plugin's
 * bookkeeping, not ours: the schema this app migrates is the one in schema.ts, and running two migration
 * mechanisms over one database is how a table gets built twice.
 */
import type { SqlDriver, SqlValue } from './driver';

export const DATABASE_NAME = 'qy';

type Connection = import('@capacitor-community/sqlite').SQLiteConnection;
type DbConnection = import('@capacitor-community/sqlite').SQLiteDBConnection;

export async function openDeviceDriver(database: string = DATABASE_NAME): Promise<SqlDriver> {
  const { CapacitorSQLite, SQLiteConnection } = await import('@capacitor-community/sqlite');
  const connection = new SQLiteConnection(CapacitorSQLite);
  const db = await connect(connection, database);
  await db.open();

  const driver: SqlDriver = {
    // transaction: false everywhere, because this driver runs its own transactions and the plugin's
    // implicit one would nest inside them.
    async exec(sql: string): Promise<void> {
      await db.execute(sql, false);
    },
    async all<T extends Record<string, unknown>>(
      sql: string,
      params: readonly SqlValue[] = [],
    ): Promise<T[]> {
      const result = await db.query(sql, [...params]);
      return (result.values ?? []) as T[];
    },
    async run(sql: string, params: readonly SqlValue[] = []): Promise<number> {
      const result = await db.run(sql, [...params], false);
      return result.changes?.changes ?? 0;
    },
    async begin(): Promise<void> {
      await db.beginTransaction();
    },
    async commit(): Promise<void> {
      await db.commitTransaction();
    },
    async rollback(): Promise<void> {
      await db.rollbackTransaction();
    },
    async close(): Promise<void> {
      await db.close();
      await connection.closeConnection(database, false);
    },
  };
  return driver;
}

/**
 * A reload inside the same WebView can find the connection already open, and createConnection refuses to make
 * a second one. Reuse what is there instead of failing the launch.
 */
async function connect(connection: Connection, database: string): Promise<DbConnection> {
  const consistency = await connection.checkConnectionsConsistency().catch(() => ({ result: false }));
  if (consistency.result === true) {
    const existing = await connection.isConnection(database, false).catch(() => ({ result: false }));
    if (existing.result === true) return connection.retrieveConnection(database, false);
  }
  return connection.createConnection(database, false, 'no-encryption', 1, false);
}
