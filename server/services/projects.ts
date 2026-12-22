import { tx, type DB } from '../db';
import { badRequest } from '../lib/http';
import { DEFAULT_PROJECT_COLOR, PROJECT_COLOR_HEX } from '../../shared/constants';
import type { Project, ProjectStatus } from '../../shared/types';
import type { ProjectCreateInput, ProjectUpdateInput } from '../../shared/schemas';
import { uid } from '../../shared/utils';

export type ProjectRow = {
  id: string;
  title: string;
  description: string;
  color: string;
  status: ProjectStatus;
  deadline: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  deleted_at: string | null;
}

const COLUMNS =
  'id, title, description, color, status, deadline, position, created_at, updated_at, archived_at, deleted_at';

export function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    color: row.color,
    status: row.status,
    deadline: row.deadline,
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}

export function getProjectRow(db: DB, id: string): ProjectRow | undefined {
  return db.prepare(`SELECT ${COLUMNS} FROM projects WHERE id = ?`).get(id) as ProjectRow | undefined;
}

export function getProject(db: DB, id: string): Project | null {
  const row = getProjectRow(db, id);
  return row && !row.deleted_at ? toProject(row) : null;
}

/** Проверяет, что проект существует и не удалён; иначе — понятная ошибка вместо сбоя внешнего ключа. */
export function assertProject(db: DB, projectId: string | null | undefined): void {
  if (projectId && !getProject(db, projectId)) throw badRequest('Проект не найден');
}

export function listProjects(db: DB, options: { includeArchived?: boolean } = {}): Project[] {
  const where = ['deleted_at IS NULL'];
  if (!options.includeArchived) where.push("status != 'archived'");
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM projects WHERE ${where.join(' AND ')} ORDER BY position, created_at`)
    .all() as ProjectRow[];
  return rows.map(toProject);
}

function normalizeColor(color: string | undefined): string {
  if (!color) return DEFAULT_PROJECT_COLOR;
  return PROJECT_COLOR_HEX[color] ? color : DEFAULT_PROJECT_COLOR;
}

export function createProject(db: DB, input: ProjectCreateInput): Project {
  const now = new Date().toISOString();
  const id = uid();
  const status = input.status ?? 'active';
  const max = db.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM projects').get() as { p: number };
  db.prepare(
    `INSERT INTO projects (id, title, description, color, status, deadline, position, created_at, updated_at, archived_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.title,
    input.description ?? '',
    normalizeColor(input.color),
    status,
    input.deadline ?? null,
    max.p + 10,
    now,
    now,
    status === 'archived' ? now : null,
  );
  return getProject(db, id)!;
}

export function updateProject(db: DB, id: string, patch: ProjectUpdateInput): Project | null {
  const row = getProjectRow(db, id);
  if (!row || row.deleted_at) return null;
  const now = new Date().toISOString();
  const status = patch.status ?? row.status;
  const archivedAt =
    status === 'archived' ? row.archived_at ?? now : patch.status !== undefined ? null : row.archived_at;
  db.prepare(
    `UPDATE projects SET title = ?, description = ?, color = ?, status = ?, deadline = ?, archived_at = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    patch.title ?? row.title,
    patch.description ?? row.description,
    patch.color !== undefined ? normalizeColor(patch.color) : row.color,
    status,
    patch.deadline !== undefined ? patch.deadline : row.deadline,
    archivedAt,
    now,
    id,
  );
  return getProject(db, id);
}

/**
 * Меняет порядок проектов по списку id (сверху вниз). Переданные проекты занимают свои же
 * места в общей очереди, поэтому порядок архивных и активных не перемешивается.
 */
export function reorderProjects(db: DB, ids: string[]): void {
  tx(db, () => {
    const rows = db
      .prepare('SELECT id FROM projects WHERE deleted_at IS NULL ORDER BY position, created_at')
      .all() as Array<{ id: string }>;
    const known = new Set(rows.map((row) => row.id));
    const ordered = [...new Set(ids)].filter((id) => known.has(id));
    const moved = new Set(ordered);
    let next = 0;
    const order = rows.map((row) => (moved.has(row.id) ? ordered[next++] : row.id));
    const now = new Date().toISOString();
    const update = db.prepare('UPDATE projects SET position = ?, updated_at = ? WHERE id = ?');
    order.forEach((id, index) => update.run((index + 1) * 10, now, id));
  });
}

export function softDeleteProject(db: DB, id: string): boolean {
  const result = db
    .prepare('UPDATE projects SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL')
    .run(new Date().toISOString(), id);
  return Number(result.changes) > 0;
}

export function restoreProject(db: DB, id: string): boolean {
  const result = db
    .prepare('UPDATE projects SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL')
    .run(id);
  return Number(result.changes) > 0;
}

export function purgeProject(db: DB, id: string): void {
  db.prepare('DELETE FROM projects WHERE id = ?').run(id);
}

export type ProjectStats = {
  total: number;
  done: number;
  doing: number;
}

/** Число задач проекта (без подзадач и повторов повторяющихся задач). */
export function projectStats(db: DB, projectId: string): ProjectStats {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(status = 'done'), 0) AS done,
              COALESCE(SUM(status = 'doing'), 0) AS doing
       FROM tasks t
       WHERE t.project_id = ? AND t.deleted_at IS NULL AND t.status != 'cancelled'
         AND (t.parent_id IS NULL OR t.parent_id IN (SELECT id FROM tasks m WHERE m.rrule IS NOT NULL))`,
    )
    .get(projectId) as ProjectStats;
  return { total: row.total, done: row.done, doing: row.doing };
}

/** Список проектов с прогрессом — для карточек и обзора. */
export function listProjectsDetailed(db: DB, options: { includeArchived?: boolean } = {}) {
  const rows = db
    .prepare(
      `SELECT p.${COLUMNS.split(', ').join(', p.')} , s.total, s.done, s.doing
       FROM projects p
       LEFT JOIN (
         SELECT project_id,
                COUNT(*) AS total,
                COALESCE(SUM(status = 'done'), 0) AS done,
                COALESCE(SUM(status = 'doing'), 0) AS doing
         FROM tasks t
         WHERE t.deleted_at IS NULL AND t.status != 'cancelled'
           AND (t.parent_id IS NULL OR t.parent_id IN (SELECT id FROM tasks m WHERE m.rrule IS NOT NULL))
         GROUP BY project_id
       ) s ON s.project_id = p.id
       WHERE p.deleted_at IS NULL ${options.includeArchived ? '' : "AND p.status != 'archived'"}
       ORDER BY p.position, p.created_at`,
    )
    .all() as unknown as Array<ProjectRow & { total: number | null; done: number | null; doing: number | null }>;
  return rows.map((r) => ({
    ...toProject(r),
    stats: { total: r.total ?? 0, done: r.done ?? 0, doing: r.doing ?? 0 },
  }));
}

export type ProjectDetailed = ReturnType<typeof listProjectsDetailed>[number];
