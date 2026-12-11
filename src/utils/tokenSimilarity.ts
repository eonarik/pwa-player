// src/utils/tokenSimilarity.ts

const TRIGRAM_TOKEN_LENGTH = 3;
const MIN_TOKEN_LENGTH = 3;
const TOKEN_MATCH_THRESHOLD = 0.6;
const LENGTH_PENALTY_EXPONENT = 0.2;

/**
 * Мультимножество трёхбуквенных триграмм строки с обрамляющими пробелами.
 *
 * Триграммы вместо отдельных букв принципиальны: у набора букв не осталось
 * информации о порядке, а триграмма «pol» есть только там, где эти три буквы
 * идут подряд. Поэтому анаграммы («abcde» / «edcba») дают 0, а не высокий скор.
 */
function trigrams(value: string): Map<string, number> {
  const padded = `  ${value} `;
  const result = new Map<string, number>();
  for (let i = 0; i + TRIGRAM_TOKEN_LENGTH - 1 < padded.length; i++) {
    const gram = padded.slice(i, i + TRIGRAM_TOKEN_LENGTH);
    result.set(gram, (result.get(gram) ?? 0) + 1);
  }
  return result;
}

/** Сходство двух слов по Dice-коэффициенту триграмм: 0..1. */
function dice(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;

  const gramsA = trigrams(a);
  const gramsB = trigrams(b);

  let intersection = 0;
  let totalA = 0;
  let totalB = 0;

  for (const [gram, count] of gramsA) {
    totalA += count;
    intersection += Math.min(count, gramsB.get(gram) ?? 0);
  }
  for (const count of gramsB.values()) totalB += count;

  if (intersection === 0) return 0;
  return (2 * intersection) / (totalA + totalB);
}

/**
 * Сходство двух слов с учётом порядка букв: 0..1.
 *
 * Короткое слово ищется окном внутри длинного, чтобы обрыв на полуслове
 * («radiohed» вместо «radiohead», «Creedenc» вместо «Creedence») не терял
 * скор из-за несовпадения длин. Штраф за разницу длин не даёт короткому
 * слову «проглотиться» в длинном без потерь.
 *
 * Порядок букв при этом важен: анаграммы и «похожие по буквам, но чужие»
 * слова дают 0.
 */
export function wordSimilarity(a: string, b: string): number {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  if (left === right) return 1;
  if (left.length === 0 || right.length === 0) return 0;
  if (left.length < MIN_TOKEN_LENGTH || right.length < MIN_TOKEN_LENGTH) return 0;

  const [shorter, longer] = left.length <= right.length ? [left, right] : [right, left];

  let best = dice(shorter, longer);
  for (let i = 0; i + shorter.length <= longer.length; i++) {
    const score = dice(shorter, longer.slice(i, i + shorter.length));
    if (score > best) best = score;
  }
  if (best === 0) return 0;

  const ratio = shorter.length / longer.length;
  return best * ratio ** LENGTH_PENALTY_EXPONENT;
}

function splitWords(value: string): string[] {
  return value.split(/\s+/).filter(Boolean);
}

/**
 * Сходство двух строк по покрытию токенов (слов): 0..1.
 *
 * Каждый токен запроса получает лучшего партнёра среди слов строки, итог —
 * среднее по токенам запроса. Партнёры не переиспользуются, поэтому
 * «karma karma» не матчится на «karma police».
 *
 * Асимметрия намеренная: покрытие считается от запроса, поэтому «beatles»
 * и «the beatles» дают 1, а обратный порядок ниже.
 */
export function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;

  const tokens = splitWords(a.toLowerCase());
  const words = splitWords(b.toLowerCase());
  if (tokens.length === 0 || words.length === 0) return 0;

  const used = Array.from<boolean>({ length: words.length }).fill(false);
  let total = 0;

  for (const token of tokens) {
    let best = 0;
    let bestIndex = -1;

    for (const [i, word] of words.entries()) {
      if (used[i]) continue;
      const score = wordSimilarity(token, word);
      if (score > best) {
        best = score;
        bestIndex = i;
      }
    }

    if (best >= TOKEN_MATCH_THRESHOLD && bestIndex >= 0) used[bestIndex] = true;
    total += best;
  }

  return total / tokens.length;
}
