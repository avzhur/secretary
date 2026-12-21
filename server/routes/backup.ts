import { Router } from 'express';
import { h, parseWith } from '../lib/http';
import { backupsDir, createBackup, exportData, importData, listBackups } from '../services/backup';
import { importBackupSchema } from '../../shared/schemas';

const router = Router();

router.get(
  '/backup',
  h((_req, _res, ctx) => listBackups(backupsDir(ctx.dataDir))),
);

router.post(
  '/backup',
  h((_req, _res, ctx) => ({ name: createBackup(ctx.db, ctx.dataDir) })),
);

router.get(
  '/backup/export',
  h((_req, res, ctx) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="secretary-backup.json"');
    res.send(JSON.stringify(exportData(ctx.db)));
  }),
);

/** Заменяет все данные содержимым файла копии. Перед заменой создаёт резервную копию текущей базы. */
router.post(
  '/backup/import',
  h((req, _res, ctx) => {
    const payload = parseWith(importBackupSchema, req.body);
    const backup = createBackup(ctx.db, ctx.dataDir);
    const counts = importData(ctx.db, payload);
    ctx.sse.changed('all');
    return { backup, counts };
  }),
);

export const backupRouter = router;
