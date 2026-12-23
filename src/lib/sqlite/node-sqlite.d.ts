/**
 * Node's own SQLite, declared for the type checker.
 *
 * The unit tests run the schema, the migrations, the backend and the carry-over against a real SQLite rather
 * than a stand-in, because the things worth testing here are SQL: a table that exists, a row that is inserted
 * once, a transaction that rolls back. Node 22 ships that database as `node:sqlite`; this repo does not carry
 * @types/node, so the small surface the tests use is declared here and nowhere else. Application code never
 * imports it: on a phone the database is the Capacitor plugin's.
 */
declare module 'node:sqlite' {
  export interface StatementResultingChanges {
    readonly changes: number | bigint;
    readonly lastInsertRowid: number | bigint;
  }

  export interface Statement {
    run(...params: unknown[]): StatementResultingChanges;
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
  }

  export interface Database {
    exec(sql: string): void;
    prepare(sql: string): Statement;
    close(): void;
  }

  export const DatabaseSync: new (path: string) => Database;
}
