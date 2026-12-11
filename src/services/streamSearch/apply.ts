// src/services/streamSearch/apply.ts

import { metadataService } from '@/services/metadata/MetadataService';
import type { ManualPatch } from '@/services/metadata/MetadataService/types';
import type { TrackMatch } from './match';
import { logger } from '@/utils/logger';

export interface ApplyMatchesOptions {
  /** Применить artist/title/album/cover из кандидата. */
  applyMetadata: boolean;
  /** Добавить источник стриминга (source воспроизведения) провайдера. */
  useAsSource: boolean;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

export interface ApplyMatchesResult {
  applied: number;
  sources: number;
  skipped: number;
  errors: Array<{ trackTitle: string; message: string }>;
}

/** Кандидат поиска → patch для updateManual. */
export function toManualPatch(match: TrackMatch): ManualPatch {
  const c = match.candidate;
  return {
    artist: c.artist,
    title: c.title,
    album: c.album ?? '',
    coverUrl: c.coverUrl ?? undefined,
  };
}

/** extMetadata для plugin.applyCandidate (добавление streaming-source). */
export function toCandidateExtMetadata(match: TrackMatch): Record<string, unknown> {
  return { trackId: match.candidate.trackId };
}

/**
 * Применяет найденные совпадения: метаданные и источник воспроизведения.
 * Ошибка одного трека не прерывает пакет.
 */
export async function applyMatches(
  matches: TrackMatch[],
  options: ApplyMatchesOptions,
): Promise<ApplyMatchesResult> {
  const result: ApplyMatchesResult = { applied: 0, sources: 0, skipped: 0, errors: [] };

  let done = 0;
  for (const match of matches) {
    options.signal?.throwIfAborted();

    try {
      if (options.applyMetadata) {
        metadataService.updateManual(match.track.id, toManualPatch(match));
        result.applied++;
      }

      if (options.useAsSource) {
        await metadataService.invokeApplyCandidate(
          match.candidate.pluginId,
          match.track.id,
          toCandidateExtMetadata(match),
        );
        result.sources++;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      logger.warn(`[stream-search] apply failed for "${match.track.title}"`, err);
      result.errors.push({
        trackTitle: match.track.title,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      done++;
      options.onProgress?.(done, matches.length);
    }
  }

  return result;
}
