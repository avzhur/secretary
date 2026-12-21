import type { DB } from '../db';
import { DEFAULT_SETTINGS, type Settings } from '../../shared/settings';
import { settingsPatchSchema, type SettingsPatch } from '../../shared/schemas';

export { settingsPatchSchema };
export type { SettingsPatch };

const KEY = 'app';

function mergeGroup<T extends object>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== 'object') return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    if (value !== undefined && key in out) out[key] = value;
  }
  return out as T;
}

/** Послойное объединение: неизвестные ключи игнорируются, вложенные группы сливаются по полям. */
export function mergeSettings(base: Settings, patch: Record<string, unknown>): Settings {
  const next = mergeGroup(base, patch);
  next.llm = mergeGroup(base.llm, patch.llm as object);
  next.telegram = mergeGroup(base.telegram, patch.telegram as object);
  if (!Array.isArray(next.workDays)) next.workDays = DEFAULT_SETTINGS.workDays;
  if (!Array.isArray(next.defaultReminders)) next.defaultReminders = DEFAULT_SETTINGS.defaultReminders;
  return next;
}

export function getSettings(db: DB): Settings {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as
    | { value: string }
    | undefined;
  let stored: Record<string, unknown> = {};
  if (row) {
    try {
      stored = JSON.parse(row.value) as Record<string, unknown>;
    } catch {
      stored = {};
    }
  }
  return mergeSettings(DEFAULT_SETTINGS, stored);
}

export function saveSettings(db: DB, settings: Settings): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(KEY, JSON.stringify(settings));
}

/**
 * Обновляет настройки. Секреты (apiKey, botToken) меняются только если поле пришло явным ключом:
 * поле отсутствует — значение сохраняется, пустая строка — очищается.
 */
export function updateSettings(db: DB, patch: SettingsPatch): Settings {
  const current = getSettings(db);
  const next = mergeSettings(current, patch as unknown as Record<string, unknown>);
  if (next.workEnd <= next.workStart) next.workEnd = current.workEnd;
  saveSettings(db, next);
  return next;
}

export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
