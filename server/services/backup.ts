import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { format } from 'date-fns';
import type { SQLInputValue } from 'node:sqlite';
import { tx, type DB } from '../db';
import { badRequest } from '../lib/http';
import type { DateString } from '../../shared/types';

/** Таблицы полной копии. Порядок — от родителей к детям: так же вставляются и в обратном порядке удаляются. */
const TABLES = [
  'projects',
  'tags',
  'tasks',
  'task_tags',
  'events',
  'event_tags',
  'notes',
  'note_tags',
  'links',
  'habits',
  'habit_checks',
  'pomodoro_sessions',
  'assistant_threads',
  'assistant_messages',
] as const;

type TableName = (typeof TABLES)[number] | 'settings';
const ALL_TABLES: TableName[] = [...TABLES, 'settings'];
const KEEP_BACKUPS = 14;

const BACKUP_NAME = /^secretary-(\d{4})(\d{2})(\d{2})-\d{4}\.db$/;

export interface BackupInfo {
  name: string;
  size: number;
  /** Локальная дата создания */
  date: DateString;
}

export const backupsDir = (dataDir: string): string => path.join(dataDir, 'backups');

export function listBackups(dir: string): BackupInfo[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => BACKUP_NAME.test(name))
    .map((name) => {
      const match = BACKUP_NAME.exec(name)!;
      return {
        name,
        size: statSync(path.join(dir, name)).size,
        date: `${match[1]}-${match[2]}-${match[3]}`,
      };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

/**
 * Копия базы через VACUUM INTO: согласованное состояние даже при открытом соединении.
 * Возвращает имя файла; если за эту минуту копия уже есть — не создаёт вторую.
 */
export function createBackup(db: DB, dataDir: string): string {
  const dir = backupsDir(dataDir);
  mkdirSync(dir, { recursive: true });
  const name = `secretary-${format(new Date(), 'yyyyMMdd-HHmm')}.db`;
  const file = path.join(dir, name);
  if (!existsSync(file)) db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  pruneBackups(dir);
  return name;
}

export function pruneBackups(dir: string, keep = KEEP_BACKUPS): void {
  for (const backup of listBackups(dir).slice(keep)) unlinkSync(path.join(dir, backup.name));
}

// --- Экспорт и импорт JSON ---------------------------------------------------

export interface ExportPayload {
  version: number;
  exportedAt: string;
  /** Имя таблицы → строки. Проверка, что каждая таблица — список, делается при импорте. */
  data: Record<string, unknown>;
}

/** Убирает ключ ассистента и токен бота: файл копии не должен разносить секреты. */
export function withoutSecrets(settingsJson: string): string {
  try {
    const settings = JSON.parse(settingsJson) as { llm?: { apiKey?: unknown }; telegram?: { botToken?: unknown } };
    if (settings.llm) delete settings.llm.apiKey;
    if (settings.telegram) delete settings.telegram.botToken;
    return JSON.stringify(settings);
  } catch {
    return settingsJson;
  }
}

export function exportData(db: DB): ExportPayload {
  const data: Record<string, unknown[]> = {};
  for (const table of TABLES) data[table] = db.prepare(`SELECT * FROM ${table}`).all();
  const settings = db.prepare("SELECT value FROM settings WHERE key = 'app'").get() as { value: string } | undefined;
  data.settings = settings ? [{ key: 'app', value: withoutSecrets(settings.value) }] : [];
  return { version: 1, exportedAt: new Date().toISOString(), data };
}
/** STRICT-таблицы требуют точных типов: во внешнем файле логические поля могут быть true/false. */
function columnValue(value: unknown, type: string): SQLInputValue {
  if (value === undefined || value === null) return null;
  if (type === 'INTEGER' && typeof value === 'boolean') return value ? 1 : 0;
  if (type === 'TEXT' && typeof value !== 'string') return String(value);
  return value as SQLInputValue;
}

/**
 * Полностью заменяет содержимое базы данными из копии. Отсутствующие в файле таблицы очищаются.
 * Перед вызовом нужно создать резервную копию — это делает маршрут.
 */
export function importData(db: DB, payload: ExportPayload): Record<string, number> {
  // Проверка до транзакции: неполный файл не должен трогать базу
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  for (const table of ALL_TABLES) {
    const rows = payload.data[table];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) throw badRequest(`Раздел «${table}» должен быть списком`);
    for (const row of rows) {
      if (row === null || typeof row !== 'object' || Array.isArray(row)) {
        throw badRequest(`Запись в разделе «${table}» должна быть объектом`);
      }
    }
    tables[table] = rows as Array<Record<string, unknown>>;
  }

  return tx(db, () => {
    // Сначала дети, затем родители: внешние ключи не нарушаются
    for (const table of [...ALL_TABLES].reverse()) db.prepare(`DELETE FROM ${table}`).run();

    const counts: Record<string, number> = {};
    for (const table of ALL_TABLES) {
      const rows = tables[table];
      if (!rows || rows.length === 0) continue;
      const typeOf = new Map(
        (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string; type: string }>).map((c) => [
          c.name,
          c.type,
        ] as const),
      );
      for (const row of rows) {
        // Неизвестные столбцы пропускаются, отсутствующие получают значения по умолчанию
        const entries = Object.entries(row).filter(([key]) => typeOf.has(key));
        const columns = entries.map(([key]) => key).join(', ');
        const marks = entries.map(() => '?').join(', ');
        db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${marks})`).run(
          ...entries.map(([key, value]) => columnValue(value, typeOf.get(key) ?? '')),
        );
      }
      counts[table] = rows.length;
    }
    return counts;
  });
}
