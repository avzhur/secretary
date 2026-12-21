import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrations } from './migrations';
import { registerSearchFunctions } from './services/search';

export type DB = DatabaseSync;

export function openDatabase(file: string): DB {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  registerSearchFunctions(db);
  return db;
}

export function migrate(db: DB): number {
  db.exec(
    'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;',
  );
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as
    | { value: string }
    | undefined;
  let version = row ? Number(row.value) : 0;
  if (!Number.isFinite(version)) version = 0;

  for (const migration of migrations) {
    if (migration.version <= version) continue;
    db.exec('BEGIN');
    try {
      db.exec(migration.sql);
      db.prepare(
        "INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(String(migration.version));
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`Миграция ${migration.version} (${migration.name}) не удалась`, { cause: err });
    }
    version = migration.version;
  }
  return version;
}

/** Выполняет fn в транзакции; при ошибке откатывает и пробрасывает исключение. */
export function tx<T>(db: DB, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Открывает базу в памяти со всеми миграциями — для тестов. */
export function openMemoryDatabase(): DB {
  const db = openDatabase(':memory:');
  migrate(db);
  return db;
}
