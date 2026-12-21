export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const migrations: Migration[] = [
  {
    version: 1,
    name: 'init',
    // Таблицу meta создаёт migrate() до применения миграций — здесь её повторять нельзя
    sql: `
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'indigo',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'done', 'archived')),
  deadline TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT,
  deleted_at TEXT
) STRICT;

CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done', 'cancelled')),
  priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
  due_date TEXT,
  due_time TEXT,
  scheduled_start TEXT,
  scheduled_end TEXT,
  estimate_minutes INTEGER,
  parent_id TEXT,
  rrule TEXT,
  inbox INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;

CREATE INDEX tasks_due ON tasks(due_date);
CREATE INDEX tasks_project ON tasks(project_id);
CREATE INDEX tasks_parent ON tasks(parent_id);

CREATE TABLE task_tags (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, tag_id)
) STRICT;

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'event' CHECK (kind IN ('event', 'meeting')),
  description TEXT NOT NULL DEFAULT '',
  location TEXT,
  video_url TEXT,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  rrule TEXT,
  reminders TEXT NOT NULL DEFAULT '[]',
  participants TEXT NOT NULL DEFAULT '[]',
  agenda TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done', 'cancelled')),
  parent_id TEXT,
  original_start TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;

CREATE INDEX events_start ON events(start_at);
CREATE INDEX events_parent ON events(parent_id);

CREATE TABLE event_tags (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, tag_id)
) STRICT;

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  inbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;

CREATE INDEX notes_project ON notes(project_id);

CREATE TABLE note_tags (
  note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (note_id, tag_id)
) STRICT;

CREATE TABLE links (
  from_type TEXT NOT NULL,
  from_id TEXT NOT NULL,
  to_type TEXT NOT NULL,
  to_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (from_type, from_id, to_type, to_id)
) STRICT;

CREATE INDEX links_to ON links(to_type, to_id);

CREATE TABLE habits (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  emoji TEXT,
  color TEXT,
  week_days TEXT NOT NULL DEFAULT '[1,2,3,4,5,6,7]',
  target_per_week INTEGER,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  archived_at TEXT,
  deleted_at TEXT
) STRICT;

CREATE TABLE habit_checks (
  habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (habit_id, date)
) STRICT;

CREATE TABLE pomodoro_sessions (
  id TEXT PRIMARY KEY,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('focus', 'short', 'long')),
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL
) STRICT;

CREATE INDEX pomodoro_started ON pomodoro_sessions(started_at);

CREATE TABLE assistant_threads (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE assistant_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL DEFAULT '',
  tool_calls TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX assistant_messages_thread ON assistant_messages(thread_id, created_at);

CREATE TABLE notifications_sent (
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  scheduled_for TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (item_type, item_id, kind, scheduled_for)
) STRICT;

CREATE TABLE weather_cache (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  fetched_at TEXT NOT NULL
) STRICT;
`,
  },
  {
    version: 2,
    name: 'task_occurrences',
    // Повторяющаяся задача может изменить один повтор: он становится отдельной задачей-исключением
    // (is_exception = 1), привязанной к исходной дате повтора (series_date). Выполненные повторы тоже
    // хранят исходную дату в series_date, чтобы серия их больше не предлагала.
    sql: `
ALTER TABLE tasks ADD COLUMN series_date TEXT;
ALTER TABLE tasks ADD COLUMN is_exception INTEGER NOT NULL DEFAULT 0;

UPDATE tasks
SET series_date = due_date
WHERE parent_id IS NOT NULL
  AND due_date IS NOT NULL
  AND parent_id IN (SELECT id FROM tasks WHERE rrule IS NOT NULL);

CREATE INDEX tasks_series ON tasks(parent_id, series_date);
`,
  },
];
