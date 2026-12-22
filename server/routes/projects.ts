import type { Request } from 'express';
import { Router } from 'express';
import { boolParam, h, or404, paramId, parseWith } from '../lib/http';
import { listEventsForProject } from '../services/events';
import * as links from '../services/links';
import { listNotes } from '../services/notes';
import {
  createProject,
  getProject,
  listProjectsDetailed,
  projectStats,
  reorderProjects,
  restoreProject,
  softDeleteProject,
  updateProject,
} from '../services/projects';
import { todayLocal } from '../services/settings';
import { listTasks } from '../services/tasks';
import { projectCreateSchema, projectUpdateSchema, reorderProjectsSchema } from '../../shared/schemas';

const router = Router();

const includeArchived = (req: Request): boolean => boolParam(req, 'includeArchived') ?? false;

router.get(
  '/projects',
  h((req, _res, ctx) => listProjectsDetailed(ctx.db, { includeArchived: includeArchived(req) })),
);

router.post(
  '/projects/reorder',
  h((req, _res, ctx) => {
    reorderProjects(ctx.db, parseWith(reorderProjectsSchema, req.body).ids);
    ctx.sse.changed('project');
    return { ok: true };
  }),
);

router.post(
  '/projects',
  h((req, _res, ctx) => {
    const project = createProject(ctx.db, parseWith(projectCreateSchema, req.body));
    ctx.sse.changed('project');
    return project;
  }),
);

router.get(
  '/projects/:id',
  h((req, _res, ctx) => {
    const id = paramId(req);
    const project = or404(getProject(ctx.db, id), 'Проект не найден');
    return {
      project,
      stats: projectStats(ctx.db, id),
      tasks: listTasks(ctx.db, { projectId: id, statuses: ['todo', 'doing', 'done'] }),
      events: listEventsForProject(ctx.db, id, todayLocal()),
      notes: listNotes(ctx.db, { projectId: id }),
    };
  }),
);

router.patch(
  '/projects/:id',
  h((req, _res, ctx) => {
    const project = or404(updateProject(ctx.db, paramId(req), parseWith(projectUpdateSchema, req.body)), 'Проект не найден');
    ctx.sse.changed('project');
    return project;
  }),
);

router.delete(
  '/projects/:id',
  h((req, _res, ctx) => {
    or404(softDeleteProject(ctx.db, paramId(req)), 'Проект не найден');
    ctx.sse.changed('project');
    return { ok: true };
  }),
);

router.post(
  '/projects/:id/restore',
  h((req, _res, ctx) => {
    or404(restoreProject(ctx.db, paramId(req)), 'Проект не найден');
    ctx.sse.changed('project');
    return { ok: true };
  }),
);

router.get(
  '/projects/:id/links',
  h((req, _res, ctx) => links.listLinks(ctx.db, { type: 'project', id: paramId(req) })),
);

export const projectsRouter = router;
