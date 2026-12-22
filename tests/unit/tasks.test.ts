import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openMemoryDatabase, type DB } from '../../server/db';
import { ApiError } from '../../server/lib/http';
import { createProject } from '../../server/services/projects';
import {
  completeTask,
  createTask,
  getTask,
  listTasks,
  reorderTasks,
  restoreTask,
  softDeleteTask,
  uncompleteTask,
  updateTask,
} from '../../server/services/tasks';

let db: DB;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0, 0)); // вторник, 10 марта 2026
  db = openMemoryDatabase();
});

afterEach(() => {
  db?.close();
  vi.useRealTimers();
});

const titles = (list: { title: string }[]): string[] => list.map((t) => t.title);

describe('createTask', () => {
  it('без проекта и срока задача попадает во входящие', () => {
    const task = createTask(db, { title: 'Купить хлеб' });
    expect(task.inbox).toBe(true);
    expect(task.status).toBe('todo');
    expect(task.priority).toBe(0);
    expect(task.rrule).toBeNull();
    expect(task.completedAt).toBeNull();
    expect(task.tags).toEqual([]);
  });

  it('со сроком или проектом — не входящее', () => {
    expect(createTask(db, { title: 'a', dueDate: '2026-03-12' }).inbox).toBe(false);
    const project = createProject(db, { title: 'Дом' });
    expect(createTask(db, { title: 'a', projectId: project.id }).inbox).toBe(false);
  });

  it('время без даты относится к сегодняшнему дню', () => {
    const task = createTask(db, { title: 'a', dueTime: '09:30' });
    expect(task.dueDate).toBe('2026-03-10');
    expect(task.dueTime).toBe('09:30');
  });

  it('тайм-блок без конца длится оценку', () => {
    const task = createTask(db, {
      title: 'a',
      scheduledStart: new Date(2026, 2, 10, 14, 0).toISOString(),
      estimateMinutes: 45,
    });
    const start = new Date(task.scheduledStart!);
    expect(start.getHours()).toBe(14);
    expect((new Date(task.scheduledEnd!).getTime() - start.getTime()) / 60000).toBe(45);
  });

  it('теги не зависят от регистра и решётки', () => {
    createTask(db, { title: 'a', tags: ['Работа'] });
    createTask(db, { title: 'b', tags: ['#работа'] });
    createTask(db, { title: 'c', tags: ['Дом'] });
    expect(titles(listTasks(db, { tag: '#Работа' }))).toEqual(['a', 'b']);
  });
});

describe('updateTask / completeTask', () => {
  it('проект вынимает задачу из входящих', () => {
    const project = createProject(db, { title: 'P' });
    const task = createTask(db, { title: 'a' });
    expect(updateTask(db, task.id, { projectId: project.id })!.inbox).toBe(false);
  });

  it('выполнение ставит completedAt, снятие — убирает', () => {
    const task = createTask(db, { title: 'a' });
    const done = completeTask(db, task.id)!;
    expect(done.status).toBe('done');
    expect(done.completedAt).toBe(new Date().toISOString());
    const reopened = uncompleteTask(db, task.id)!;
    expect(reopened.status).toBe('todo');
    expect(reopened.completedAt).toBeNull();
  });

  it('несуществующая задача даёт null', () => {
    expect(updateTask(db, 'nope', { title: 'x' })).toBeNull();
    expect(completeTask(db, 'nope')).toBeNull();
    expect(getTask(db, 'nope')).toBeNull();
  });

  it('описание можно очистить, а название — нет', () => {
    const task = createTask(db, { title: 'a', description: 'текст' });
    expect(updateTask(db, task.id, { description: '' })!.description).toBe('');
    expect(updateTask(db, task.id, { title: 'Новое' })!.title).toBe('Новое');
  });
});

