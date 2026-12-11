// src/composables/useLibrarySearch.ts

import { computed, onUnmounted, ref, watch, type Ref } from 'vue';
import { fuzzyMatch } from '@/utils/fuzzyMatch';
import { layoutVariants } from '@/utils/layout';
import type { Track } from '@/types/track';

const DEBOUNCE_MS = 200;
const MIN_TOKEN_LENGTH = 3;
const MIN_WORD_LENGTH = 4;
const MIN_REVERSE_PREFIX_LENGTH = 4;
// Запросы короче порога ищутся только по строгому совпадению: fuzzy на
// коротких строках даёт слишком много мусора. Транслит и раскладки уже
// покрыты layoutVariants в getWords, поэтому строгий режим их учитывает.
const STRICT_QUERY_MAX_LENGTH = 5;

export interface ArtistGroup {
  artist: string;
  tracks: Track[];
}

export interface SearchResult {
  tracks: Track[];
  groups: ArtistGroup[];
}

export function useLibrarySearch(source: Ref<Track[]>, threshold = 0.5) {
  const query = ref('');
  const debouncedQuery = ref('');

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  watch(query, (value) => {
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debouncedQuery.value = value;
      debounceTimer = null;
    }, DEBOUNCE_MS);
  });

  // Очищаем таймер при размонтировании компонента — иначе после unmount
  // таймер продолжит жить и обновлять debouncedQuery, вызывая лишние
  // пересчёты computed в никуда (утечка).
  onUnmounted(() => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  });

  function getWords(track: Track): string[] {
    const haystacks = [...layoutVariants(track.title), ...layoutVariants(track.artist ?? '')];
    return haystacks.flatMap((h) => h.split(/\s+/)).filter(Boolean);
  }

  function tokenMatchesWord(token: string, word: string, strict: boolean): boolean {
    if (word === token) return true;
    if (strict) return false;
    if (word.startsWith(token)) return true;
    if (word.length >= MIN_REVERSE_PREFIX_LENGTH && token.startsWith(word)) return true;
    if (word.length < MIN_WORD_LENGTH) return false;
    return fuzzyMatch(token, word) >= threshold;
  }

  function trackMatches(track: Track, tokens: string[], strict: boolean): boolean {
    const words = getWords(track);
    if (words.length === 0) return false;
    return tokens.some((token) => {
      if (token.length < MIN_TOKEN_LENGTH) return false;
      return words.some((word) => tokenMatchesWord(token, word, strict));
    });
  }

  function trackScore(track: Track, tokens: string[], strict: boolean): number {
    const words = getWords(track);
    if (words.length === 0) return 0;
    let best = 0;
    for (const token of tokens) {
      if (token.length < MIN_TOKEN_LENGTH) continue;
      for (const word of words) {
        if (word === token) return 1;
        if (strict) continue;
        if (word.startsWith(token)) return 1;
        if (word.length >= MIN_REVERSE_PREFIX_LENGTH && token.startsWith(word)) return 1;
        if (word.length < MIN_WORD_LENGTH) continue;
        const score = fuzzyMatch(token, word);
        if (score > best) best = score;
      }
    }
    return best;
  }

  const result = computed<SearchResult>(() => {
    const q = debouncedQuery.value.trim().toLowerCase();
    if (!q) return { tracks: [], groups: [] };
    const tokens = q.split(/\s+/).filter(Boolean);
    const strict = q.length < STRICT_QUERY_MAX_LENGTH;

    const matched = source.value
      .filter((track) => trackMatches(track, tokens, strict))
      .map((track) => ({ track, score: trackScore(track, tokens, strict) }));

    matched.sort((a, b) => b.score - a.score);
    const tracks = matched.map((m) => m.track);

    const map = new Map<string, Track[]>();
    for (const track of tracks) {
      const artist = track.artist?.trim() || 'Без артиста';
      const list = map.get(artist);
      if (list) list.push(track);
      else map.set(artist, [track]);
    }

    const groups: ArtistGroup[] = Array.from(map, ([artist, tracks]) => ({ artist, tracks }));
    return { tracks, groups };
  });

  const hasQuery = computed(() => debouncedQuery.value.trim().length > 0);
  const hasResults = computed(() => result.value.tracks.length > 0);

  return { query, hasQuery, hasResults, result };
}
