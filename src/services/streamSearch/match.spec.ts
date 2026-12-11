// src/services/streamSearch/match.spec.ts

import { describe, expect, it } from 'vitest';
import { matchTracks, trackSimilarity, filterTracksNeedingStreams, sortByConfidence, isExactMatch, matchTracksPerPlugin, EXACT_SIMILARITY, type TrackMatch, type TrackMatchGroup } from './match';
import type { SearchCandidate } from '@/plugins/types';
import { newTrackId, newTrackSourceId } from '@/types/ids';
import type { Track, StreamingTrackSource } from '@/types/track';

function makeTrack(artist: string, title: string, durationMs?: number): Track {
  return {
    id: newTrackId(),
    pluginId: 'yandex-disk',
    artist,
    title,
    albumId: null,
    coverUrl: null,
    sources: [],
    metadataCandidates: [],
    duplicateTrackIds: [],
    raw: null,
    hasId3Tags: false,
    duration: durationMs ? durationMs / 1000 : undefined,
  };
}

const candidate = (artist: string, title: string, durationMs?: number): SearchCandidate => ({
  pluginId: 'zvuk',
  trackId: 't1',
  artist,
  title,
  durationMs,
  coverUrl: null,
});

function streamingSource(pluginId: string): StreamingTrackSource {
  return { id: newTrackSourceId(), pluginId, priority: 10, kind: 'streaming', url: 'https://example.com/a.mp3' };
}

describe('trackSimilarity', () => {
  it('возвращает 1 при точном совпадении', () => {
    expect(trackSimilarity(makeTrack('A', 'B'), candidate('A', 'B'))).toBe(1);
  });

  it('худшая строка определяет сходство', () => {
    const res = trackSimilarity(makeTrack('Art', 'Title'), candidate('Artist', 'Title'));
    expect(res).toBeGreaterThan(0);
    expect(res).toBeLessThan(1);
  });
});

describe('matchTracks', () => {
  it('выбирает наиболее похожего кандидата', () => {
    const track = makeTrack('Artist', 'Song');
    const results = [
      {
        pluginId: 'zvuk',
        pluginName: 'Звук',
        candidates: [candidate('Art', 'Song'), candidate('Artist', 'Song')],
      },
    ];

    const matches = matchTracks([track], results, { threshold: 0.5, checkDuration: false });

    expect(matches.length).toBe(1);
    expect(matches[0]?.candidate.artist).toBe('Artist');
    expect(matches[0]?.similarity).toBe(1);
  });

  it('отсекает ниже порога', () => {
    const track = makeTrack('Artist', 'Song');
    const results = [
      {
        pluginId: 'zvuk',
        pluginName: 'Звук',
        candidates: [candidate('X', 'Y')],
      },
    ];

    const matches = matchTracks([track], results, { threshold: 0.5 });

    expect(matches).toEqual([]);
  });

  it('учитывает duration: кандидат >10 сек отличается — отсекается', () => {
    const track = makeTrack('Artist', 'Song', 200_000); // 200 сек
    const results = [
      {
        pluginId: 'zvuk',
        pluginName: 'Звук',
        candidates: [candidate('Artist', 'Song', 400_000)], // 400 сек
      },
    ];

    const withDuration = matchTracks([track], results, { threshold: 0.99, checkDuration: true });
    expect(withDuration).toEqual([]);

    const withoutDuration = matchTracks([track], results, { threshold: 0.99, checkDuration: false });
    expect(withoutDuration.length).toBe(1);
  });

  it('без duration-полей пропускает проверку', () => {
    const track = makeTrack('Artist', 'Song');
    const results = [
      { pluginId: 'zvuk', pluginName: 'Звук', candidates: [candidate('Artist', 'Song')] },
    ];

    const matches = matchTracks([track], results, { threshold: 0.99, checkDuration: true });

    expect(matches.length).toBe(1);
  });

  it('пустые результаты возвращают пустой массив', () => {
    const matches = matchTracks([makeTrack('A', 'B')], [], { threshold: 0.5 });

    expect(matches).toEqual([]);
  });
});

