// src/utils/fuzzyMatch.spec.ts

import { describe, it, expect } from 'vitest';
import { fuzzyMatch } from './fuzzyMatch';

describe('fuzzyMatch', () => {
  it('идентичные строки → 1.0', () => {
    expect(fuzzyMatch('radiohead', 'radiohead')).toBe(1);
    expect(fuzzyMatch('karma police', 'karma police')).toBe(1);
  });

  it('аналогичные буквы в другом порядке не дают совпадения', () => {
    // Именно это отличало новую метрику от Jaro-Winkler: у набора букв нет
    // информации о порядке, поэтому анаграммы раньше получали высокий скор.
    expect(fuzzyMatch('abcde', 'edcba')).toBe(0);
    expect(fuzzyMatch('radiohead', 'monument')).toBe(0);
    expect(fuzzyMatch('Runnin', 'Reignin')).toBeLessThan(0.5);
  });

  it('опечатка в хвосте слова сохраняет скор', () => {
    expect(fuzzyMatch('radiohead', 'radiohed')).toBeGreaterThan(0.75);
    expect(fuzzyMatch('Creedence', 'Creedenc')).toBeGreaterThan(0.9);
    expect(fuzzyMatch('Sonny', 'sonnyx')).toBeGreaterThan(0.9);
  });

  it('разные слова → низкий скор', () => {
    expect(fuzzyMatch('karma police', 'creep')).toBe(0);
    expect(fuzzyMatch('home', 'house')).toBeLessThan(0.5);
    expect(fuzzyMatch('марс', 'март')).toBeLessThan(0.7);
  });

  it('обрабатывает пустые строки', () => {
    expect(fuzzyMatch('', '')).toBe(1);
    expect(fuzzyMatch('abc', '')).toBe(0);
    expect(fuzzyMatch('', 'abc')).toBe(0);
  });

  it('покрытие токенов асимметрично: запрос короче строки → 1', () => {
    // Покрытие считается от запроса, поэтому лишний токен в строке не штрафует.
    expect(fuzzyMatch('beatles', 'the beatles')).toBe(1);
    expect(fuzzyMatch('the beatles', 'beatles')).toBeLessThan(1);
  });

  it('токены не переиспользуются', () => {
    expect(fuzzyMatch('karma karma', 'karma police')).toBeLessThan(0.6);
  });
});