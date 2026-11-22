// src/utils/trackMatch.spec.ts

import { describe, it, expect } from 'vitest';
import { isStrictSameTrack } from './trackMatch';
import type { Track } from '@/types/track';

function makeTrack(artist: string, title: string): Track {
  return { artist, title } as Track;
}

describe('isStrictSameTrack', () => {
  it('совпадение без изменений', () => {
    expect(isStrictSameTrack(makeTrack('Artist', 'Title'), makeTrack('Artist', 'Title'))).toBe(true);
  });

  it('нормализует пробелы и регистр', () => {
    expect(isStrictSameTrack(makeTrack('  artist ', ' TITLE '), makeTrack('Artist', 'title'))).toBe(true);
  });

  it('разный artist', () => {
    expect(isStrictSameTrack(makeTrack('A', 'T'), makeTrack('B', 'T'))).toBe(false);
  });

  it('разный title', () => {
    expect(isStrictSameTrack(makeTrack('A', 'T1'), makeTrack('A', 'T2'))).toBe(false);
  });

  it('пустые artist/title', () => {
    expect(isStrictSameTrack(makeTrack('', ''), makeTrack('', ''))).toBe(true);
  });

  it('null/undefined artist treated as empty', () => {
    expect(isStrictSameTrack(makeTrack(null as unknown as string, 'T'), makeTrack('', 'T'))).toBe(true);
  });

  it('диакритика НЕ схлопывается (в отличие от normalizeMatchString)', () => {
    // "ё" и "е" — разные символы в isStrictSameTrack
    expect(isStrictSameTrack(makeTrack('Ёлка', 'T'), makeTrack('Елка', 'T'))).toBe(false);
  });
});