describe('filterTracksNeedingStreams', () => {
  it('оставляет трек, у которого нет выбранного стриминга', () => {
    const track = makeTrack('A', 'B');
    const result = filterTracksNeedingStreams([track], ['zvuk']);
    expect(result).toEqual([track]);
  });

  it('пропускает трек, у которого уже есть все выбранные стриминги', () => {
    const track = makeTrack('A', 'B');
    track.sources = [streamingSource('zvuk')];
    const result = filterTracksNeedingStreams([track], ['zvuk']);
    expect(result).toEqual([]);
  });

  it('оставляет трек, если есть только часть выбранных стримингов', () => {
    const track = makeTrack('A', 'B');
    track.sources = [streamingSource('zvuk')];
    const result = filterTracksNeedingStreams([track], ['zvuk', 'youtube-music']);
    expect(result).toEqual([track]);
  });

  it('пустой список плагинов возвращает пустой массив', () => {
    const result = filterTracksNeedingStreams([makeTrack('A', 'B')], []);
    expect(result).toEqual([]);
  });
});

describe('isExactMatch / sortByConfidence', () => {
  const exact = (similarity: number): TrackMatch => ({
    track: makeTrack('A', 'B'),
    candidate: candidate('A', 'B'),
    similarity,
  });

  it('EXACT_SIMILARITY — граница отображения 100%', () => {
    expect(EXACT_SIMILARITY).toBeGreaterThan(0);
    expect(EXACT_SIMILARITY).toBeLessThan(1);
  });

  it('isExactMatch: 1.0 и выше границы — точное совпадение', () => {
    expect(isExactMatch(exact(1))).toBe(true);
    expect(isExactMatch(exact(0.995))).toBe(true);
  });

  it('isExactMatch: ниже границы — не точное совпадение', () => {
    expect(isExactMatch(exact(0.994))).toBe(false);
    expect(isExactMatch(exact(0))).toBe(false);
  });

  it('sortByConfidence: ненадёжные совпадения сверху', () => {
    const tracks = [exact(1), exact(0.5), exact(0.9), exact(0)];
    const sorted = sortByConfidence(tracks);

    expect(sorted.map((m) => m.similarity)).toEqual([0, 0.5, 0.9, 1]);
    expect(tracks.map((m) => m.similarity)).toEqual([1, 0.5, 0.9, 0]); // исходный массив не меняется
  });
});

describe('matchTracksPerPlugin', () => {
  function candidateFrom(pluginId: string, artist: string, title: string): SearchCandidate {
    return { pluginId, trackId: `${pluginId}-${title}`, artist, title, coverUrl: null };
  }

  it('по одному лучшему кандидату на плагин, по убыванию сходства', () => {
    const track = makeTrack('Artist', 'Song');
    const results = [
      {
        pluginId: 'zvuk',
        pluginName: 'Звук',
        candidates: [candidateFrom('zvuk', 'Art', 'Song'), candidateFrom('zvuk', 'Artist', 'Song')],
      },
      {
        pluginId: 'youtube-music',
        pluginName: 'YouTube Music',
        candidates: [candidateFrom('youtube-music', 'Artist', 'Song')],
      },
    ];

    const groups = matchTracksPerPlugin([track], results, { threshold: 0.5, checkDuration: false });

    expect(groups).toHaveLength(1);
    const group = groups[0] as TrackMatchGroup;
    expect(group.candidates.map((c) => c.candidate.pluginId)).toEqual(['zvuk', 'youtube-music']);
    expect(group.candidates[0]?.similarity).toBeGreaterThanOrEqual(group.candidates[1]?.similarity ?? 0);
  });

  it('плагин без кандидата выше порога не попадает в группу', () => {
    const track = makeTrack('Artist', 'Song');
    const results = [
      { pluginId: 'zvuk', pluginName: 'Звук', candidates: [candidateFrom('zvuk', 'Artist', 'Song')] },
      { pluginId: 'radio', pluginName: 'Радио', candidates: [candidateFrom('radio', 'X', 'Y')] },
    ];

    const groups = matchTracksPerPlugin([track], results, { threshold: 0.5 });

    expect(groups[0]?.candidates).toHaveLength(1);
    expect(groups[0]?.candidates[0]?.candidate.pluginId).toBe('zvuk');
  });

  it('трек без кандидатов вообще не образует группу', () => {
    const track = makeTrack('Artist', 'Song');
    const results = [
      { pluginId: 'zvuk', pluginName: 'Звук', candidates: [candidateFrom('zvuk', 'X', 'Y')] },
    ];

    const groups = matchTracksPerPlugin([track], results, { threshold: 0.9 });

    expect(groups).toEqual([]);
  });
});
