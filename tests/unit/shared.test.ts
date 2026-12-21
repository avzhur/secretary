import { describe, expect, it } from 'vitest';
import { PROJECT_COLORS, weatherInfo } from '../../shared/constants';
import { maskSecret, sanitizeSettings, DEFAULT_SETTINGS } from '../../shared/settings';
import { count, escapeHtml, formatMinutes, plural, uid } from '../../shared/utils';
import {
  cleanText,
  graphemeLength,
  isPriority,
  isValidDateString,
  isValidIso,
  truncateGraphemes,
} from '../../shared/validate';

describe('plural / count', () => {
  it.each([
    [1, 'задача'],
    [2, 'задачи'],
    [5, 'задач'],
    [11, 'задач'],
    [14, 'задач'],
    [21, 'задача'],
    [22, 'задачи'],
    [100, 'задач'],
    [101, 'задача'],
    [114, 'задач'],
  ] as const)('%i → %s', (n, expected) => {
    expect(plural(n, 'задача', 'задачи', 'задач')).toBe(expected);
  });

  it('count подставляет число', () => {
    expect(count(3, 'встреча', 'встречи', 'встреч')).toBe('3 встречи');
    expect(count(0, 'задача', 'задачи', 'задач')).toBe('0 задач');
  });
});

describe('formatMinutes', () => {
  it.each([
    [95, '1 ч 35 мин'],
    [45, '45 мин'],
    [120, '2 ч'],
    [0, '0 мин'],
    [-10, '0 мин'],
  ] as const)('%i → %s', (minutes, expected) => {
    expect(formatMinutes(minutes)).toBe(expected);
  });
});

describe('uid / escapeHtml', () => {
  it('uid — корректный UUID', () => {
    expect(uid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uid()).not.toBe(uid());
  });

  it('экранирует HTML-символы', () => {
    expect(escapeHtml('<a href="x">&\'')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;\'');
  });
});

describe('валидация дат', () => {
  it('принимает только реальные календарные даты', () => {
    expect(isValidDateString('2026-12-07')).toBe(true);
    expect(isValidDateString('2024-02-29')).toBe(true);
    expect(isValidDateString('2026-02-29')).toBe(false);
    expect(isValidDateString('2026-13-01')).toBe(false);
    expect(isValidDateString('2026-12-07T10:00:00Z')).toBe(false);
    expect(isValidDateString('7.12.2026')).toBe(false);
  });

  it('принимает ISO-время с зоной или смещением', () => {
    expect(isValidIso('2026-12-07T10:00:00.000Z')).toBe(true);
    expect(isValidIso('2026-12-07T10:00:00Z')).toBe(true);
    expect(isValidIso('2026-12-07T10:00:00+03:00')).toBe(true);
    expect(isValidIso('2026-12-07T25:00:00Z')).toBe(false);
    expect(isValidIso('2026-12-07')).toBe(false);
    expect(isValidIso('вчера')).toBe(false);
  });

  it('isPriority', () => {
    expect([0, 1, 2, 3].every((p) => isPriority(p))).toBe(true);
    expect(isPriority(4)).toBe(false);
    expect(isPriority('1')).toBe(false);
  });

  it('cleanText убирает управляющие символы и обрезает длину', () => {
    expect(cleanText('  а\u0000б\u001fв  ')).toBe('абв');
    expect(cleanText('abcdef', 3)).toBe('abc');
  });

  it('graphemeLength считает многокодовые эмодзи за один символ', () => {
    expect(graphemeLength('👋')).toBe(1);
    expect(graphemeLength('🇷🇺')).toBe(1); // флаг: 2 суррогатные пары
    expect(graphemeLength('👨‍👩‍👧‍👦')).toBe(1); // ZWJ-семья
    expect(graphemeLength('👋🇷🇺')).toBe(2);
    expect(graphemeLength('абв')).toBe(3);
  });

  it('truncateGraphemes не ломает эмодзи и флаги', () => {
    // Наивный .slice(0, 8) обрезал бы флаг пополам и дал битый символ.
    expect(truncateGraphemes('🇷🇺'.repeat(9), 8)).toBe('🇷🇺'.repeat(8));
    expect(truncateGraphemes('👨‍👩‍👧‍👦👋🇷🇺', 2)).toBe('👨‍👩‍👧‍👦👋');
    expect(truncateGraphemes('🇷🇺'.repeat(3), 8)).toBe('🇷🇺'.repeat(3)); // короче лимита — без изменений
    expect(truncateGraphemes('abcdef', 3)).toBe('abc');
    expect(graphemeLength(truncateGraphemes('👋'.repeat(20), 8))).toBe(8);
  });
});

describe('weatherInfo', () => {
  it('известные коды WMO', () => {
    expect(weatherInfo(0)).toEqual({ label: 'Ясно', icon: 'clear' });
    expect(weatherInfo(3)).toEqual({ label: 'Пасмурно', icon: 'cloudy' });
    expect(weatherInfo(61)).toEqual({ label: 'Небольшой дождь', icon: 'rain' });
    expect(weatherInfo(95)).toEqual({ label: 'Гроза', icon: 'storm' });
  });

  it('неизвестный код даёт запасной вариант', () => {
    expect(weatherInfo(123)).toEqual({ label: 'Облачно', icon: 'cloudy' });
  });
});

describe('цвета проектов', () => {
  it('у каждого цвета есть hex и значения не повторяются', () => {
    const values = PROJECT_COLORS.map((c) => c.value);
    expect(new Set(values).size).toBe(values.length);
    for (const color of PROJECT_COLORS) expect(color.hex).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('маскировка секретов', () => {
  it('короткое значение скрывается целиком', () => {
    expect(maskSecret('')).toBe('');
    expect(maskSecret('abc')).toBe('••••••');
    expect(maskSecret('123456')).toBe('••••••');
  });

  it('длинное значение показывает только начало и конец', () => {
    expect(maskSecret('sk-abcdefghijklmnopqrstuvwxyz')).toBe('sk-••••••xyz');
  });

  it('в настройках для браузера нет ключей', () => {
    const view = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      llm: { ...DEFAULT_SETTINGS.llm, apiKey: 'sk-abcdefghijklmnopqrstuvwxyz' },
      telegram: { ...DEFAULT_SETTINGS.telegram, botToken: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ' },
    });
    expect(view.llm.hasApiKey).toBe(true);
    expect(view.telegram.hasBotToken).toBe(true);
    expect(JSON.stringify(view)).not.toContain('sk-abcdef');
    expect(JSON.stringify(view)).not.toContain('ABCDEFGHIJ');
  });
});
