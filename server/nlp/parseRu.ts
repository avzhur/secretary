import { addDays, addMonths, addWeeks, addYears, startOfDay } from 'date-fns';
import type { DraftKind, ParsedDraft, RecognizedToken, RecognizedType } from '../../shared/nlp';
import { toLocalDate, toLocalTime, toRRule } from '../../shared/recurrence';
import type { RecurrenceFreq, RecurrenceRule } from '../../shared/recurrence';
import type { DateString, Priority, TimeString } from '../../shared/types';

export interface ParseOptions {
  /** «Сейчас» — чтобы разбор «завтра» был предсказуемым в тестах. */
  now?: Date;
  workStart?: TimeString;
  workEnd?: TimeString;
  /** Названия существующих проектов: #тег с таким названием становится проектом. */
  projectNames?: string[];
}

// --- Строевые блоки шаблонов -------------------------------------------------
// Границы слова, учитывающие кириллицу: «пт» не найдётся внутри «капкан».

const B = String.raw`(?<![\p{L}\p{N}])`;
const E = String.raw`(?![\p{L}\p{N}])`;
const DAYPART = '(утра|дня|вечера|ночи)';
const NUM = String.raw`(\d+(?:[.,]\d+)?|один|одну|одна|одно|два|две|двух|три|трёх|четыре|четырёх|пять|шесть|семь|восемь|девять|десять|пятнадцать|двадцать|тридцать|сорок|пятьдесят|пару)`;
const UNIT = String.raw`(час(?:а|ов)?|ч|мин(?:ут[а-я]*)?|м|день|дн(?:ей|я)?|сутки|д|недел[а-я]*|нед|месяц(?:а|ев)?|мес|год(?:а|ов)?|г)`;

// --- Словари -----------------------------------------------------------------

const NUMBER_WORDS: Record<string, number> = {
  один: 1, одну: 1, одна: 1, одно: 1, два: 2, две: 2, двух: 2, три: 3, трёх: 3, четыре: 4, четырёх: 4,
  пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10, пятнадцать: 15, двадцать: 20,
  тридцать: 30, сорок: 40, пятьдесят: 50, пару: 2,
};

type UnitKind = 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

const WORD_HOURS: Record<string, number> = {
  час: 1, 'два часа': 2, 'три часа': 3, 'четыре часа': 4, пять: 5, шесть: 6, семь: 7, восемь: 8,
  девять: 9, десять: 10, одиннадцать: 11, двенадцать: 12, полдень: 12, полночь: 0,
};
const WORD_HOURS_PATTERN = 'час|два\\s+часа|три\\s+часа|четыре\\s+часа|пять|шесть|семь|восемь|девять|десять|одиннадцать|двенадцать|полдень|полночь';

/** Время по умолчанию для части суток без часов. */
const PART_DEFAULT: Record<string, string> = {
  'с утра': '09:00', утром: '09:00', днем: '13:00', днём: '13:00', 'в обед': '13:00',
  вечером: '18:00', 'после обеда': '15:00',
};

/** День недели: 0 — понедельник … 6 — воскресенье. Формы — в порядке дней. */
const DATIVE_PLURAL = ['понедельникам', 'вторникам', 'средам', 'четвергам', 'пятницам', 'субботам', 'воскресеньям'];
const ON_FORM = ['понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу', 'воскресенье'];
const TO_FORM = ['понедельнику', 'вторнику', 'среде', 'четвергу', 'пятнице', 'субботе', 'воскресенью'];
const GEN_FORM = ['понедельника', 'вторника', 'среды', 'четверга', 'пятницы', 'субботы', 'воскресенья'];
const NOM_FORM = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
const SHORT_FORM = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

const MEETING_WORD = 'встреч[а-я]*|созвон[а-я]*|совещани[а-я]*|план[её]рк[а-я]*|митинг[а-я]*|интервью|собеседовани[а-я]*|дейли|стендап[а-я]*';

/** После «в N» эти слова означают, что N — не час: «в 2 раза», «в 9 класс». */
const NOT_HOUR = String.raw`-\s*[а-яё]|года|году|г\b|раза|раз\b|этапа|шага|месяца|недели|дня|дней|часа|часов|минуты|минут|класс[а-я]*|комнат[а-я]*|этаж[а-я]*|тысяч[а-я]*|миллион[а-я]*|рубл[а-я]*|доллар[а-я]*|евро|процент[а-я]*|%|штук|метр[а-я]*|км|кг|литр[а-я]*|человек|персоны`;

