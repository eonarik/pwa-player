// src/utils/fuzzyMatch.ts

import { tokenSimilarity } from './tokenSimilarity';

/**
 * @deprecated use tokenSimilarity
 *
 * Нечёткое сходство двух строк: 0..1.
 *
 * Считается по покрытию токенов (слов) и триграммам внутри токена, а не по
 * частотности букв: у набора букв нет информации о порядке, поэтому анаграммы
 * и «похожие по буквам, но чужие» слова раньше получали высокий скор.
 */
export function fuzzyMatch(a: string, b: string): number {
  return tokenSimilarity(a, b);
}
