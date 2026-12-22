import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HabitWithChecks, Note, Project, Task } from '../../shared/types';
import { createTestApp, type TestApp } from './helpers';

let app: TestApp;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0, 0)); // вторник, 10 марта 2026
  app = createTestApp();
});

afterEach(() => {
  app.close();
  vi.useRealTimers();
});

const post = (url: string, body: Record<string, unknown> = {}) => app.request.post(url).send(body);
const get = (url: string, query: Record<string, string> = {}) => app.request.get(url).query(query);

describe('/api/projects', () => {
  it('создание, список с прогрессом, карточка проекта, архив', async () => {
    const created = await post('/api/projects', { title: 'Сайт', deadline: '2026-04-01' });
    expect(created.body).toMatchObject({ title: 'Сайт', color: 'indigo', status: 'active', deadline: '2026-04-01' });
    // Неизвестный цвет заменяется цветом по умолчанию
    expect((await post('/api/projects', { title: 'Дом', color: 'розовый с искрой' })).body.color).toBe('indigo');

    const task = (await post('/api/tasks', { title: 'Дизайн', projectId: created.body.id })).body as Task;
    await post(`/api/tasks/${task.id}/complete`);

    const list = await get('/api/projects');
    expect(list.body).toHaveLength(2);
    expect(list.body[0]).toMatchObject({ title: 'Сайт', stats: { total: 1, done: 1, doing: 0 } });

    const detail = await get(`/api/projects/${created.body.id}`);
    expect(detail.body.project.title).toBe('Сайт');
    expect(detail.body.tasks.map((t: Task) => t.title)).toEqual(['Дизайн']);
    expect(detail.body.events).toEqual({ upcoming: [], past: [] });
    expect(detail.body.notes).toEqual([]);

    const archived = await app.request.patch(`/api/projects/${created.body.id}`).send({ status: 'archived' });
    expect(archived.body.status).toBe('archived');
    expect((await get('/api/projects')).body.map((p: Project) => p.title)).toEqual(['Дом']);
    expect((await get('/api/projects', { includeArchived: 'true' })).body).toHaveLength(2);

    expect((await app.request.delete(`/api/projects/${created.body.id}`)).body).toEqual({ ok: true });
    expect((await app.request.delete(`/api/projects/${created.body.id}`)).status).toBe(404);
    expect((await get(`/api/projects/${created.body.id}`)).status).toBe(404);
    expect((await post('/api/projects', { title: '   ' })).status).toBe(400);
  });

  it('меняет порядок проектов перетаскиванием, не перемешивая архив', async () => {
    const titles = async (query: Record<string, string> = {}) =>
      (await get('/api/projects', query)).body.map((p: Project) => p.title);

    const a = (await post('/api/projects', { title: 'A' })).body as Project;
    const b = (await post('/api/projects', { title: 'B' })).body as Project;
    const c = (await post('/api/projects', { title: 'C' })).body as Project;
    await post('/api/projects', { title: 'X', status: 'archived' });
    await post('/api/projects', { title: 'Y', status: 'archived' });
    expect(await titles()).toEqual(['A', 'B', 'C']);

    expect((await post('/api/projects/reorder', { ids: [c.id, a.id, b.id] })).body).toEqual({ ok: true });
    expect(await titles()).toEqual(['C', 'A', 'B']);
    expect(await titles({ includeArchived: 'true' })).toEqual(['C', 'A', 'B', 'X', 'Y']);

    const archived = (await get('/api/projects', { includeArchived: 'true' })).body.filter(
      (p: Project) => p.status === 'archived',
    ) as Project[];
    expect((await post('/api/projects/reorder', { ids: [archived[1].id, archived[0].id] })).body).toEqual({ ok: true });
    expect(await titles({ includeArchived: 'true' })).toEqual(['C', 'A', 'B', 'Y', 'X']);
    expect(await titles()).toEqual(['C', 'A', 'B']);

    expect((await post('/api/projects/reorder', {})).status).toBe(400);
  });
});

