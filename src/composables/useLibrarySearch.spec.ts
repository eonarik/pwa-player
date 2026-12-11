// src/composables/useLibrarySearch.spec.ts

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ref, nextTick, type Ref } from 'vue';
import { withSetup } from '@/test/withSetup';
import { useLibrarySearch } from './useLibrarySearch';
import type { Track } from '@/types/track';
import { newTrackId } from '@/types/ids';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: newTrackId(),
    pluginId: 'local',
    artist: 'Artist',
    title: 'Title',
    albumId: null,
    coverUrl: null,
    sources: [],
    metadataCandidates: [],
    duplicateTrackIds: [],
    raw: null,
    hasId3Tags: true,
    ...overrides,
  };
}

function setup(source: Ref<Track[]>) {
  const { result, unmount } = withSetup(() => useLibrarySearch(source));
  return { search: result, unmount };
}

async function type(search: { query: Ref<string> }, value: string) {
  search.query.value = value;
  await nextTick();
  vi.advanceTimersByTime(200);
  await nextTick();
}

describe('useLibrarySearch', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('строгий режим: короткий запрос не даёт fuzzy-совпадений', async () => {
    const source = ref([makeTrack({ title: 'Sonny', artist: 'Beta' })]);
    const { search, unmount } = setup(source);

    // 'sonn' (4 символа < 5) — строгий режим: fuzzy не применяется,
    // 'sonny' не точное совпадение
    await type(search, 'sonn');
    expect(search.result.value.tracks).toHaveLength(0);

    unmount();
  });

  it('строгий режим: короткий запрос матчит точное слово (раскладка)', async () => {
    const source = ref([makeTrack({ title: 'кино', artist: 'Artist' })]);
    const { search, unmount } = setup(source);

    // 'kino' (4 символа < 5) на ЙЦУКЕН-раскладке должно дать точное совпадение
    await type(search, 'kino');

    expect(search.result.value.tracks).toHaveLength(1);
    expect(search.result.value.tracks[0]?.title).toBe('кино');

    unmount();
  });

  it('строгий режим: короткий запрос матчит транслит', async () => {
    const source = ref([makeTrack({ title: 'Слот', artist: 'Artist' })]);
    const { search, unmount } = setup(source);

    await type(search, 'slot');

    expect(search.result.value.tracks).toHaveLength(1);

    unmount();
  });

  it('строгий режим: короткий запрос не матчит только по префиксу', async () => {
    const source = ref([makeTrack({ title: 'Kino', artist: 'Artist' })]);
    const { search, unmount } = setup(source);

    // 'ki' (2 символа) короче MIN_TOKEN_LENGTH — игнорируется
    await type(search, 'ki');
    expect(search.result.value.tracks).toHaveLength(0);

    // 'kin' (3 символа, < 5) — строгий режим требует точного совпадения,
    // startsWith-ветка отключена
    await type(search, 'kin');
    expect(search.result.value.tracks).toHaveLength(0);

    unmount();
  });

  it('обычный режим: длинный запрос матчит по префиксу и fuzzy', async () => {
    const source = ref([
      makeTrack({ title: 'Nochnye Snaypery', artist: 'Artist' }),
      makeTrack({ title: 'Sonny', artist: 'Beta' }),
    ]);
    const { search, unmount } = setup(source);

    // 'nochn' (5 символов) — startsWith-ветка работает
    await type(search, 'nochn');
    expect(search.result.value.tracks.map((t) => t.title)).toContain('Nochnye Snaypery');

    // fuzzy: 'sonnyx' (6 символов) -> 'sonny' выше порога 0.5
    await type(search, 'sonnyx');
    expect(search.result.value.tracks.map((t) => t.title)).toContain('Sonny');

    unmount();
  });

  it('группирует результаты по артисту', async () => {
    const source = ref([
      makeTrack({ title: 'Nochnye Snaypery', artist: 'Ночные снайперы' }),
      makeTrack({ title: 'Nochnye Glaza', artist: 'Ночные снайперы' }),
      makeTrack({ title: 'Nochnoy Gost', artist: 'Solo' }),
    ]);
    const { search, unmount } = setup(source);

    await type(search, 'nochnye');

    const groups = search.result.value.groups;
    expect(groups).toHaveLength(2);
    const main = groups.find((g) => g.artist === 'Ночные снайперы');
    expect(main?.tracks).toHaveLength(2);

    unmount();
  });
});