/** Служебные слова, которые остаются по краям заголовка после изъятия распознанного. */
const EDGE_STOP = new Set(
  ('в во на до к с со и или а но у за под над про этот эта это эту этой этим этом ' +
    'следующий следующая следующее следующую следующей следующем следующим ' +
    'ближайший ближайшая ближайшее ближайшую не позже чем').split(' '),
);

/** С этих слов чаще всего начинается задача, а не событие. */
const TASK_VERBS = new Set(
  ('купить позвонить сдать сделать написать оплатить отправить проверить заказать забрать заплатить отдать спросить узнать ' +
    'подготовить подписать заполнить прочитать посмотреть придумать выбрать найти предупредить уточнить согласовать ' +
    'выплатить перевести забронировать продлить собрать упаковать помыть убрать приготовить встретить записаться набрать ' +
    'ответить перезвонить сходить зайти съездить занести принести постирать подать получить отменить обменять вернуть ' +
    'установить обновить настроить починить исправить доработать дописать закончить завершить начать продолжить изучить ' +
    'пройти повторить выучить запомнить решить посчитать распечатать отнести вынести полить покормить выгулять сказать ' +
    'сообщить рассказать попросить напомнить убедиться связаться открыть закрыть создать удалить переместить скопировать ' +
    'сохранить скачать запустить протестировать принять принимать выпить съесть пополнить продать вбить внести').split(' '),
);

const DEADLINE_MARKER = /(?:не\s+позже|не\s+позднее|срок(?:ом)?\s*[-—:=]?|до|к)$/;

// --- Разметка текста ---------------------------------------------------------

type Range = { start: number; end: number; type: RecognizedType };

/** Проходит по тексту и изымает распознанные фрагменты, не позволяя шаблонам пересекаться. */
class Scanner {
  private readonly taken: (RecognizedType | null)[];
  private readonly dropped: boolean[];
  private readonly marks: Range[] = [];

  constructor(private readonly lower: string) {
    this.taken = new Array<RecognizedType | null>(lower.length).fill(null);
    this.dropped = new Array<boolean>(lower.length).fill(false);
  }

  private isFree(start: number, end: number): boolean {
    for (let i = start; i < end; i++) if (this.taken[i] !== null) return false;
    return true;
  }

  occupy(start: number, end: number, type: RecognizedType): void {
    for (let i = start; i < end; i++) {
      this.taken[i] = type;
      this.dropped[i] = true;
    }
    this.marks.push({ start, end, type });
  }

  /** Меняет тип уже изъятого диапазона. */
  retype(start: number, end: number, type: RecognizedType): void {
    for (let i = start; i < end; i++) if (this.dropped[i]) this.taken[i] = type;
    const mark = this.marks.find((m) => m.start <= start && m.end >= end);
    if (mark) mark.type = type;
  }

  private run(pattern: string, onMatch: (m: RegExpExecArray) => unknown, type: RecognizedType | null): void {
    const re = new RegExp(pattern, 'gu');
    for (let m = re.exec(this.lower); m !== null; m = re.exec(this.lower)) {
      const start = m.index;
      const end = start + m[0].length;
      if (end === start) {
        re.lastIndex++;
        continue;
      }
      if (!this.isFree(start, end) || onMatch(m) === false) continue;
      if (type === null) this.marks.push({ start, end, type: 'kind' });
      else this.occupy(start, end, type);
    }
  }

  /** Находит и изымает фрагмент из заголовка. onMatch может вернуть false — тогда совпадение не учитывается. */
  apply(pattern: string, type: RecognizedType, onMatch: (m: RegExpExecArray) => unknown = () => undefined): void {
    this.run(pattern, onMatch, type);
  }

  /** Только отмечает фрагмент, оставляя его в заголовке. */
  annotate(pattern: string, onMatch: (m: RegExpExecArray) => unknown = () => undefined): void {
    this.run(pattern, onMatch, null);
  }

  isDropped(index: number): boolean {
    return this.dropped[index];
  }

