import type { Request } from 'express';
import { Router } from 'express';
import { tx, type DB } from '../db';
import { boolParam, dateParam, h, listParam, or404, paramId, parseWith, queryStr } from '../lib/http';
import * as links from '../services/links';
import {
  completeTask,
  createTask,
  getTask,
  listSubtasks,
  listTasks,
  reorderTasks,
  softDeleteTask,
  type TaskFilter,
  uncompleteTask,
  updateTask,
} from '../services/tasks';
import {
  batchTasksSchema,
  completeTaskSchema,
  reorderTasksSchema,
  taskCreateSchema,
  taskStatusSchema,
  taskUpdateSchema,
} from '../../shared/schemas';
import type { TaskStatus } from '../../shared/types';

const router = Router();

function readFilter(req: Request): TaskFilter {
  const statuses = listParam(req, 'status')?.filter((s): s is TaskStatus => taskStatusSchema.safeParse(s).success);
  return {
    statuses,
    projectId: queryStr(req, 'projectId'),
    tag: queryStr(req, 'tag'),
    inbox: boolParam(req, 'inbox'),
    from: dateParam(req, 'from'),
    to: dateParam(req, 'to'),
    search: queryStr(req, 'search'),
  };
}

/** Выполняет повторяющуюся задачу на ближайшем повторе, обычную — целиком. */
function completeNext(db: DB, id: string) {
  return completeTask(db, id, getTask(db, id)?.occurrenceDate ?? undefined);
}

router.get(
  '/tasks',
  h((req, _res, ctx) => listTasks(ctx.db, readFilter(req))),
);

router.post(
  '/tasks',
  h((req, _res, ctx) => {
    const task = createTask(ctx.db, parseWith(taskCreateSchema, req.body));
    ctx.sse.changed('task');
    return task;
  }),
);

router.post(
  '/tasks/reorder',
  h((req, _res, ctx) => {
    reorderTasks(ctx.db, parseWith(reorderTasksSchema, req.body).columns);
    ctx.sse.changed('task');
    return { ok: true };
  }),
);

router.post(
  '/tasks/batch',
  h((req, _res, ctx) => {
    const { ids, action, patch } = parseWith(batchTasksSchema, req.body);
    const affected = tx(ctx.db, () => {
      let count = 0;
      for (const id of ids) {
        if (action === 'complete' && completeNext(ctx.db, id)) count += 1;
        if (action === 'uncomplete' && uncompleteTask(ctx.db, id)) count += 1;
        if (action === 'delete' && softDeleteTask(ctx.db, id)) count += 1;
        if (action === 'update' && patch && updateTask(ctx.db, id, patch)) count += 1;
      }
      return count;
    });
    if (affected > 0) ctx.sse.changed('task');
    return { affected };
  }),
);

router.get(
  '/tasks/:id',
  h((req, _res, ctx) => {
    const id = paramId(req);
    return { task: or404(getTask(ctx.db, id), 'Задача не найдена'), subtasks: listSubtasks(ctx.db, id) };
  }),
);

router.patch(
  '/tasks/:id',
  h((req, _res, ctx) => {
    const task = or404(updateTask(ctx.db, paramId(req), parseWith(taskUpdateSchema, req.body)), 'Задача не найдена');
    ctx.sse.changed('task');
    return task;
  }),
);

router.delete(
  '/tasks/:id',
  h((req, _res, ctx) => {
    const scopeParam = queryStr(req, 'scope');
    const scope = scopeParam === 'one' || scopeParam === 'all' ? scopeParam : undefined;
    or404(softDeleteTask(ctx.db, paramId(req), scope, dateParam(req, 'occurrenceDate')), 'Задача не найдена');
    ctx.sse.changed('task');
    return { ok: true };
  }),
);

router.post(
  '/tasks/:id/complete',
  h((req, _res, ctx) => {
    const { occurrenceDate } = parseWith(completeTaskSchema, req.body ?? {});
    const task = or404(completeTask(ctx.db, paramId(req), occurrenceDate), 'Задача не найдена');
    ctx.sse.changed('task');
    return task;
  }),
);

router.post(
  '/tasks/:id/uncomplete',
  h((req, _res, ctx) => {
    const { occurrenceDate } = parseWith(completeTaskSchema, req.body ?? {});
    const task = or404(uncompleteTask(ctx.db, paramId(req), occurrenceDate), 'Задача не найдена');
    ctx.sse.changed('task');
    return task;
  }),
);

router.get(
  '/tasks/:id/subtasks',
  h((req, _res, ctx) => listSubtasks(ctx.db, paramId(req))),
);

router.get(
  '/tasks/:id/links',
  h((req, _res, ctx) => links.listLinks(ctx.db, { type: 'task', id: paramId(req) })),
);

export const tasksRouter = router;
