import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as schema from './schema.js';

export type Db = BetterSQLite3Database<typeof schema>;

export interface CreatedDb {
  sqlite: Database.Database;
  db: Db;
}

export function resolveMigrationsFolder(): string {
  const candidates = [
    join(process.cwd(), 'drizzle'),
    resolve(dirname(fileURLToPath(import.meta.url)), '../../drizzle'),
    resolve(dirname(fileURLToPath(import.meta.url)), '../../../drizzle'),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'meta', '_journal.json'))) return candidate;
  }
  // Fall back to the cwd candidate so migrate() fails with a clear path error.
  return candidates[0] as string;
}

export function createDb(databasePath: string): CreatedDb {
  const isMemory = databasePath === ':memory:';
  if (!isMemory) {
    const dir = dirname(resolve(databasePath));
    mkdirSync(dir, { recursive: true });
  }
  const sqlite = new Database(databasePath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}

export function runMigrations(created: CreatedDb): void {
  migrate(created.db, { migrationsFolder: resolveMigrationsFolder() });
  created.sqlite.pragma('foreign_keys = ON');
}

/** Convenience for tests and the CLI: open a DB and apply all migrations. */
export function openMigratedDb(databasePath: string): CreatedDb {
  const created = createDb(databasePath);
  runMigrations(created);
  return created;
}