  tokens(source: string): RecognizedToken[] {
    return [...this.marks]
      .sort((a, b) => a.start - b.start)
      .map((mark) => ({ text: source.slice(mark.start, mark.end).trim(), type: mark.type }));
  }
}

// --- Вспомогательные функции -------------------------------------------------

const norm = (value: string): string => value.replace(/\s+/g, ' ').replace(/ё/g, 'е');
const pad = (n: number): string => String(n).padStart(2, '0');

function wordNumber(word: string): number | null {
  const value = NUMBER_WORDS[word] ?? Number(word.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

function unitKind(unit: string): UnitKind | null {
  const u = norm(unit);
  if (/^(мин|м$)/.test(u)) return 'minute';
  if (/^(час|ч$)/.test(u)) return 'hour';
  if (/^(день|дн|сутки|д$)/.test(u)) return 'day';
  if (/^нед/.test(u)) return 'week';
  if (/^мес/.test(u)) return 'month';
  if (/^(год|г$)/.test(u)) return 'year';
  return null;
}

function addUnit(base: Date, amount: number, unit: UnitKind): Date {
  if (unit === 'day') return addDays(base, amount);
  if (unit === 'week') return addWeeks(base, amount);
  if (unit === 'month') return addMonths(base, amount);
  if (unit === 'year') return addYears(base, amount);
  return new Date(base.getTime() + (unit === 'hour' ? amount * 60 : amount) * 60000);
}

const atTime = (day: Date, time: TimeString): Date =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(time.slice(0, 2)), Number(time.slice(3, 5)));

/** «в 3» → 15:00: часы до семи без уточнения читаются как вечер. */
function bareHour(hour: number): TimeString | null {
  if (hour > 23) return null;
  return `${pad(hour <= 7 ? hour + 12 : hour)}:00`;
}

/** Применяет часть суток: «в 3 часа дня» → 15:00, «в 12 ночи» → 00:00. */
function withDayPart(hour: number, minutes: number | undefined, part: string | undefined): TimeString | null {
  if (hour > 23 || (minutes ?? 0) > 59) return null;
  let h = hour;
  if (part === 'утра' || part === 'ночи') h = hour === 12 ? 0 : hour;
  else if (part === 'дня' || part === 'вечера') h = hour === 12 ? 12 : (hour + 12) % 24;
  return `${pad(h)}:${pad(minutes ?? 0)}`;
}

function calendarDate(day: number, month: number, year: number | null, today: Date, onRollYear: () => void): Date | null {
  const fullYear = year === null ? today.getFullYear() : year < 100 ? 2000 + year : year;
  const date = new Date(fullYear, month - 1, day);
  if (date.getDate() !== day || date.getMonth() !== month - 1) return null;
  // Дата без года уже прошла — берём следующий год
  if (year === null && date < today) {
    onRollYear();
    return new Date(fullYear + 1, month - 1, day);
  }
  return date;
}

function dayOfMonth(day: number, today: Date): Date | null {
  const date = new Date(today.getFullYear(), today.getMonth(), day);
  if (date.getDate() !== day) return null;
  return date < today ? new Date(today.getFullYear(), today.getMonth() + 1, day) : date;
}

/** Ближайший день недели: по умолчанию — будущий, «этот» — в текущей неделе, «следующий» — в следующей. */
function weekdayDate(today: Date, target: number, modifier: string | undefined): Date {
  const delta = (target - ((today.getDay() + 6) % 7) + 7) % 7;
  if (modifier && /^(эт|ближайш)/.test(modifier)) return addDays(today, delta);
  if (modifier && modifier.startsWith('следующ')) return addDays(today, delta === 0 ? 7 : delta + 7);
  return addDays(today, delta === 0 ? 7 : delta);
}

const nextMonday = (today: Date): Date => addDays(today, (((7 - (today.getDay() + 6) % 7) % 7) || 7));

const simple = (freq: RecurrenceFreq): RecurrenceRule => ({ freq, interval: 1, byDay: null, count: null, until: null });
const weekly = (days: number[]): RecurrenceRule => ({ freq: 'WEEKLY', interval: 1, byDay: [...days].sort(), count: null, until: null });

/** Первый день не раньше anchor, подходящий под правило; сегодняшний день пропускается, если время уже прошло. */
function firstOccurrence(rule: RecurrenceRule, anchor: Date, time: TimeString | null, now: Date): Date {
  const today = startOfDay(now).getTime();
  for (let i = 0; i < 400; i++) {
    const day = startOfDay(addDays(anchor, i));
    if (rule.byDay && !rule.byDay.includes((day.getDay() + 6) % 7)) continue;
    if (rule.freq === 'MONTHLY' && day.getDate() !== anchor.getDate()) continue;
    if (rule.freq === 'YEARLY' && (day.getDate() !== anchor.getDate() || day.getMonth() !== anchor.getMonth())) continue;
    if (time && day.getTime() === today && atTime(day, time) <= now) continue;
    return day;
  }
  return anchor;
}

function buildTitle(source: string, scan: Scanner): string {
  let rest = '';
  for (let i = 0; i < source.length; i++) rest += scan.isDropped(i) ? ' ' : source[i];
  const words = rest.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  while (words.length > 0 && EDGE_STOP.has(words[0].toLowerCase())) words.shift();
  while (words.length > 0 && EDGE_STOP.has(words[words.length - 1].toLowerCase())) words.pop();
  const title = words.join(' ').replace(/\s+([,.;:!?])/g, '$1');
  return title ? title.charAt(0).toUpperCase() + title.slice(1) : '';
}

// --- Разбор ------------------------------------------------------------------

/**
 * Разбирает фразу быстрого добавления на русском: «встреча с Иваном завтра в 15:00»,
 * «сдать отчёт до пятницы !срочно #Работа», «по будням в 9:00 зарядка».
 */
export function parseRu(text: string, options: ParseOptions = {}): ParsedDraft {
  const now = options.now ?? new Date();
  const today = startOfDay(now);
  // Индексы нижнего регистра должны совпадать с исходным текстом
  const lower = text.toLowerCase().length === text.length ? text.toLowerCase() : text;
  const scan = new Scanner(lower);
  const workStart = options.workStart ?? '09:00';
  const workEnd = options.workEnd ?? '18:00';
  const warnings: string[] = [];

  let explicitDate = null as Date | null;
  let relativeAt = null as Date | null;
  let time = null as TimeString | null;
  let endTime = null as TimeString | null;
  let durationMin = null as number | null;
  let deadline = false;
  let rule = null as RecurrenceRule | null;
  let priority: Priority = 0;
  let meeting = false;
  let noteStarter = false;
  let taskStarter = false;
  let reminder = false;
  const tags = new Set<string>();
  const locations: string[] = [];
  const urls: string[] = [];

  const setTime = (value: TimeString | null): false | void => {
    if (value === null) return false;
    time ??= value;
  };

  /**
   * Распознаёт дату. Сроком она становится, если перед ней стоит «до», «к», «срок …»,
   * либо когда сам шаблон начинается с предлога срока (alwaysDeadline).
   */
  const datePattern = (
    pattern: string,
    resolve: (m: RegExpExecArray) => Date | null,
    alwaysDeadline = false,
  ): void => {
    // Разметка совпадения создаётся после обработчика, поэтому тип меняем уже после apply
    let flagged: [number, number] | null = null;
    scan.apply(pattern, 'date', (m) => {
      const resolved = resolve(m);
      if (!resolved) return false;
      const first = explicitDate === null;
      if (first) explicitDate = resolved;
      const marker = lower.slice(0, m.index).replace(/\s+$/, '').match(DEADLINE_MARKER);
      if (first && (alwaysDeadline || marker)) {
        deadline = true;
        if (marker && !alwaysDeadline) scan.occupy(m.index - marker[0].length, m.index, 'deadline');
        flagged = [m.index, m.index + m[0].length];
      }
    });
    if (flagged) scan.retype(flagged[0], flagged[1], 'deadline');
  };

  // Явное начало фразы: «заметка: …», «задача: …» — только с разделителем, чтобы «идея приложения» осталась заголовком
  scan.apply(String.raw`^\s*(?:заметка|записка|идея|мысль|note)\s*[:—–-]\s*`, 'kind', () => {
    noteStarter = true;
  });
  // Без разделителя слово остаётся в заголовке, но тоже задаёт тип — «заметка о встрече» не станет встречей
  scan.annotate(String.raw`^\s*(?:заметка|записка|идея|мысль)\s+`, () => {
    noteStarter = true;
  });
  scan.apply(String.raw`^\s*(?:задача|todo)\s*[:—–-]\s*`, 'kind', () => {
    taskStarter = true;
  });
  scan.apply(String.raw`^\s*(?:напомни(?:те)?|remind)\s*(?:мне\s*)?(?:что\s*)?[:—–-]?\s*`, 'kind', () => {
    reminder = true;
  });

  // Явные поля и ссылки — текст берём из исходника, чтобы сохранить заглавные буквы
  const original = (m: RegExpExecArray): string => text.slice(m.index, m.index + m[0].length);
  scan.apply(String.raw`(?:место|локация|адрес|где)\s*:\s*([^;|\n]+)`, 'location', (m) => {
    const raw = original(m);
    locations.push(raw.slice(raw.indexOf(':') + 1).trim());
  });
  scan.apply(String.raw`https?:\/\/[^\s;|,]+`, 'url', (m) => {
    urls.push(original(m).replace(/[).,!?]+$/, ''));
  });

  // Повторение — до дней недели, иначе «понедельникам» читалось бы как дата
  const plural = DATIVE_PLURAL.join('|');
  scan.apply(String.raw`${B}(?:по\s+)?(?:будн[а-я]*|рабоч(?:ие|их|им)(?:\s+дн[а-я]*)?)${E}`, 'recurrence', () => {
    rule ??= weekly([0, 1, 2, 3, 4]);
  });
  scan.apply(String.raw`${B}(?:по\s+)?выходн(?:ые|ым|ых|ая)(?:\s+дн[а-я]*)?${E}`, 'recurrence', () => {
    rule ??= weekly([5, 6]);
  });
  scan.apply(String.raw`${B}по\s+(${plural})(?:\s*(?:,|и|или)\s*(${plural}))*${E}`, 'recurrence', (m) => {
    const days = new Set<number>();
    for (const hit of m[0].matchAll(new RegExp(plural, 'g'))) days.add(DATIVE_PLURAL.indexOf(hit[0]));
    rule ??= weekly([...days]);
  });
  scan.apply(String.raw`${B}кажд(?:ый|ую|ое)\s+(${ON_FORM.join('|')})${E}`, 'recurrence', (m) => {
    rule ??= weekly([ON_FORM.indexOf(m[1])]);
  });
  const FREQ_BY_NAME: Record<string, RecurrenceFreq> = {
    день: 'DAILY', неделю: 'WEEKLY', месяц: 'MONTHLY', год: 'YEARLY',
    ежедневно: 'DAILY', еженедельно: 'WEEKLY', ежемесячно: 'MONTHLY', ежегодно: 'YEARLY',
  };
  scan.apply(String.raw`${B}кажд(?:ый|ую|ое)\s+(день|неделю|месяц|год)${E}`, 'recurrence', (m) => {
    rule ??= simple(FREQ_BY_NAME[m[1]]);
  });
  scan.apply(String.raw`${B}(ежедневно|еженедельно|ежемесячно|ежегодно)${E}`, 'recurrence', (m) => {
    rule ??= simple(FREQ_BY_NAME[m[1]]);
  });

  // «через …» — до дат и времени: иначе «2 часа» прочиталось бы как время
  const RELATIVE_WORDS: Record<string, [number, UnitKind]> = {
    полчаса: [30, 'minute'], 'полтора часа': [90, 'minute'], час: [60, 'minute'], день: [1, 'day'],
    сутки: [1, 'day'], неделю: [1, 'week'], месяц: [1, 'month'], год: [1, 'year'], 'пару дней': [2, 'day'],
  };
  const applyShift = (amount: number | null, unit: UnitKind | null): false | void => {
    if (amount === null || unit === null || amount <= 0) return false;
    if (unit === 'minute' || unit === 'hour') relativeAt ??= addUnit(now, amount, unit);
    else if (explicitDate === null) explicitDate = addUnit(today, amount, unit);
  };
  scan.apply(
    String.raw`${B}через\s+${NUM}\s*${UNIT}${E}`,
    'date',
    (m) => applyShift(wordNumber(m[1]), unitKind(m[2])),
  );
  scan.apply(
    String.raw`${B}через\s+(полчаса|полтора\s+часа|пару\s+дней|час|день|сутки|неделю|месяц|год)${E}`,
    'date',
    (m) => {
      const [amount, unit] = RELATIVE_WORDS[norm(m[1])];
      applyShift(amount, unit);
    },
  );

  // Даты
  const DAY_WORDS: Record<string, number> = { послезавтра: 2, завтра: 1, сегодня: 0, вчера: -1 };
  const rollWarning = (): void => {
    warnings.push('Дата уже прошла в этом году — взят следующий год');
  };
  const monthDay = (day: number, month: number, year: number | null): Date | null =>
    calendarDate(day, month, year, today, rollWarning);
  datePattern(String.raw`${B}(послезавтра|завтра|сегодня|вчера)${E}`, (m) => addDays(today, DAY_WORDS[m[1]]));
  datePattern(String.raw`${B}на\s+(следующ|эт|той)[а-яё]*\s+недел[еию]${E}`, (m) =>
    m[1] === 'следующ' ? nextMonday(today) : today,
  );
  datePattern(
    String.raw`${B}(?:в|во|на)\s+(этот|эту|это|следующий|следующую|ближайший|ближайшую)?\s*(${ON_FORM.join('|')})${E}`,
    (m) => weekdayDate(today, ON_FORM.indexOf(m[2]), m[1]),
  );
  const toGen = TO_FORM.map((word, i) => `${word}|${GEN_FORM[i]}`).join('|');
  datePattern(
    String.raw`${B}(?:до|к)\s+(${toGen})${E}`,
    (m) => {
      const index = TO_FORM.indexOf(m[1]);
      return weekdayDate(today, index !== -1 ? index : GEN_FORM.indexOf(m[1]), undefined);
    },
    true,
  );
  datePattern(String.raw`${B}(${NOM_FORM.join('|')}|${SHORT_FORM.join('|')})${E}`, (m) =>
    weekdayDate(today, NOM_FORM.includes(m[1]) ? NOM_FORM.indexOf(m[1]) : SHORT_FORM.indexOf(m[1]), undefined),
  );
  const months = MONTHS_GEN.join('|');
  // «15 мая», «15-го мая», «1 июня 2027»
  datePattern(String.raw`${B}(\d{1,2})(?:\s*-?\s*го)?\s+(${months})(?:\s+(\d{4}))?${E}`, (m) =>
    monthDay(Number(m[1]), MONTHS_GEN.indexOf(m[2]) + 1, m[3] ? Number(m[3]) : null),
  );
  datePattern(String.raw`${B}(\d{1,2})\s*\.\s*(\d{1,2})(?:\s*\.\s*(\d{2}|\d{4}))?${E}`, (m) =>
    monthDay(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null),
  );
  datePattern(String.raw`${B}(\d{4})-(\d{1,2})-(\d{1,2})${E}`, (m) => monthDay(Number(m[3]), Number(m[2]), Number(m[1])));
  datePattern(String.raw`${B}(\d{1,2})\s*(?:-\s*)?го${E}`, (m) => dayOfMonth(Number(m[1]), today));
  datePattern(String.raw`${B}(\d{1,2})\s+числа${E}`, (m) => dayOfMonth(Number(m[1]), today));

  // Время
  const hm = String.raw`(\d{1,2})(?::(\d{2}))?`;
  scan.apply(String.raw`${B}(?:с\s*)?${hm}\s*(?:–|—|до|\s+-\s+)\s*${hm}${E}`, 'time', (m) => {
    const from = withDayPart(Number(m[1]), m[2] ? Number(m[2]) : 0, undefined);
    const to = withDayPart(Number(m[3]), m[4] ? Number(m[4]) : 0, undefined);
    if (!from || !to) return false;
    time ??= from;
    endTime ??= to;
  });
  scan.apply(String.raw`${B}(?:в|во)\s+(\d{1,2})\s*час(?:а|ов)?(?:\s*${DAYPART})?${E}`, 'time', (m) =>
    setTime(withDayPart(Number(m[1]), undefined, m[2])),
  );
  scan.apply(String.raw`${B}(?:в|во|на)?\s*(\d{1,2}):(\d{2})(?::00)?(?:\s*${DAYPART})?${E}`, 'time', (m) =>
    setTime(withDayPart(Number(m[1]), Number(m[2]), m[3])),
  );
  scan.apply(String.raw`${B}(?:в|во)\s+(\d{1,2})[.-](\d{2})(?:\s*${DAYPART})?${E}`, 'time', (m) =>
    setTime(withDayPart(Number(m[1]), Number(m[2]), m[3])),
  );
  scan.apply(String.raw`${B}(\d{1,2})\.(\d{2})${E}`, 'time', (m) => setTime(withDayPart(Number(m[1]), Number(m[2]), undefined)));
  scan.apply(String.raw`${B}(?:в|во)\s+(\d{1,2})\s*${DAYPART}${E}`, 'time', (m) =>
    setTime(withDayPart(Number(m[1]), undefined, m[2])),
  );
  scan.apply(String.raw`${B}(?:в|во)\s+(${WORD_HOURS_PATTERN})(?:\s*${DAYPART})?${E}`, 'time', (m) =>
    setTime(withDayPart(WORD_HOURS[norm(m[1])], undefined, m[2])),
  );
  scan.apply(String.raw`${B}(?:в|во)\s+(\d{1,2})${E}(?!\s*(?:${NOT_HOUR}))`, 'time', (m) =>
    setTime(bareHour(Number(m[1]))),
  );

  // Длительность и оценка
  const setMinutes = (minutes: number): void => {
    durationMin ??= minutes;
  };
  const setDuration = (amount: number | null, unit: string): false | void => {
    const kind = unitKind(unit);
    if (amount === null || (kind !== 'minute' && kind !== 'hour')) return false;
    setMinutes(kind === 'hour' ? amount * 60 : amount);
  };
  scan.apply(String.raw`${B}(?:на|длительностью|длиной|продолжительностью)\s+${NUM}\s*${UNIT}${E}`, 'duration', (m) =>
    setDuration(wordNumber(m[1]), m[2]),
  );
  scan.apply(String.raw`${B}(?:на|длительностью|длиной)\s+(полчаса|полтора\s+часа|час|два\s+часа|три\s+часа)${E}`, 'duration', (m) => {
    const word = norm(m[1]);
    setMinutes(word === 'полчаса' ? 30 : word === 'полтора часа' ? 90 : word === 'час' ? 60 : word === 'два часа' ? 120 : 180);
  });
  scan.apply(String.raw`${B}${NUM}\s*${UNIT}${E}`, 'duration', (m) => setDuration(wordNumber(m[1]), m[2]));
  scan.apply(String.raw`${B}(полчаса|полтора\s+часа)${E}`, 'duration', (m) => {
    setMinutes(norm(m[1]) === 'полчаса' ? 30 : 90);
  });

  // Часть суток без часов
  scan.apply(
    String.raw`${B}(с\s+утра|утром|вечером|дн[её]м|в\s+обед|после\s+обеда|после\s+работы|до\s+работы|перед\s+работой)${E}`,
    'time',
    (m) => {
      if (time !== null) return false;
      const key = norm(m[1]);
      time = key === 'после работы' ? workEnd : key === 'до работы' || key === 'перед работой' ? workStart : PART_DEFAULT[key];
    },
  );

  // Приоритет: «срочно» и !!! — высокий, «важно» и ! — средний, «не срочно» — низкий
  scan.apply(String.raw`${B}(?:не\s+срочно|несрочно|неважно|не\s+важно|можно\s+потом)${E}`, 'priority', () => {
    priority = Math.max(priority, 1) as Priority;
  });
  scan.apply(String.raw`${B}(?:очень\s+срочно|срочно)${E}`, 'priority', () => {
    priority = Math.max(priority, 3) as Priority;
  });
  scan.apply(String.raw`${B}важно${E}`, 'priority', () => {
    priority = Math.max(priority, 2) as Priority;
  });
  scan.apply('!{1,3}', 'priority', (m) => {
    // Одиночный «!» в конце фразы — просто восклицание
    if (m[0].length === 1 && lower.slice(m.index + 1).trim().length === 0) return false;
    priority = Math.max(priority, m[0].length === 3 ? 3 : 2) as Priority;
  });

  // Теги
  scan.apply(String.raw`#[\p{L}\p{N}_-]+`, 'tag', (m) => {
    tags.add(original(m).slice(1));
  });
  scan.apply(String.raw`@[\p{L}\p{N}_-]+`, 'tag', (m) => {
    tags.add(original(m).slice(1));
  });

  // Слова встреч остаются в заголовке, но задают тип
  scan.annotate(String.raw`${B}(?:${MEETING_WORD})`, () => {
    meeting = true;
  });

  const title = buildTitle(text, scan);
  const hasClock = time !== null || relativeAt !== null;
  const firstWord = title.split(' ')[0]?.toLowerCase().replace(/[^\p{L}\p{N}-]/gu, '') ?? '';

  let kind: DraftKind = 'task';
  if (noteStarter) kind = 'note';
  else if (meeting) kind = 'event';
  else if (hasClock && !deadline && !reminder && !taskStarter && priority === 0 && !TASK_VERBS.has(firstWord)) {
    kind = 'event';
  }

  let startAt: Date | null = null;
  let endAt: Date | null = null;
  let allDay = false;
  let dayDate: DateString | null = null;
  let dueDate: DateString | null = null;
  let dueTime: TimeString | null = null;

  const notBeforeToday = (date: Date): Date => (date < today ? today : date);

  if (kind === 'event') {
    const defaultDuration = durationMin ?? 60;
    let anchor = explicitDate ? startOfDay(explicitDate) : null;
    if (relativeAt) {
      startAt = relativeAt;
      endAt = new Date(startAt.getTime() + defaultDuration * 60000);
    } else if (time) {
      anchor ??= atTime(today, time) > now ? today : addDays(today, 1);
      if (rule) anchor = firstOccurrence(rule, notBeforeToday(anchor), time, now);
      startAt = atTime(anchor, time);
      endAt = endTime && atTime(anchor, endTime) > startAt ? atTime(anchor, endTime) : new Date(startAt.getTime() + defaultDuration * 60000);
    } else {
      allDay = true;
      anchor = rule ? firstOccurrence(rule, notBeforeToday(anchor ?? today), null, now) : (anchor ?? today);
      dayDate = toLocalDate(anchor);
    }
    if (!explicitDate && !hasClock) warnings.push('Дата и время не распознаны — событие поставлено на сегодня');
  } else if (kind === 'task') {
    if (relativeAt) {
      dueDate = toLocalDate(relativeAt);
      dueTime = toLocalTime(relativeAt);
    } else {
      dueDate = explicitDate ? toLocalDate(explicitDate) : time ? toLocalDate(today) : null;
      dueTime = time;
    }
    if (rule) {
      const anchor = dueDate ? new Date(`${dueDate}T12:00:00`) : today;
      dueDate = toLocalDate(firstOccurrence(rule, notBeforeToday(anchor), time, now));
    }
  }

  // #тег, совпадающий с названием проекта, становится проектом
  const projectNames = new Map<string, string>(
    (options.projectNames ?? []).map((name): [string, string] => [name.trim().toLowerCase(), name.trim()]),
  );
  let projectTitle: string | null = null;
  for (const tag of [...tags]) {
    const project = projectNames.get(tag.toLowerCase());
    if (project) {
      tags.delete(tag);
      projectTitle ??= project;
    }
  }

  const fallback = kind === 'event' ? (meeting ? 'Встреча' : 'Событие') : kind === 'note' ? 'Заметка' : 'Задача';
  return finish(title || fallback);

  function finish(name: string): ParsedDraft {
    return {
      kind,
      title: name,
      startAt: startAt ? startAt.toISOString() : null,
      endAt: endAt ? endAt.toISOString() : null,
      allDay,
      dayDate,
      meeting,
      dueDate,
      dueTime,
      estimateMinutes: kind === 'task' && durationMin !== null && durationMin >= 5 ? Math.round(durationMin) : null,
      priority,
      rrule: rule ? toRRule(rule) : null,
      projectTitle,
      projectId: null,
      tags: [...tags],
      location: locations[0] ?? null,
      videoUrl: urls[0] ?? null,
      body: '',
      recognized: scan.tokens(text),
      warnings,
    };
  }
}
