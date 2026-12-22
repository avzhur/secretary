import { describe, expect, it } from 'vitest';
import { toLocalDate, toLocalTime } from '../../shared/recurrence';
import { blockMoments, isOvernightBlock, timeBlockError } from '../../src/lib/timeBlock';

describe('тайм-блок задачи', () => {
  it('обычный блок в пределах одного дня', () => {
    const draft = { blockDate: '2026-12-23', blockStart: '09:00', blockEnd: '10:30' };
    expect(timeBlockError(draft)).toBeNull();
    expect(isOvernightBlock(draft)).toBe(false);
    const moments = blockMoments(draft)!;
    expect([toLocalDate(new Date(moments.scheduledStart!)), toLocalTime(new Date(moments.scheduledStart!))]).toEqual([
      '2026-12-23',
      '09:00',
    ]);
    expect([toLocalDate(new Date(moments.scheduledEnd!)), toLocalTime(new Date(moments.scheduledEnd!))]).toEqual([
      '2026-12-23',
      '10:30',
    ]);
  });

  it('конец раньше начала переносится на следующий день', () => {
    const draft = { blockDate: '2026-12-23', blockStart: '23:00', blockEnd: '01:10' };
    expect(timeBlockError(draft)).toBeNull();
    expect(isOvernightBlock(draft)).toBe(true);
    const moments = blockMoments(draft)!;
    expect([toLocalDate(new Date(moments.scheduledStart!)), toLocalTime(new Date(moments.scheduledStart!))]).toEqual([
      '2026-12-23',
      '23:00',
    ]);
    expect([toLocalDate(new Date(moments.scheduledEnd!)), toLocalTime(new Date(moments.scheduledEnd!))]).toEqual([
      '2026-12-24',
      '01:10',
    ]);
  });

  it('переход через границу года', () => {
    const draft = { blockDate: '2026-12-31', blockStart: '23:00', blockEnd: '00:30' };
    const moments = blockMoments(draft)!;
    expect([toLocalDate(new Date(moments.scheduledEnd!)), toLocalTime(new Date(moments.scheduledEnd!))]).toEqual([
      '2027-01-01',
      '00:30',
    ]);
  });

  it('предупреждает о неполном или совпадающем времени', () => {
    expect(timeBlockError({ blockDate: '2026-12-23', blockStart: '', blockEnd: '10:00' })).toBe('incomplete');
    expect(timeBlockError({ blockDate: '2026-12-23', blockStart: '10:00', blockEnd: '10:00' })).toBe('same');
    expect(blockMoments({ blockDate: '2026-12-23', blockStart: '10:00', blockEnd: '10:00' })).toBeNull();
    expect(timeBlockError({ blockDate: '', blockStart: '', blockEnd: '' })).toBeNull();
  });
});
