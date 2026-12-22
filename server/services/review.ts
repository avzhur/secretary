import { addDays, endOfDay, parse, startOfDay, startOfWeek } from 'date-fns';
import type { DB } from '../db';
import { isoWeekday, listHabits } from './habits';
import { listEvents } from './events';
import { listNotes } from './notes';
import { focusMinutes } from './pomodoro';
import { listProjectsDetailed } from './projects';
import { todayLocal } from './settings';
import { listTasks } from './tasks';
import { toLocalDate } from '../../shared/recurrence';
import type { DateString, WeekReview } from '../../shared/types';

/** Понедельник недели, к которой относится дата. */
export function weekStartOf(date: DateString): DateString {
  return toLocalDate(startOfWeek(parse(date, 'yyyy-MM-dd', new Date()), { weekStartsOn: 1 }));
}

/** Сколько запланированных дней недели попадает на интервал дат. */
function scheduledDaysBetween(weekDays: number[], start: Date, end: Date): number {
  let count = 0;
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
    if (weekDays.includes(isoWeekday(cursor))) count += 1;
  }
  return count;
}

/** Итоги недели (понедельник–воскресенье), начиная с weekStart. */
export function buildWeekReview(db: DB, weekStart: DateString): WeekReview {
  const start = startOfWeek(parse(weekStart, 'yyyy-MM-dd', new Date()), { weekStartsOn: 1 });
  const end = endOfDay(addDays(start, 6));
  const weekEnd = toLocalDate(end);
  const from = start.toISOString();
  const to = end.toISOString();

  const completed = db
    .prepare(
      `SELECT completed_at FROM tasks
       WHERE status = 'done' AND deleted_at IS NULL AND completed_at >= ? AND completed_at <= ?`,
    )
    .all(from, to) as Array<{ completed_at: string }>;
  const tasksCompletedPerDay = Array.from({ length: 7 }, () => 0);
  for (const row of completed) {
    const day = Math.round((startOfDay(new Date(row.completed_at)).getTime() - start.getTime()) / 86400000);
    if (day >= 0 && day < 7) tasksCompletedPerDay[day] += 1;
  }
  const tasksCreated = (
    db.prepare('SELECT COUNT(*) AS c FROM tasks WHERE deleted_at IS NULL AND created_at >= ? AND created_at <= ?').get(from, to) as {
      c: number;
    }
  ).c;

  const today = todayLocal();
  const active = listTasks(db, { statuses: ['todo', 'doing'] });
  const meetingMinutes = listEvents(db, { from: weekStart, to: weekEnd, kind: 'meeting' })
    .filter((e) => !e.allDay)
    .reduce((sum, e) => sum + Math.round((new Date(e.endAt).getTime() - new Date(e.startAt).getTime()) / 60000), 0);

  // Цель по привычке — заданная, а если её нет — число запланированных дней недели
  const habits = listHabits(db);
  const habitTarget = habits.reduce(
    (sum, h) => sum + (h.targetPerWeek ?? scheduledDaysBetween(h.weekDays, start, addDays(start, 6))),
    0,
  );
  const habitChecks = habits.length
    ? (
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM habit_checks WHERE date >= ? AND date <= ?
               AND habit_id IN (${habits.map(() => '?').join(',')})`,
          )
          .get(weekStart, weekEnd, ...habits.map((h) => h.id)) as { c: number }
      ).c
    : 0;

  // В обзор попадают только живые проекты — завершённые и архивные не отвлекают
  const projects = listProjectsDetailed(db).filter((p) => p.status === 'active' || p.status === 'paused');
  const inboxTasks = active.filter((t) => t.inbox).length;
  const inboxNotes = listNotes(db, { inbox: true }).length;

  return {
    weekStart,
    weekEnd,
    tasksCompleted: completed.length,
    tasksCreated,
    tasksCompletedPerDay,
    tasksOverdueNow: active.filter((t) => t.dueDate !== null && t.dueDate < today).length,
    inboxCount: inboxTasks + inboxNotes,
    inboxTasks,
    inboxNotes,
    meetingMinutes,
    pomodoroMinutes: focusMinutes(db, weekStart, weekEnd),
    habitChecks,
    habitTarget,
    projects: projects.map((p) => ({
      id: p.id,
      title: p.title,
      color: p.color,
      done: p.stats.done,
      total: p.stats.total,
      deadline: p.deadline,
    })),
    // Без следующего шага — проект, в котором не осталось открытых задач
    projectsWithoutNextStep: projects
      .filter((p) => p.status === 'active' && p.stats.total === p.stats.done)
      .map((p) => ({ id: p.id, title: p.title })),
  };
}
