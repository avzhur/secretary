import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../../shared/types';
import { createTestApp, type TestApp } from './helpers';

let app: TestApp;

beforeEach(() => {
  // Подменяется только Date: сетевые таймеры супертеста должны остаться настоящими
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0, 0)); // вторник, 10 марта 2026
  app = createTestApp();
});

afterEach(() => {
  app.close();
  vi.useRealTimers();
});

const create = async (input: Record<string, unknown>): Promise<Task> =>
  (await app.request.post('/api/tasks').send(input)).body as Task;
const titles = async (query: Record<string, string>): Promise<string[]> =>
  (await app.request.get('/api/tasks').query(query)).body.map((task: Task) => task.title);

describe('/api/tasks', () => {
  it('создание, список, карточка, изменение, удаление', async () => {
    const created = await app.request.post('/api/tasks').send({ title: 'Купить хлеб', tags: ['дом'] });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({
      title: 'Купить хлеб',
      status: 'todo',
      priority: 0,
      inbox: true,
      tags: [{ name: 'дом' }],
    });
    expect(await titles({})).toEqual(['Купить хлеб']);

    const moved = await app.request
      .patch(`/api/tasks/${created.body.id}`)
      .send({ dueDate: '2026-12-20', priority: 3 });
    expect(moved.body).toMatchObject({ dueDate: '2026-12-20', priority: 3, inbox: false });

    const detail = await app.request.get(`/api/tasks/${created.body.id}`);
    expect(detail.body).toMatchObject({ task: { title: 'Купить хлеб' }, subtasks: [] });

    expect((await app.request.delete(`/api/tasks/${created.body.id}`)).body).toEqual({ ok: true });
    expect((await app.request.get(`/api/tasks/${created.body.id}`)).status).toBe(404);
    expect((await app.request.delete(`/api/tasks/${created.body.id}`)).status).toBe(404);
  });

  it('выполнение и снятие отметки', async () => {
    const task = await create({ title: 'a' });
    const done = await app.request.post(`/api/tasks/${task.id}/complete`).send({});
    expect(done.body).toMatchObject({ status: 'done', completedAt: new Date().toISOString() });
    const reopened = await app.request.post(`/api/tasks/${task.id}/uncomplete`).send({});
    expect(reopened.body).toMatchObject({ status: 'todo', completedAt: null });
    expect((await app.request.post('/api/tasks/nope/complete').send({})).status).toBe(404);
  });

  it('подзадачи не попадают в общий список', async () => {
    const parent = await create({ title: 'Ремонт' });
    const child = await create({ title: 'Купить обои', parentId: parent.id });
    expect(await titles({})).toEqual(['Ремонт']);
    await app.request.post(`/api/tasks/${child.id}/complete`).send({});
    const detail = await app.request.get(`/api/tasks/${parent.id}`);
    expect(detail.body.subtasks.map((t: Task) => [t.title, t.status])).toEqual([['Купить обои', 'done']]);
  });

  it('несуществующий проект даёт понятную ошибку, а не сбой сервера', async () => {
    const res = await app.request.post('/api/tasks').send({ title: 'a', projectId: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Проект не найден');
    expect(await titles({})).toEqual([]);
  });

  it('повторяющаяся задача сдвигается на следующий повтор', async () => {
    const task = await create({ title: 'Зарядка', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    expect((await app.request.get('/api/tasks')).body[0].occurrenceDate).toBe('2026-03-10');
    await app.request.post(`/api/tasks/${task.id}/complete`).send({ occurrenceDate: '2026-03-10' });
    expect((await app.request.get('/api/tasks')).body[0].occurrenceDate).toBe('2026-03-11');
    const week = await app.request.get('/api/tasks').query({ from: '2026-03-12', to: '2026-03-14' });
    expect(week.body.map((t: Task) => t.occurrenceDate)).toEqual(['2026-03-12', '2026-03-13', '2026-03-14']);
  });

  it('фильтры: статус, проект, тег, поиск, входящие', async () => {
    const project = (await app.request.post('/api/projects').send({ title: 'Работа' })).body;
    await create({ title: 'Сдать отчёт', projectId: project.id, tags: ['срочно'] });
    const trip = await create({ title: 'Купить билеты', tags: ['поездка'] });
    await app.request.post(`/api/tasks/${trip.id}/complete`).send({});

    expect(await titles({})).toEqual(['Сдать отчёт']);
    expect(await titles({ status: 'done' })).toEqual(['Купить билеты']);
    expect(await titles({ status: 'todo,doing,done' })).toEqual(['Сдать отчёт', 'Купить билеты']);
    expect(await titles({ projectId: project.id })).toEqual(['Сдать отчёт']);
    // Тег ищется без учёта регистра и решётки
    expect(await titles({ tag: '#СРОЧНО' })).toEqual(['Сдать отчёт']);
    expect(await titles({ search: 'ОТЧЁТ' })).toEqual(['Сдать отчёт']);
    expect(await titles({ inbox: 'true' })).toEqual([]);
    // Неизвестный статус просто ничего не находит
    expect(await titles({ status: 'unknown' })).toEqual([]);
    expect((await app.request.get('/api/tasks').query({ inbox: 'maybe' })).status).toBe(400);
  });

  it('перестановка и групповые действия', async () => {
    const a = await create({ title: 'a' });
    const b = await create({ title: 'b' });
    const c = await create({ title: 'c' });

    const reorder = await app.request
      .post('/api/tasks/reorder')
      .send({ columns: [{ status: 'doing', ids: [c.id, b.id] }] });
    expect(reorder.body).toEqual({ ok: true });
    expect(await titles({ status: 'todo' })).toEqual(['a']);
    // В общем списке — и «к выполнению», и «в работе», в порядке перестановки
    expect(await titles({})).toEqual(['c', 'a', 'b']);
    expect(await titles({ status: 'doing' })).toEqual(['c', 'b']);

    const batch = await app.request.post('/api/tasks/batch').send({ ids: [a.id, c.id, 'nope'], action: 'complete' });
    expect(batch.body).toEqual({ affected: 2 });
    // Порядок внутри колонки сохраняется, поэтому сравниваем без учёта порядка
    expect((await titles({ status: 'done' })).sort()).toEqual(['a', 'c']);

    const update = await app.request
      .post('/api/tasks/batch')
      .send({ ids: [b.id], action: 'update', patch: { priority: 2 } });
    expect(update.body.affected).toBe(1);
    expect((await app.request.get(`/api/tasks/${b.id}`)).body.task.priority).toBe(2);

    const remove = await app.request.post('/api/tasks/batch').send({ ids: [b.id], action: 'delete' });
    expect(remove.body.affected).toBe(1);
    expect((await app.request.get(`/api/tasks/${b.id}`)).status).toBe(404);
  });

  it('групповое действие целиком в транзакции: ошибка откатывает всё', async () => {
    const task = await create({ title: 'a' });
    const broken = await app.request
      .post('/api/tasks/batch')
      .send({ ids: [task.id], action: 'update', patch: { priority: 3, projectId: 'missing' } });
    expect(broken.status).toBe(400);
    // Приоритет из того же запроса не сохранился
    expect((await app.request.get(`/api/tasks/${task.id}`)).body.task.priority).toBe(0);
  });

  it('тайм-блок через полночь сохраняется', async () => {
    const task = await create({
      title: 'Ночной деплой',
      scheduledStart: new Date(2026, 11, 23, 23, 0).toISOString(),
      scheduledEnd: new Date(2026, 11, 24, 1, 10).toISOString(),
    });
    expect(task.scheduledStart).toBe(new Date(2026, 11, 23, 23, 0).toISOString());
    expect(task.scheduledEnd).toBe(new Date(2026, 11, 24, 1, 10).toISOString());
    expect(task.inbox).toBe(false);

    const range = await app.request.get('/api/tasks').query({ from: '2026-12-24', to: '2026-12-24' });
    expect(range.body.map((item: Task) => item.id)).toEqual([task.id]);
  });
});