describe('/api/notes', () => {
  it('создание, поиск, обратные ссылки, удаление', async () => {
    const meeting = (await post('/api/notes', { title: 'Встреча с командой', body: 'Обсудили запуск', tags: ['работа'], inbox: false })).body as Note;
    const idea = (await post('/api/notes', { body: 'Подробности — [[Встреча с командой]]', inbox: true })).body as Note;
    // Без заголовка названием становится первая строка текста
    expect(idea.title).toBe('');

    const list = await get('/api/notes');
    expect(list.body.map((n: Note) => [n.title, n.inbox])).toEqual([
      ['Встреча с командой', false],
      ['', true],
    ]);
    expect((await get('/api/notes', { search: 'ОБСУДИЛИ' })).body.map((n: Note) => n.id)).toEqual([meeting.id]);
    expect((await get('/api/notes', { tag: '#РАБОТА' })).body.map((n: Note) => n.id)).toEqual([meeting.id]);
    expect((await get('/api/notes', { inbox: 'true' })).body).toHaveLength(1);

    const detail = await get(`/api/notes/${meeting.id}`);
    expect(detail.body.backlinks.map((n: Note) => n.id)).toEqual([idea.id]);
    expect(detail.body.links).toEqual([]);

    const pinned = await app.request.patch(`/api/notes/${idea.id}`).send({ pinned: true, projectId: 'nope' });
    expect(pinned.status).toBe(400);
    expect((await app.request.patch(`/api/notes/${idea.id}`).send({ pinned: true })).body).toMatchObject({ pinned: true, inbox: false });

    expect((await app.request.delete(`/api/notes/${idea.id}`)).body).toEqual({ ok: true });
    expect((await app.request.delete(`/api/notes/${idea.id}`)).status).toBe(404);
    expect((await get(`/api/notes/${meeting.id}`)).body.backlinks).toEqual([]);
  });

  it('ручной перевод заметки во входящие и обратно', async () => {
    const project = (await post('/api/projects', { title: 'Работа' })).body as Project;
    const note = (await post('/api/notes', { title: 'Идея', projectId: project.id })).body as Note;
    expect(note.inbox).toBe(false);
    // Без проекта заметка по умолчанию попадает во входящие, как задача
    expect((await post('/api/notes', { title: 'Без проекта' })).body).toMatchObject({ inbox: true });
    expect((await post('/api/notes', { title: 'Явно не входящая', inbox: false })).body).toMatchObject({ inbox: false });

    const sent = await app.request.patch(`/api/notes/${note.id}`).send({ inbox: true });
    expect(sent.body).toMatchObject({ inbox: true, projectId: project.id });
    expect((await get('/api/notes', { inbox: 'true' })).body.map((n: Note) => n.id)).toContain(note.id);

    // Правка текста не сбрасывает флаг входящих
    const edited = await app.request.patch(`/api/notes/${note.id}`).send({ title: 'Идея 2' });
    expect(edited.body).toMatchObject({ inbox: true });

    const taken = await app.request.patch(`/api/notes/${note.id}`).send({ inbox: false });
    expect(taken.body).toMatchObject({ inbox: false });
    expect((await get('/api/notes', { inbox: 'true' })).body.map((n: Note) => n.id)).not.toContain(note.id);
  });

  it('перевод заметки в задачи с чек-листом', async () => {
    const project = (await post('/api/projects', { title: 'Сайт' })).body as Project;
    const note = (await post('/api/notes', {
      title: 'План',
      body: '- [ ] Сверить макет\n- [x] Готовая\n- [ ] Дать отчёт\n- [ ] Сверить макет',
      projectId: project.id,
      tags: ['работа'],
    })).body as Note;

    const sent = await post(`/api/notes/${note.id}/tasks`);
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ skipped: 0 });
    const created = sent.body.created as Task[];
    expect(created).toHaveLength(2);
    expect(created.map((t) => t.title)).toEqual(['Сверить макет', 'Дать отчёт']);
    expect(created.every((t) => t.projectId === project.id)).toBe(true);
    expect(created.every((t) => t.inbox === false && t.tags.map((tag) => tag.name).includes('работа'))).toBe(true);

    for (const task of created) {
      const links = await get(`/api/links`, { type: 'note', id: note.id });
      expect(links.body.map((link: { type: string; id: string }) => link.id)).toContain(task.id);
      const detail = await get(`/api/tasks/${task.id}`);
      expect(detail.body.task.id).toBe(task.id);
    }

    // Повторно те же задачи не создаются — всё уже привязано к заметке
    const second = await post(`/api/notes/${note.id}/tasks`);
    expect(second.status).toBe(200);
    expect(second.body.created).toEqual([]);
    expect(second.body.skipped).toBe(2);

    // Все пункты отмечены — нечего переносить
    const done = (await post('/api/notes', { body: '- [x] Готово', inbox: false })).body as Note;
    expect((await post(`/api/notes/${done.id}/tasks`)).status).toBe(400);
  });

  it('перевод заметки без чек-листа создаёт одну задачу', async () => {
    const note = (await post('/api/notes', { title: 'Идея', body: 'Подробности в заметке', inbox: false })).body as Note;
    const result = await post(`/api/notes/${note.id}/tasks`);
    expect(result.status).toBe(200);
    const created = result.body.created as Task[];
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ title: 'Идея', description: 'Подробности в заметке', inbox: false });
    expect((await post(`/api/notes/${note.id}/tasks`)).body.skipped).toBe(1);

    expect((await post('/api/notes/nope/tasks')).status).toBe(404);
    expect((await post(`/api/notes/${note.id}/tasks`)).status).toBe(200); // повтор без изменения не создаёт дублей
  });
});

