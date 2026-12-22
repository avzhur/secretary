import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ParsedDraft } from '../../shared/nlp';
import type { AutoPlanResult, Task, TodayView, WeekReview } from '../../shared/types';
import { createTestApp, type TestApp } from './helpers';

let app: TestApp;

/** Локальное время марта 2026 → ISO */
const at = (day: number, hour: number, minute = 0): string =>
  new Date(2026, 2, day, hour, minute).toISOString();
/** Момент → локальные «день ЧЧ:ММ» */
const local = (iso: string): string => {
  const date = new Date(iso);
  return `${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0, 0)); // вторник, 10 марта 2026
  app = createTestApp();
});

afterEach(() => {
  app.close();
  vi.useRealTimers();
});

const createTask = async (input: Record<string, unknown>): Promise<Task> =>
  (await app.request.post('/api/tasks').send(input)).body as Task;
const preview = (query: Record<string, string> = {}): Promise<AutoPlanResult> =>
  app.request.get('/api/planner/preview').query(query).then((res) => res.body as AutoPlanResult);

describe('/api/today', () => {
  it('повестка дня и брифинг', async () => {
    await app.request.post('/api/events').send({ title: 'Созвон', kind: 'meeting', startAt: at(10, 15), endAt: at(10, 16) });
    await createTask({ title: 'Отчёт', dueDate: '2026-03-10' });
    await createTask({ title: 'Старая задача', dueDate: '2026-03-08' });
    await createTask({ title: 'Завтра', dueDate: '2026-03-11' });
    await createTask({ title: 'Во входящих' });
    await app.request.post('/api/notes').send({ title: 'Закреплённая', body: 'Важно', pinned: true, inbox: false });
    const habit = (await app.request.post('/api/habits').send({ title: 'Читать' })).body;

    const res = await app.request.get('/api/today');
    const today = res.body as TodayView;
    expect(today.date).toBe('2026-03-10');
    expect(today.events.map((e) => e.title)).toEqual(['Созвон']);
    expect(today.tasks.map((t) => t.title)).toEqual(['Отчёт']);
    expect(today.overdue.map((t) => t.title)).toEqual(['Старая задача']);
    expect(today.pinnedNotes.map((n) => n.title)).toEqual(['Закреплённая']);
    expect(today.habits.map((h) => h.title)).toEqual(['Читать']);
    expect(today.inboxCount).toBe(1);
    expect(today.briefing).toEqual([
      'Встреча дня: созвон в 15:00.',
      'На сегодня 1 задача.',
      'Просрочено: 1 задача.',
      'Привычки: отмечено 0 из 1.',
    ]);

    // Привычка только на среду видна в среду и не видна во вторник
    await app.request.patch(`/api/habits/${habit.id}`).send({ weekDays: [3] });
    const wednesday = (await app.request.get('/api/today').query({ date: '2026-03-11' })).body as TodayView;
    expect(wednesday.tasks.map((t) => t.title)).toEqual(['Завтра']);
    expect(wednesday.habits.map((h) => h.title)).toEqual(['Читать']);
    expect((await app.request.get('/api/today')).body.habits).toEqual([]);
    expect((await app.request.get('/api/today').query({ date: '10.03.2026' })).status).toBe(400);
  });

  it('погода без выбранного города — понятная ошибка', async () => {
    const res = await app.request.get('/api/weather');
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Город не выбран в настройках');
  });
});

describe('/api/parse', () => {
  it('разбирает фразу и привязывает существующий проект', async () => {
    const project = (await app.request.post('/api/projects').send({ title: 'Работа' })).body;
    const res = await app.request
      .post('/api/parse')
      .send({ text: 'сдать отчёт до пятницы !срочно #Работа', now: at(10, 12) });
    const draft = res.body as ParsedDraft;
    expect(draft).toMatchObject({ kind: 'task', title: 'Сдать отчёт', dueDate: '2026-03-13', priority: 3 });
    expect(draft.projectId).toBe(project.id);
    expect(draft.projectTitle).toBe('Работа');
    expect(draft.tags).toEqual([]);

    // Без «сейчас» разбор идёт от текущего момента и не падает
    expect((await app.request.post('/api/parse').send({ text: 'встреча завтра в 15:00' })).body.kind).toBe('event');
    expect((await app.request.post('/api/parse').send({ text: '   ' })).status).toBe(400);
    expect((await app.request.post('/api/parse').send({ text: 'x', now: 'завтра' })).status).toBe(400);
  });
});

describe('/api/quick-create', () => {
  it('задача, встреча, событие на весь день и заметка', async () => {
    const task = await app.request
      .post('/api/quick-create')
      .send({ kind: 'task', title: 'Купить хлеб', dueDate: '2026-03-12' });
    expect(task.body).toEqual({ type: 'task', id: expect.any(String), title: 'Купить хлеб', url: `/tasks?open=${task.body.id}` });

    const event = await app.request
      .post('/api/quick-create')
      .send({ kind: 'event', title: 'Встреча', meeting: true, startAt: at(11, 15), endAt: at(11, 16) });
    expect(event.body).toMatchObject({ type: 'event', title: 'Встреча', url: '/calendar?date=2026-03-11' });
    expect((await app.request.get('/api/meetings')).body.map((e: { title: string }) => e.title)).toEqual(['Встреча']);

    const allDay = await app.request
      .post('/api/quick-create')
      .send({ kind: 'event', title: 'Отпуск', allDay: true, dayDate: '2026-03-12' });
    const stored = (await app.request.get('/api/events').query({ from: '2026-03-12', to: '2026-03-12' })).body[0];
    expect(stored).toMatchObject({ id: allDay.body.id, allDay: true, startAt: '2026-03-12', endAt: '2026-03-12' });

    const note = await app.request
      .post('/api/quick-create')
      .send({ kind: 'note', title: 'Идея', body: 'Текст заметки', tags: ['мысли'] });
    expect(note.body).toMatchObject({ type: 'note', title: 'Идея', url: `/notes/${note.body.id}` });
    const storedNote = (await app.request.get(`/api/notes/${note.body.id}`)).body.note;
    expect(storedNote).toMatchObject({ body: 'Текст заметки', inbox: true, tags: [{ name: 'мысли' }] });
  });

  it('проект по названию находится или создаётся', async () => {
    const work = (await app.request.post('/api/projects').send({ title: 'Работа' })).body;
    const existing = await app.request
      .post('/api/quick-create')
      .send({ kind: 'task', title: 'Отчёт', projectTitle: 'работа' });
    const fresh = await app.request
      .post('/api/quick-create')
      .send({ kind: 'task', title: 'Полить цветы', projectTitle: 'Дом' });
    expect((await app.request.get('/api/projects')).body.map((p: { title: string }) => p.title)).toEqual(['Работа', 'Дом']);
    // Название не зависит от регистра
    expect((await app.request.get(`/api/tasks/${existing.body.id}`)).body.task.projectId).toBe(work.id);
    const home = (await app.request.get(`/api/tasks/${fresh.body.id}`)).body.task;
    expect(home.projectId).not.toBe(work.id);
    expect(home.inbox).toBe(false);
  });

  it('неизвестный проект и неизвестный тип — 400', async () => {
    expect((await app.request.post('/api/quick-create').send({ kind: 'task', title: 'a', projectId: 'nope' })).status).toBe(400);
    expect((await app.request.post('/api/quick-create').send({ kind: 'alien', title: 'a' })).status).toBe(400);
  });
});

describe('/api/review', () => {
  it('итоги недели', async () => {
    const project = (await app.request.post('/api/projects').send({ title: 'Сайт' })).body;
    const design = await createTask({ title: 'Дизайн', projectId: project.id });
    await app.request.post(`/api/tasks/${design.id}/complete`);
    await createTask({ title: 'Вёрстка' });
    await createTask({ title: 'Просрочена', dueDate: '2026-03-09' });
    await app.request.post('/api/notes').send({ title: 'Идея', body: '', inbox: true });
    await app.request.post('/api/events').send({ title: 'Созвон', kind: 'meeting', startAt: at(11, 10), endAt: at(11, 11, 30) });
    await app.request.post('/api/events').send({ title: 'Йога', startAt: at(11, 19), endAt: at(11, 20) });
    const habit = (await app.request.post('/api/habits').send({ title: 'Читать', weekDays: [1, 2, 3] })).body;
    await app.request.post(`/api/habits/${habit.id}/check`).send({ date: '2026-03-10' });
    await app.request.post('/api/pomodoro/sessions').send({ kind: 'focus', startedAt: at(10, 11), endedAt: at(10, 11, 25) });

    const review = (await app.request.get('/api/review').query({ date: '2026-03-11' })).body as WeekReview;
    expect(review).toMatchObject({ weekStart: '2026-03-09', weekEnd: '2026-03-15' });
    expect(review.tasksCompletedPerDay).toEqual([0, 1, 0, 0, 0, 0, 0]);
    expect(review.tasksCreated).toBe(3);
    expect(review.tasksOverdueNow).toBe(1);
    // Во входящих одна задача и одна заметка — обзор отдаёт их раздельно
    expect([review.inboxCount, review.inboxTasks, review.inboxNotes]).toEqual([2, 1, 1]);
    // Полтора часа встреч; йога — не встреча
    expect(review.meetingMinutes).toBe(90);
    expect(review.pomodoroMinutes).toBe(25);
    // Привычка на три дня в неделю, отмечен один
    expect([review.habitChecks, review.habitTarget]).toEqual([1, 3]);
    expect(review.projects).toEqual([{ id: project.id, title: 'Сайт', color: 'indigo', done: 1, total: 1, deadline: null }]);
    // В проекте не осталось открытых задач — нужен следующий шаг
    expect(review.projectsWithoutNextStep).toEqual([{ id: project.id, title: 'Сайт' }]);
  });
});

describe('/api/planner', () => {
  const RANGE = { from: '2026-03-10', to: '2026-03-16' };

  /** Занятость: встреча во вторник 13:00–14:00 и тайм-блок в среду 9:00–10:00. */
  async function seed(): Promise<Record<string, Task>> {
    await app.request.post('/api/events').send({ title: 'Созвон', startAt: at(10, 13), endAt: at(10, 14) });
    // Задача без срока попадает во входящие, если у неё нет проекта; для авторасписания нужен проект
    const home = (await app.request.post('/api/projects').send({ title: 'Дом' })).body;
    return {
      urgent: await createTask({ title: 'Срочная', dueDate: '2026-03-10', estimateMinutes: 60 }),
      huge: await createTask({ title: 'Огромная', dueDate: '2026-03-10', estimateMinutes: 300 }),
      report: await createTask({ title: 'Отчёт', dueDate: '2026-03-12', estimateMinutes: 30, priority: 3 }),
      long: await createTask({ title: 'Долгая', estimateMinutes: 120, projectId: home.id }),
      inbox: await createTask({ title: 'Входящая' }),
      recurring: await createTask({ title: 'Повторяющаяся', dueDate: '2026-03-11', rrule: 'FREQ=DAILY;INTERVAL=1' }),
      blocked: await createTask({ title: 'С блоком', scheduledStart: at(11, 9), scheduledEnd: at(11, 10) }),
    };
  }

  it('расставляет задачи в свободные слоты рабочих часов', async () => {
    await seed();
    const plan = await preview(RANGE);
    // Сначала задачи с ранним сроком; «Огромная» не помещается до своего срока и уступает место следующим
    expect(plan.placed.map((b) => [b.title, local(b.start), local(b.end)])).toEqual([
      ['Срочная', '10 12:00', '10 13:00'],
      ['Отчёт', '10 14:00', '10 14:30'],
      // Начало выравнивается к четверти часа
      ['Долгая', '10 14:45', '10 16:45'],
    ]);
    expect(plan.unplaced).toEqual([
      {
        taskId: (await app.request.get('/api/tasks')).body.find((t: Task) => t.title === 'Огромная').id,
        title: 'Огромная',
        reason: 'Не помещается до срока: нужно 5 ч, самый большой свободный промежуток — 4 ч',
      },
    ]);
    expect(plan.days).toEqual([
      { date: '2026-03-10', freeMinutes: 300, dayOff: false },
      { date: '2026-03-11', freeMinutes: 480, dayOff: false },
      { date: '2026-03-12', freeMinutes: 540, dayOff: false },
      { date: '2026-03-13', freeMinutes: 540, dayOff: false },
      { date: '2026-03-14', freeMinutes: 0, dayOff: true },
      { date: '2026-03-15', freeMinutes: 0, dayOff: true },
      { date: '2026-03-16', freeMinutes: 540, dayOff: false },
    ]);
  });

  it('день, занятый событием на весь день, исключается', async () => {
    const { urgent, report, long } = await seed();
    await app.request.post('/api/events').send({ title: 'Отпуск', startAt: '2026-03-11', endAt: '2026-03-11' });
    const plan = await preview(RANGE);
    expect(plan.days[1]).toEqual({ date: '2026-03-11', freeMinutes: 0, dayOff: true });
    // Все три помещаются во вторник — среда не понадобилась
    expect(plan.placed.map((b) => [b.taskId, local(b.start)])).toEqual([
      [urgent.id, '10 12:00'],
      [report.id, '10 14:00'],
      [long.id, '10 14:45'],
    ]);
  });

  it('применение сохраняет тайм-блоки, и они занимают время', async () => {
    const { urgent, report } = await seed();
    const plan = await preview(RANGE);
    const items = plan.placed.map(({ taskId, start, end }) => ({ taskId, start, end }));
    const applied = await app.request.post('/api/planner/apply').send({ items });
    expect(applied.body).toEqual({ applied: 3 });

    const stored = (await app.request.get(`/api/tasks/${report.id}`)).body.task;
    expect([local(stored.scheduledStart), local(stored.scheduledEnd)]).toEqual(['10 14:00', '10 14:30']);
    expect(local((await app.request.get(`/api/tasks/${urgent.id}`)).body.task.scheduledStart)).toBe('10 12:00');

    // Расставленные задачи больше не кандидаты; их блоки заняли вторник до 16:45
    const after = await preview(RANGE);
    expect(after.placed).toEqual([]);
    expect(after.unplaced.map((u) => [u.title, u.reason])).toEqual([
      ['Огромная', 'Не помещается до срока: нужно 5 ч, самый большой свободный промежуток — 1 ч 15 мин'],
    ]);
  });

  it('некорректные данные отбиваются', async () => {
    const task = await createTask({ title: 'a' });
    expect((await app.request.post('/api/planner/apply').send({ items: [] })).status).toBe(400);
    expect(
      (await app.request.post('/api/planner/apply').send({ items: [{ taskId: task.id, start: at(11, 10), end: at(11, 9) }] }))
        .status,
    ).toBe(400);
    expect(
      (await app.request.post('/api/planner/apply').send({ items: [{ taskId: 'nope', start: at(11, 10), end: at(11, 11) }] }))
        .status,
    ).toBe(400);
    expect((await app.request.get('/api/planner/preview').query({ from: '2026-03-16', to: '2026-03-10' })).status).toBe(400);
    expect((await app.request.get('/api/planner/preview').query({ from: '2026-01-01', to: '2026-12-31' })).status).toBe(400);
    expect((await app.request.get('/api/planner/preview')).status).toBe(200);
  });
});