describe('подзадачи', () => {
  it('только один уровень и не у повторяющихся задач', () => {
    const parent = createTask(db, { title: 'p' });
    const child = createTask(db, { title: 'c', parentId: parent.id });
    expect(() => createTask(db, { title: 'cc', parentId: child.id })).toThrow(ApiError);
    const recurring = createTask(db, { title: 'r', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    expect(() => createTask(db, { title: 'x', parentId: recurring.id })).toThrow(ApiError);
    expect(() => updateTask(db, parent.id, { parentId: parent.id })).toThrow(ApiError);
  });

  it('нет в общих списках, пока их не попросят', () => {
    const parent = createTask(db, { title: 'p' });
    createTask(db, { title: 'c', parentId: parent.id });
    expect(titles(listTasks(db))).toEqual(['p']);
    expect(titles(listTasks(db, { includeSubtasks: true }))).toEqual(['p', 'c']);
  });

  it('снятие отметки у подзадачи не удаляет её', () => {
    const parent = createTask(db, { title: 'p' });
    const child = createTask(db, { title: 'c', parentId: parent.id });
    completeTask(db, child.id);
    completeTask(db, parent.id);
    const reopened = uncompleteTask(db, child.id)!;
    expect(reopened.id).toBe(child.id);
    expect(reopened.status).toBe('todo');
    expect(getTask(db, child.id)).not.toBeNull();
    // Родитель остаётся выполненным
    expect(getTask(db, parent.id)!.status).toBe('done');
  });

  it('снятие отметки у повтора возвращает серию в работу', () => {
    const task = createTask(db, { title: 'r', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    completeTask(db, task.id, '2026-03-10');
    const [copy] = listTasks(db, { statuses: ['done'] });
    expect(copy.parentId).toBe(task.id);
    completeTask(db, task.id);
    expect(getTask(db, task.id)!.status).toBe('done');
    expect(uncompleteTask(db, copy.id)!.status).toBe('todo');
    expect(getTask(db, copy.id)).toBeNull();
  });
});

describe('повторяющиеся задачи', () => {
  it('показывается на ближайшем непройденном повторе и сдвигается после выполнения', () => {
    const task = createTask(db, { title: 'Зарядка', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    expect(listTasks(db)[0]).toMatchObject({
      id: task.id,
      occurrenceDate: '2026-03-10',
      repeatStartDate: '2026-03-10',
    });

    completeTask(db, task.id, '2026-03-10');
    expect(listTasks(db)[0]).toMatchObject({
      id: task.id,
      occurrenceDate: '2026-03-11',
      repeatStartDate: '2026-03-10',
    });
    // Серия остаётся в работе, а выполненный повтор хранится её подзадачей
    expect(getTask(db, task.id)!.status).toBe('todo');
    completeTask(db, task.id, '2026-03-10');
    expect(listTasks(db)[0].occurrenceDate).toBe('2026-03-11');
  });

  it('дату начала серии можно перенести, не меняя правило повтора', () => {
    const task = createTask(db, { title: 'Зарядка', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    updateTask(db, task.id, { dueDate: '2026-03-12', scope: 'all' });
    const [current] = listTasks(db);
    expect(current).toMatchObject({ occurrenceDate: '2026-03-12', repeatStartDate: '2026-03-12' });
    expect(current.rrule).toBe('FREQ=DAILY;INTERVAL=1');
  });

  it('снятие отметки возвращает повтор', () => {
    const task = createTask(db, { title: 'Зарядка', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    completeTask(db, task.id, '2026-03-10');
    uncompleteTask(db, task.id, '2026-03-10');
    expect(listTasks(db)[0].occurrenceDate).toBe('2026-03-10');
  });

  it('в диапазоне — по одной задаче на каждый повтор', () => {
    createTask(db, { title: 'Зарядка', dueDate: '2026-03-09', rrule: 'FREQ=DAILY;INTERVAL=1' });
    const list = listTasks(db, { from: '2026-03-10', to: '2026-03-12' });
    expect(list.map((t) => t.occurrenceDate)).toEqual(['2026-03-10', '2026-03-11', '2026-03-12']);
  });

  it('повтор с UNTIL не выходит за дедлайн серии', () => {
    createTask(db, { title: 'Курс', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1;UNTIL=20260312' });
    const list = listTasks(db, { from: '2026-03-10', to: '2026-03-15' });
    expect(list.map((t) => t.occurrenceDate)).toEqual(['2026-03-10', '2026-03-11', '2026-03-12']);
    // После последнего повтора серия не появляется в будущих диапазонах
    expect(listTasks(db, { from: '2026-03-13', to: '2026-03-15' })).toEqual([]);
  });

  it('в диапазон календаря попадает тайм-блок, пересекающий границу, а подзадачи — нет', () => {
    const parent = createTask(db, { title: 'Родитель', dueDate: '2026-03-10' });
    createTask(db, { title: 'Подзадача', parentId: parent.id, dueDate: '2026-03-10' });
    createTask(db, {
      title: 'Ночная смена',
      scheduledStart: new Date(2026, 2, 9, 23, 0).toISOString(),
      scheduledEnd: new Date(2026, 2, 10, 1, 0).toISOString(),
    });
    const range = listTasks(db, { from: '2026-03-10', to: '2026-03-10' });
    expect(range.map((t) => t.title).sort()).toEqual(['Ночная смена', 'Родитель']);
  });

  it('тайм-блок повторяющейся задачи следует за датой повтора', () => {
    createTask(db, {
      title: 'Планёрка',
      dueDate: '2026-03-09',
      dueTime: '10:00',
      scheduledStart: new Date(2026, 2, 9, 10, 0).toISOString(),
      scheduledEnd: new Date(2026, 2, 9, 10, 30).toISOString(),
      rrule: 'FREQ=DAILY;INTERVAL=1',
    });
    const [task] = listTasks(db);
    // Вчерашний непройденный повтор не копится — показывается сегодняшний
    expect(task.occurrenceDate).toBe('2026-03-10');
    expect(new Date(task.scheduledStart!).getHours()).toBe(10);
    expect((new Date(task.scheduledEnd!).getTime() - new Date(task.scheduledStart!).getTime()) / 60000).toBe(30);
  });

  it('законченная серия с непройденными повторами показывает самый ранний из них', () => {
    createTask(db, { title: 'Отчёт', dueDate: '2026-03-06', rrule: 'FREQ=DAILY;INTERVAL=1;COUNT=2' });
    expect(listTasks(db)[0]).toMatchObject({ title: 'Отчёт', occurrenceDate: '2026-03-06' });
  });

  it('нераспознанное правило и повтор без даты отклоняются', () => {
    expect(() => createTask(db, { title: 'a', dueDate: '2026-03-10', rrule: 'FREQ=HOURLY' })).toThrow(ApiError);
    expect(() => createTask(db, { title: 'a', rrule: 'FREQ=DAILY;INTERVAL=1' })).toThrow(/дата первого повтора/);
  });

  it('правка только одного повтора создаёт задачу-исключение и не меняет остальные', () => {
    const task = createTask(db, {
      title: 'Зарядка',
      dueDate: '2026-03-10',
      rrule: 'FREQ=DAILY;INTERVAL=1',
      tags: ['здоровье'],
    });
    const edited = updateTask(db, task.id, { title: 'Зарядка дома', occurrenceDate: '2026-03-11', scope: 'one' });
    expect(edited).toMatchObject({ title: 'Зарядка дома', dueDate: '2026-03-11', parentId: task.id, rrule: null });
    expect(edited!.tags.map((tag) => tag.name)).toEqual(['здоровье']);

    // Повторная правка того же повтора обновляет то же исключение
    const again = updateTask(db, task.id, { priority: 2, occurrenceDate: '2026-03-11', scope: 'one' });
    expect(again!.id).toBe(edited!.id);
    expect(again!.priority).toBe(2);

    const range = listTasks(db, { from: '2026-03-10', to: '2026-03-12' });
    expect(
      range
        .map((t) => [t.occurrenceDate ?? t.dueDate, t.title, t.id === task.id] as const)
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ['2026-03-10', 'Зарядка', true],
      ['2026-03-11', 'Зарядка дома', false],
      ['2026-03-12', 'Зарядка', true],
    ]);
    // В обычном списке серия идёт на ближайшем повторе, исключение — отдельной задачей
    const current = listTasks(db);
    expect(current.find((t) => t.id === task.id)?.occurrenceDate).toBe('2026-03-10');
    expect(current.find((t) => t.id === edited!.id)?.dueDate).toBe('2026-03-11');
  });

  it('перенос одного повтора меняет дату только у исключения, вся серия остаётся на месте', () => {
    const task = createTask(db, { title: 'Планёрка', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    const moved = updateTask(db, task.id, {
      dueDate: '2026-03-15',
      occurrenceDate: '2026-03-11',
      scope: 'one',
    });
    expect(moved).toMatchObject({ dueDate: '2026-03-15' });
    const dates = listTasks(db, { from: '2026-03-10', to: '2026-03-13' }).map((t) => t.occurrenceDate);
    expect(dates).toEqual(['2026-03-10', '2026-03-12', '2026-03-13']);
    expect(getTask(db, task.id)!.dueDate).toBe('2026-03-10');
  });

  it('правка всей серии меняет исходную задачу для всех будущих повторов', () => {
    const task = createTask(db, { title: 'Зарядка', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    updateTask(db, task.id, { title: 'Утренняя зарядка', occurrenceDate: '2026-03-11', scope: 'all' });
    const range = listTasks(db, { from: '2026-03-10', to: '2026-03-12' });
    expect(range.map((t) => t.title)).toEqual(['Утренняя зарядка', 'Утренняя зарядка', 'Утренняя зарядка']);
    expect(range.every((t) => t.id === task.id)).toBe(true);
  });

  it('удаление только одного повтора оставляет надгробие и не трогает серию', () => {
    const task = createTask(db, { title: 'Зарядка', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    expect(softDeleteTask(db, task.id, 'one', '2026-03-11')).toBe(true);
    expect(
      listTasks(db, { from: '2026-03-10', to: '2026-03-12' })
        .map((t) => t.occurrenceDate ?? t.dueDate)
        .sort(),
    ).toEqual(['2026-03-10', '2026-03-12']);
    // Серия на месте
    expect(getTask(db, task.id)).not.toBeNull();
    // Удаление всей серии убирает и её повторы
    softDeleteTask(db, task.id, 'one', '2026-03-12');
    expect(softDeleteTask(db, task.id, 'all')).toBe(true);
    expect(listTasks(db, { from: '2026-03-10', to: '2026-03-15' })).toEqual([]);
  });

  it('перенос начала серии сбрасывает удалённые повторы начиная с новой даты', () => {
    const task = createTask(db, { title: 'Зарядка', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    softDeleteTask(db, task.id, 'one', '2026-03-11');
    softDeleteTask(db, task.id, 'one', '2026-03-12');
    expect(listTasks(db, { from: '2026-03-10', to: '2026-03-13' }).map((t) => t.occurrenceDate)).toEqual([
      '2026-03-10',
      '2026-03-13',
    ]);
    // Явное «Начать с» 10 марта снова показывает все повторы, включая ранее удалённые 11 и 12
    updateTask(db, task.id, { dueDate: '2026-03-10', scope: 'all' });
    expect(listTasks(db, { from: '2026-03-10', to: '2026-03-13' }).map((t) => t.occurrenceDate)).toEqual([
      '2026-03-10',
      '2026-03-11',
      '2026-03-12',
      '2026-03-13',
    ]);
  });

  it('выполнение и снятие отметки у изменённого повтора не удаляют исключение', () => {
    const task = createTask(db, { title: 'Зарядка', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    const edited = updateTask(db, task.id, { title: 'Йога', occurrenceDate: '2026-03-11', scope: 'one' })!;
    completeTask(db, edited.id);
    expect(getTask(db, edited.id)!.status).toBe('done');
    expect(
      listTasks(db, { from: '2026-03-10', to: '2026-03-12' })
        .map((t) => t.occurrenceDate ?? t.dueDate)
        .sort(),
    ).toEqual(['2026-03-10', '2026-03-12']);
    const reopened = uncompleteTask(db, edited.id)!;
    expect(reopened.id).toBe(edited.id);
    expect(reopened.status).toBe('todo');
    expect(
      listTasks(db, { from: '2026-03-10', to: '2026-03-12' })
        .map((t) => t.occurrenceDate ?? t.dueDate)
        .sort(),
    ).toEqual(['2026-03-10', '2026-03-11', '2026-03-12']);
  });

  it('отметка повтора серии не затирает существующее исключение', () => {
    const task = createTask(db, { title: 'Зарядка', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    const edited = updateTask(db, task.id, { title: 'Йога', occurrenceDate: '2026-03-11', scope: 'one' })!;
    completeTask(db, task.id, '2026-03-11');
    expect(getTask(db, edited.id)!.status).toBe('done');
    uncompleteTask(db, task.id, '2026-03-11');
    // Исключение не удалено, а возвращено в работу
    expect(getTask(db, edited.id)).toMatchObject({ id: edited.id, title: 'Йога', status: 'todo' });
  });
});

describe('listTasks', () => {
  it('по умолчанию — только невыполненные', () => {
    const task = createTask(db, { title: 'a' });
    completeTask(db, task.id);
    expect(listTasks(db)).toEqual([]);
    expect(titles(listTasks(db, { statuses: ['done'] }))).toEqual(['a']);
  });

  it('фильтр по проекту и поиску', () => {
    const p1 = createProject(db, { title: 'P1' });
    const p2 = createProject(db, { title: 'P2' });
    createTask(db, { title: 'Сдать отчёт', description: 'до пятницы', projectId: p1.id });
    createTask(db, { title: 'Купить билеты', projectId: p2.id });
    expect(titles(listTasks(db, { projectId: p1.id }))).toEqual(['Сдать отчёт']);
    expect(titles(listTasks(db, { search: 'отчёт' }))).toEqual(['Сдать отчёт']);
    expect(titles(listTasks(db, { search: 'пятницы' }))).toEqual(['Сдать отчёт']);
    // Кириллица ищется в любом регистре
    expect(titles(listTasks(db, { search: 'ОТЧЁТ' }))).toEqual(['Сдать отчёт']);
    expect(titles(listTasks(db, { search: 'СДАТЬ' }))).toEqual(['Сдать отчёт']);
    // Спецсимволы LIKE не ломают поиск
    expect(listTasks(db, { search: '%' })).toEqual([]);
    expect(listTasks(db, { search: '_' })).toEqual([]);
  });

  it('порядок задаётся перестановкой', () => {
    const a = createTask(db, { title: 'a' });
    const b = createTask(db, { title: 'b' });
    const c = createTask(db, { title: 'c' });
    reorderTasks(db, [{ status: 'todo', ids: [c.id, a.id, b.id] }]);
    expect(titles(listTasks(db))).toEqual(['c', 'a', 'b']);
    reorderTasks(db, [{ status: 'doing', ids: [c.id] }]);
    expect(getTask(db, c.id)!.status).toBe('doing');
    expect(titles(listTasks(db, { statuses: ['todo'] }))).toEqual(['a', 'b']);
  });
});

describe('корзина', () => {
  it('удаление захватывает подзадачи и выполненные повторы, восстановление возвращает всё', () => {
    const parent = createTask(db, { title: 'p' });
    const child = createTask(db, { title: 'c', parentId: parent.id });
    const recurring = createTask(db, { title: 'r', dueDate: '2026-03-10', rrule: 'FREQ=DAILY;INTERVAL=1' });
    completeTask(db, recurring.id, '2026-03-10');

    expect(softDeleteTask(db, parent.id)).toBe(true);
    expect(getTask(db, child.id)).toBeNull();
    expect(softDeleteTask(db, recurring.id)).toBe(true);
    expect(listTasks(db)).toEqual([]);

    expect(restoreTask(db, parent.id)).toBe(true);
    expect(getTask(db, child.id)).not.toBeNull();
    expect(restoreTask(db, recurring.id)).toBe(true);
    expect(titles(listTasks(db))).toEqual(['p', 'r']);
  });

  it('повторное удаление уже удалённой задачи ничего не меняет', () => {
    const task = createTask(db, { title: 'a' });
    expect(softDeleteTask(db, task.id)).toBe(true);
    expect(softDeleteTask(db, task.id)).toBe(false);
    expect(restoreTask(db, task.id)).toBe(true);
    expect(restoreTask(db, task.id)).toBe(false);
  });
});