describe('/api/links', () => {
  it('связь заметки с задачей в обе стороны', async () => {
    const task = (await post('/api/tasks', { title: 'Подготовить отчёт' })).body as Task;
    const note = (await post('/api/notes', { title: 'Черновик отчёта' })).body as Note;

    const linked = await post('/api/links', { itemType: 'task', itemId: task.id, linkedType: 'note', linkedId: note.id });
    expect(linked.body).toEqual({ ok: true });
    expect((await get(`/api/links`, { type: 'task', id: task.id })).body).toEqual([
      { type: 'note', id: note.id, title: 'Черновик отчёта', subtitle: null, color: null },
    ]);
    expect((await get(`/api/links`, { type: 'note', id: note.id })).body[0].type).toBe('task');
    // Заметка, привязанная к задаче, видна и в её карточке
    expect((await get(`/api/tasks/${task.id}/links`)).body[0].id).toBe(note.id);

    // Повторная связь и связь с самим собой
    expect((await post('/api/links', { itemType: 'note', itemId: note.id, linkedType: 'task', linkedId: task.id })).body).toEqual({ ok: true });
    expect((await get(`/api/links`, { type: 'task', id: task.id })).body).toHaveLength(1);
    expect((await post('/api/links', { itemType: 'task', itemId: task.id, linkedType: 'task', linkedId: task.id })).status).toBe(400);
    expect((await post('/api/links', { itemType: 'task', itemId: task.id, linkedType: 'note', linkedId: 'nope' })).status).toBe(400);
    expect((await get('/api/links', { type: 'habit', id: task.id })).status).toBe(400);

    const removed = await app.request
      .delete('/api/links')
      .send({ itemType: 'task', itemId: task.id, linkedType: 'note', linkedId: note.id });
    expect(removed.body).toEqual({ removed: true });
    expect((await get(`/api/links`, { type: 'task', id: task.id })).body).toEqual([]);
  });
});

describe('/api/tags', () => {
  it('теги с количеством объектов', async () => {
    await post('/api/tasks', { title: 'a', tags: ['Работа'] });
    await post('/api/notes', { title: 'n', tags: ['работа', 'дом'] });
    const tags = await get('/api/tags');
    expect(tags.body.map((t: { name: string; count: number }) => [t.name, t.count])).toEqual([
      ['дом', 1],
      ['Работа', 2],
    ]);
  });
});

