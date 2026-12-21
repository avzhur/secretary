import { describe, expect, it } from 'vitest';
import {
  LONG_BREAK_EVERY,
  POMODORO_DURATIONS,
  afterPhase,
  afterSkip,
  cycleStep,
  cycleToday,
  formatCountdown,
  nextPhase,
  phaseProgress,
  remainingTime,
} from '../../src/lib/pomodoro';

describe('POMODORO_DURATIONS', () => {
  it('фазы длятся 25, 5 и 15 минут', () => {
    expect(POMODORO_DURATIONS.focus).toBe(25 * 60 * 1000);
    expect(POMODORO_DURATIONS.short).toBe(5 * 60 * 1000);
    expect(POMODORO_DURATIONS.long).toBe(15 * 60 * 1000);
    expect(LONG_BREAK_EVERY).toBe(4);
  });
});

describe('nextPhase', () => {
  it('после фокуса — короткий перерыв, каждый четвёртый — длинный', () => {
    expect(nextPhase('focus', 0)).toBe('short');
    expect(nextPhase('focus', 1)).toBe('short');
    expect(nextPhase('focus', 2)).toBe('short');
    expect(nextPhase('focus', 3)).toBe('short');
    expect(nextPhase('focus', 4)).toBe('long');
    expect(nextPhase('focus', 8)).toBe('long');
  });

  it('после любого перерыва — снова фокус', () => {
    expect(nextPhase('short', 1)).toBe('focus');
    expect(nextPhase('short', 4)).toBe('focus');
    expect(nextPhase('long', 4)).toBe('focus');
  });
});

describe('formatCountdown', () => {
  it.each([
    [0, '00:00'],
    [-5000, '00:00'],
    [1, '00:01'],
    [999, '00:01'],
    [1000, '00:01'],
    [1001, '00:02'],
    [59_999, '01:00'],
    [60_000, '01:00'],
    [25 * 60 * 1000, '25:00'],
    [3_599_000, '59:59'],
  ] as const)('%i мс → %s', (ms, expected) => {
    expect(formatCountdown(ms)).toBe(expected);
  });
});

describe('remainingTime', () => {
  it('без отметки конца возвращает сохранённый остаток', () => {
    expect(remainingTime(null, 1000, 5000)).toBe(5000);
    expect(remainingTime(null, 1000, -10)).toBe(0);
  });

  it('с отметкой конца считает разницу и не уходит в минус', () => {
    expect(remainingTime(10_000, 4_000, 999)).toBe(6000);
    expect(remainingTime(10_000, 12_000, 999)).toBe(0);
  });
});

describe('phaseProgress', () => {
  it('растёт от 0 до 1 по мере хода фазы', () => {
    expect(phaseProgress('focus', POMODORO_DURATIONS.focus)).toBe(0);
    expect(phaseProgress('focus', POMODORO_DURATIONS.focus / 2)).toBe(0.5);
    expect(phaseProgress('short', 0)).toBe(1);
    expect(phaseProgress('long', POMODORO_DURATIONS.long * 2)).toBe(0);
    expect(phaseProgress('long', -100)).toBe(1);
  });
});

describe('cycleStep', () => {
  it('показывает номер фокуса в цикле 1–4', () => {
    expect(cycleStep(0)).toBe(0);
    expect(cycleStep(1)).toBe(1);
    expect(cycleStep(2)).toBe(2);
    expect(cycleStep(3)).toBe(3);
    expect(cycleStep(4)).toBe(4);
    expect(cycleStep(5)).toBe(1);
    expect(cycleStep(8)).toBe(4);
  });
});

describe('cycleToday', () => {
  it('счётчик цикла живёт только в рамках своего дня', () => {
    expect(cycleToday(3, '2026-12-20', '2026-12-20')).toBe(3);
    expect(cycleToday(3, '2026-12-19', '2026-12-20')).toBe(0);
  });
});

describe('afterPhase', () => {
  it('завершённый фокус увеличивает счётчик и выбирает перерыв', () => {
    expect(afterPhase('focus', 0, '2026-12-20', '2026-12-20')).toEqual({ phase: 'short', cycle: 1 });
    expect(afterPhase('focus', 2, '2026-12-20', '2026-12-20')).toEqual({ phase: 'short', cycle: 3 });
    expect(afterPhase('focus', 3, '2026-12-20', '2026-12-20')).toEqual({ phase: 'long', cycle: 4 });
  });

  it('короткий перерыв сохраняет цикл, длинный — закрывает его', () => {
    expect(afterPhase('short', 2, '2026-12-20', '2026-12-20')).toEqual({ phase: 'focus', cycle: 2 });
    expect(afterPhase('long', 4, '2026-12-20', '2026-12-20')).toEqual({ phase: 'focus', cycle: 0 });
  });

  it('на следующий день цикл начинается заново', () => {
    expect(afterPhase('short', 3, '2026-12-19', '2026-12-20')).toEqual({ phase: 'focus', cycle: 0 });
    expect(afterPhase('focus', 3, '2026-12-19', '2026-12-20')).toEqual({ phase: 'short', cycle: 1 });
  });
});

describe('afterSkip', () => {
  it('пропуск фокуса не засчитывает его и ведёт на короткий перерыв', () => {
    expect(afterSkip('focus', 2, '2026-12-20', '2026-12-20')).toEqual({ phase: 'short', cycle: 2 });
  });

  it('пропуск перерыва возвращает к фокусу; длинный перерыв закрывает цикл', () => {
    expect(afterSkip('short', 2, '2026-12-20', '2026-12-20')).toEqual({ phase: 'focus', cycle: 2 });
    expect(afterSkip('long', 4, '2026-12-20', '2026-12-20')).toEqual({ phase: 'focus', cycle: 0 });
  });
});
