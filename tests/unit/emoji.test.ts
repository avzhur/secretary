import { describe, expect, it } from 'vitest';
import { EMOJI_GROUPS } from '@/components/common/emojiSet';
import { graphemeLength } from '@shared/validate';

describe('набор эмодзи для привычек', () => {
  it('содержит уникальные эмодзи в пределах лимита поля', () => {
    const all = EMOJI_GROUPS.flatMap((group) => group.emojis);
    expect(all.length).toBeGreaterThan(80);
    expect(new Set(all).size).toBe(all.length);
    for (const emoji of all) {
      expect(graphemeLength(emoji)).toBeGreaterThan(0);
      expect(graphemeLength(emoji)).toBeLessThanOrEqual(8);
    }
    expect(EMOJI_GROUPS.every((group) => group.label.trim() !== '' && group.emojis.length > 0)).toBe(true);
  });
});