describe('/api/habits', () => {
  it('создание, отметки, серия, архив, удаление и восстановление', async () => {
    const created = await post('/api/habits', { title: 'Читать', emoji: '📚', weekDays: [1, 2, 3, 4, 5, 6, 7] });
    const habit = created.body as HabitWithChecks;
    expect(habit).toMatchObject({ title: 'Читать', emoji: '📚', streak: 0, checks: [] });

    // Серия: сегодня и вчера отмечены
    expect((await post(`/api/habits/${habit.id}/check`, { date: '2026-03-09' })).body.checked).toBe(true);
    expect((await post(`/api/habits/${habit.id}/check`, {})).body).toMatchObject({ checked: true, habit: { streak: 2 } });
    expect((await get('/api/habits')).body[0].checks).toEqual(['2026-03-09', '2026-03-10']);

    // Повторная отметка снимается
    expect((await post(`/api/habits/${habit.id}/check`, { checked: false })).body.checked).toBe(false);
    expect((await get('/api/habits')).body[0].streak).toBe(1);

    const archived = await app.request.patch(`/api/habits/${habit.id}`).send({ archived: true });
    expect(archived.body.archivedAt).not.toBeNull();
    expect((await get('/api/habits')).body).toEqual([]);
    expect((await get('/api/habits', { includeArchived: 'true' })).body).toHaveLength(1);

    expect((await app.request.delete(`/api/habits/${habit.id}`)).body).toEqual({ ok: true });
    expect((await app.request.delete(`/api/habits/${habit.id}`)).status).toBe(404);
    expect((await get('/api/trash')).body[0]).toMatchObject({ type: 'habit', id: habit.id, title: 'Читать' });
    expect((await post(`/api/trash/habit/${habit.id}/restore`)).body).toEqual({ ok: true });
    expect((await get('/api/habits', { includeArchived: 'true' })).body).toHaveLength(1);
    expect((await post('/api/habits', { title: 'x', weekDays: [] })).status).toBe(400);
    expect((await post('/api/habits/nope/check', {})).status).toBe(404);
  });

  it('эмодзи считается по символам, а не по UTF-16 единицам', async () => {
    // 5 флагов = 10 кодовых единиц, но 5 символов: должно приниматься.
    const fiveFlags = '🇷🇺'.repeat(5);
    const created = await post('/api/habits', { title: 'Флаги', emoji: fiveFlags, weekDays: [1] });
    expect(created.status).toBe(200);
    expect((created.body as HabitWithChecks).emoji).toBe(fiveFlags);

    // ZWJ-семья — тоже один символ.
    const family = '👨‍👩‍👧‍👦';
    const withFamily = await post('/api/habits', { title: 'Семья', emoji: family, weekDays: [1] });
    expect(withFamily.status).toBe(200);

    // 9 символов — уже слишком много.
    const tooLong = await post('/api/habits', { title: 'Много', emoji: '🇷🇺'.repeat(9), weekDays: [1] });
    expect(tooLong.status).toBe(400);
  });
});

describe('/api/pomodoro', () => {
  it('учёт сессий', async () => {
    const task = (await post('/api/tasks', { title: 'a' })).body as Task;
    const startedAt = new Date(2026, 2, 10, 11, 0).toISOString();
    const endedAt = new Date(2026, 2, 10, 11, 25).toISOString();
    const created = await post('/api/pomodoro/sessions', { taskId: task.id, kind: 'focus', startedAt, endedAt });
    expect(created.body).toMatchObject({ taskId: task.id, kind: 'focus', startedAt, endedAt });

    expect((await get('/api/pomodoro/sessions', { from: '2026-03-10', to: '2026-03-10' })).body).toHaveLength(1);
    expect((await get('/api/pomodoro/today')).body).toEqual({ date: '2026-03-10', count: 1, focusMinutes: 25 });

    expect((await post('/api/pomodoro/sessions', { kind: 'focus', startedAt: endedAt, endedAt: startedAt })).status).toBe(400);
    expect((await post('/api/pomodoro/sessions', { taskId: 'nope', kind: 'focus', startedAt, endedAt })).status).toBe(400);
    expect((await get('/api/pomodoro/sessions', { from: '2026-03-10' })).status).toBe(400);
  });
});

