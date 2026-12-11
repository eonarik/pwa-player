// src/utils/tokenSimilarity.spec.ts

import { describe, it, expect } from 'vitest';
import { tokenSimilarity, wordSimilarity } from './tokenSimilarity';

describe('wordSimilarity', () => {
  it('чувствителен к порядку букв внутри слова', () => {
    expect(wordSimilarity('police', 'polise')).toBeLessThan(0.7);
    expect(wordSimilarity('abcde', 'edcba')).toBe(0);
  });

  it('находит слово-окно в более длинном', () => {
    expect(wordSimilarity('Creedenc', 'Creedence')).toBeGreaterThan(0.9);
    expect(wordSimilarity('nochn', 'nochnye snaypery')).toBeGreaterThan(0.75);
  });

  it('короткие слова (< 3 букв) не сравниваются', () => {
    expect(wordSimilarity('ab', 'abc')).toBe(0);
    expect(wordSimilarity('a', 'ab')).toBe(0);
  });
});

describe('tokenSimilarity', () => {
  it('раскладывает сходство по токенам, а не по буквам', () => {
    expect(tokenSimilarity('karma police', 'karma police')).toBe(1);
    expect(tokenSimilarity('karma police', 'karma police tonight')).toBe(1);
  });

  it('чужое слово в другой позиции не даёт совпадения', () => {
    expect(tokenSimilarity('karma police', 'police karma deluxe')).toBe(1);
    expect(tokenSimilarity('karma police', 'glory box')).toBe(0);
  });

  it('частичное покрытие токенов даёт дробный скор', () => {
    const score = tokenSimilarity('karma police', 'karma glory');
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(1);
  });

  it('возвращает 0 при отсутствии токенов с одной стороны', () => {
    expect(tokenSimilarity('', 'abc')).toBe(0);
    expect(tokenSimilarity('abc', '')).toBe(0);
  });

  it('значение в диапазоне [0, 1]', () => {
    const cases: [string, string][] = [
      ['radiohead', 'radiohed'],
      ['Sonny', 'sonnyx'],
      ['красное вино', 'красная линия'],
      ['The Beatles', 'beatles'],
    ];
    for (const [a, b] of cases) {
      const score = tokenSimilarity(a, b);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(1);
    }
  });
});