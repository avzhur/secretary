import { createBackup } from '../services/backup';
import { runNotificationTick } from '../services/reminders';
import { purgeOldTrash } from '../services/trash';
import type { AppContext } from '../lib/context';

export interface Job {
  name: string;
  intervalMs: number;
  run: (ctx: AppContext) => void | Promise<void>;
}

const HOUR = 60 * 60 * 1000;
const HALF_MINUTE = 30 * 1000;

/** Резервная копия: при запуске (первый запуск задачи) и затем раз в сутки. */
const backup = (ctx: AppContext): void => {
  const name = createBackup(ctx.db, ctx.dataDir);
  ctx.log.info(`Создана резервная копия: ${name}`);
};

const jobs: Job[] = [
  { name: 'резервная копия', intervalMs: 24 * HOUR, run: backup },
  {
    name: 'очистка корзины',
    intervalMs: 6 * HOUR,
    run: (ctx) => {
      const removed = purgeOldTrash(ctx.db);
      if (removed > 0) ctx.log.info(`Из корзины окончательно удалено объектов: ${removed}`);
    },
  },
  {
    name: 'напоминания',
    intervalMs: HALF_MINUTE,
    run: async (ctx) => {
      const result = await runNotificationTick(ctx);
      if (result.reminders > 0) ctx.log.info(`Доставлено напоминаний: ${result.reminders}`);
      if (result.briefing) ctx.log.info('Утренний брифинг отправлен в Telegram');
    },
  },
];

/**
 * Запускает фоновые задачи. Ошибка задачи пишется в лог и не мешает ни серверу, ни следующим запускам;
 * пока задача выполняется, повторный запуск той же задачи пропускается.
 */
export function startJobs(ctx: AppContext): () => void {
  const timers: NodeJS.Timeout[] = [];
  const running = new Set<Job>();

  const tick = async (job: Job): Promise<void> => {
    if (running.has(job)) return;
    running.add(job);
    try {
      await job.run(ctx);
    } catch (err) {
      ctx.log.error(`Фоновая задача «${job.name}» завершилась ошибкой`, err);
    } finally {
      running.delete(job);
    }
  };

  for (const job of jobs) {
    // Первый запуск — с небольшой задержкой, чтобы сервер успел начать отвечать на запросы
    timers.push(setTimeout(() => void tick(job), 5000));
    timers.push(setInterval(() => void tick(job), job.intervalMs));
  }
  return () => {
    for (const timer of timers) clearInterval(timer);
    running.clear();
  };
}