describe('/api/trash', () => {
  it('восстановление, окончательное удаление, очистка', async () => {
    const parent = (await post('/api/tasks', { title: 'Ремонт' })).body as Task;
    await post('/api/tasks', { title: 'Подзадача', parentId: parent.id });
    const lone = (await post('/api/tasks', { title: 'Подзадача отдельно', parentId: parent.id })).body as Task;
    const note = (await post('/api/notes', { title: 'Заметка' })).body as Note;
    await app.request.delete(`/api/notes/${note.id}`);
    // Отдельно удалённая подзадача видна в корзине, пока родитель жив
    await app.request.delete(`/api/tasks/${lone.id}`);

    const trash = await get('/api/trash');
    expect(trash.body.map((item: { type: string; title: string }) => [item.type, item.title])).toEqual([
      ['task', 'Подзадача отдельно'],
      ['note', 'Заметка'],
    ]);

    expect((await post(`/api/trash/task/${lone.id}/restore`)).body).toEqual({ ok: true });
    expect((await get(`/api/tasks/${lone.id}`)).status).toBe(200);
    expect((await post('/api/trash/task/nope/restore')).status).toBe(404);
    expect((await post('/api/trash/alien/123/restore')).status).toBe(400);

    // Вместе с родителем в корзину уходят все его подзадачи и не перечисляются отдельно
    await app.request.delete(`/api/tasks/${parent.id}`);
    expect((await get('/api/trash')).body.map((item: { title: string }) => item.title)).toEqual(['Ремонт', 'Заметка']);

    const purged = await app.request.delete(`/api/trash/note/${note.id}`);
    expect(purged.body).toEqual({ ok: true });
    expect(app.db.prepare('SELECT COUNT(*) AS c FROM notes').get()).toEqual({ c: 0 });

    // Удалён окончательно один объект корзины — родитель со всеми подзадачами
    const emptied = await app.request.delete('/api/trash');
    expect(emptied.body.removed).toBe(1);
    expect(app.db.prepare('SELECT COUNT(*) AS c FROM tasks').get()).toEqual({ c: 0 });
    expect((await app.request.delete('/api/trash')).body.removed).toBe(0);
  });
});

describe('/api/settings', () => {
  it('секреты маскируются и не покидают сервер', async () => {
    const saved = await app.request.patch('/api/settings').send({
      userName: 'Алексей',
      llm: { apiKey: 'sk-very-secret-key-value', model: 'gpt' },
      telegram: { botToken: '123456:ABC-DEF', enabled: true },
      workStart: '25:00',
    });
    expect(saved.status).toBe(400);
    expect(saved.body.error.message).toContain('workStart');

    const ok = await app.request
      .patch('/api/settings')
      .send({ userName: 'Алексей', llm: { apiKey: 'sk-very-secret-key-value', model: 'gpt' }, telegram: { botToken: '123456:ABC-DEF' } });
    expect(ok.body).toMatchObject({
      userName: 'Алексей',
      llm: { apiKey: 'sk-••••••lue', hasApiKey: true, model: 'gpt' },
      telegram: { botToken: '123••••••DEF', hasBotToken: true },
    });
    const text = JSON.stringify((await get('/api/settings')).body);
    expect(text).not.toContain('very-secret');
    expect(text).not.toContain('ABC-DEF');
    // Секрет меняется только явным ключом: пустая строка очищает
    expect((await app.request.patch('/api/settings').send({ llm: { model: 'other' } })).body.llm.hasApiKey).toBe(true);
    expect((await app.request.patch('/api/settings').send({ llm: { apiKey: '' } })).body.llm.hasApiKey).toBe(false);
  });

  it('настройки хранятся между запросами', async () => {
    await app.request.patch('/api/settings').send({ workDays: [1, 3, 5], defaultReminders: [0, 60], city: { name: 'Казань', latitude: 55.79, longitude: 49.1 } });
    const settings = (await get('/api/settings')).body;
    expect(settings).toMatchObject({ workDays: [1, 3, 5], defaultReminders: [0, 60], city: { name: 'Казань' } });
    expect(settings.onboardingDone).toBe(false);
  });
});

describe('/api/search', () => {
  it('ищет по задачам, событиям, заметкам и проектам без учёта регистра', async () => {
    await post('/api/projects', { title: 'Запуск сайта' });
    await post('/api/tasks', { title: 'Сдать отчёт' });
    await post('/api/events', { title: 'Созвон с отчётом', startAt: new Date(2026, 2, 11, 10).toISOString(), endAt: new Date(2026, 2, 11, 11).toISOString() });
    await post('/api/notes', { title: 'Идеи', body: 'Отчёт по продажам' });
    await app.request.delete('/api/tasks/' + (await get('/api/tasks')).body[0].id);

    const found = await get('/api/search', { q: 'ОТЧЁТ' });
    expect(found.body.map((item: { type: string }) => item.type).sort()).toEqual(['event', 'note']);
    expect((await get('/api/search', { q: 'сайта' })).body[0]).toMatchObject({ type: 'project', title: 'Запуск сайта' });
    expect((await get('/api/search', { q: '%' })).body).toEqual([]);
    expect((await get('/api/search', { q: '   ' })).body).toEqual([]);
  });
});
