// src/services/streamSearch/match.ts

import type { SearchCandidate } from '@/plugins/types';
import type { Track } from '@/types/track';
import type { SearchStreamsResult } from '@/plugins/searchStreams';
import { pluginIdFromSource } from '@/plugins/registry';
import { normalizeMatchString } from '@/services/playlists/PlaylistMatcher';
import { fuzzyMatch } from '@/utils/fuzzyMatch';

export interface TrackMatch {
  track: Track;
  candidate: SearchCandidate;
  /** 0..1 — итоговое сходство artist + title. */
  similarity: number;
}

export interface MatchOptions {
  /** Минимальное сходство (uiSettings.searchThreshold). */
  threshold: number;
  /** Учитывать duration: кандидат не должен отличаться больше чем на 10 сек. */
  checkDuration?: boolean;
}

/** Сходство пары (artist, title). Худшее из двух строк решает. */
export function trackSimilarity(track: Track, candidate: SearchCandidate): number {
  const artist = fuzzyMatch(normalizeMatchString(track.artist), normalizeMatchString(candidate.artist));
  const title = fuzzyMatch(normalizeMatchString(track.title), normalizeMatchString(candidate.title));
  return Math.min(artist, title);
}

const DURATION_TOLERANCE_MS = 10_000;

function durationOk(track: Track, candidate: SearchCandidate): boolean {
  if (!track.duration || !candidate.durationMs) return true;
  return Math.abs(track.duration * 1000 - candidate.durationMs) <= DURATION_TOLERANCE_MS;
}

/**
 * Лучший кандидат для каждого трека среди результатов поиска.
 *
 * Возвращает матчи не ниже порога, по одному на трек. Треки без подходящего
 * кандидата в результат не попадают.
 */
export function matchTracks(
  tracks: Track[],
  results: SearchStreamsResult[],
  options: MatchOptions,
): TrackMatch[] {
  const candidates = results.flatMap((r) => r.candidates);
  if (candidates.length === 0) return [];

  const matches: TrackMatch[] = [];

  for (const track of tracks) {
    let best: TrackMatch | null = null;

    for (const candidate of candidates) {
      if (options.checkDuration && !durationOk(track, candidate)) continue;
      const similarity = trackSimilarity(track, candidate);
      if (similarity < options.threshold) continue;
      if (!best || similarity > best.similarity) {
        best = { track, candidate, similarity };
      }
    }

    if (best) matches.push(best);
  }

  return matches;
}

/** Группа: один трек и лучший кандидат от каждого плагина, где он найден. */
export interface TrackMatchGroup {
  track: Track;
  /** По одному кандидату на плагин, по убыванию сходства. */
  candidates: TrackMatch[];
}

/** Лучший кандидат на трек в каждом плагине отдельно (для мультивыбора). */
export function matchTracksPerPlugin(
  tracks: Track[],
  results: SearchStreamsResult[],
  options: MatchOptions,
): TrackMatchGroup[] {
  const byPlugin = new Map<string, SearchCandidate[]>();
  for (const r of results) {
    const list = byPlugin.get(r.pluginId);
    if (list) list.push(...r.candidates);
    else byPlugin.set(r.pluginId, [...r.candidates]);
  }
  if (byPlugin.size === 0) return [];

  const groups: TrackMatchGroup[] = [];
  for (const track of tracks) {
    const candidates: TrackMatch[] = [];
    for (const [, pluginCandidates] of byPlugin) {
      let best: TrackMatch | null = null;
      for (const candidate of pluginCandidates) {
        if (options.checkDuration && !durationOk(track, candidate)) continue;
        const similarity = trackSimilarity(track, candidate);
        if (similarity < options.threshold) continue;
        if (!best || similarity > best.similarity) {
          best = { track, candidate, similarity };
        }
      }
      if (best) candidates.push(best);
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => b.similarity - a.similarity);
      groups.push({ track, candidates });
    }
  }
  return groups;
}

/**
 * Порог «точного» совпадения: всё, что UI показывает как 100%.
 * Только такие совпадения помечаются выбранными по умолчанию.
 */
export const EXACT_SIMILARITY = 0.995;

export function isExactMatch(match: TrackMatch): boolean {
  return match.similarity >= EXACT_SIMILARITY;
}

/** Ненадёжные совпадения выше: пользователь сначала проверяет рискованные строки. */
export function sortByConfidence(matches: TrackMatch[]): TrackMatch[] {
  return [...matches].sort((a, b) => a.similarity - b.similarity);
}

/**
 * Треки, которым нужен поиск: у трека отсутствует streaming-source хотя бы
 * одного из выбранных плагинов. Такие треки ищем; трек со всеми уже
 * подключёнными стримингами пропускаем.
 */
export function filterTracksNeedingStreams(tracks: Track[], pluginIds: string[]): Track[] {
  if (pluginIds.length === 0) return [];
  const allowed = new Set(pluginIds);
  return tracks.filter((t) => {
    const present = new Set(
      t.sources.filter((s) => s.kind === 'streaming').map((s) => pluginIdFromSource(s.pluginId)),
    );
    return ![...allowed].every((id) => present.has(id));
  });
}
