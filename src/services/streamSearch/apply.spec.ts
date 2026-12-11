// src/services/streamSearch/apply.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newTrackId } from '@/types/ids';
import type { Track } from '@/types/track';
import type { TrackMatch } from './match';
import { applyMatches } from './apply';

const h = vi.hoisted(() => ({
  updateManual: vi.fn((_trackId: string, _patch: unknown) => undefined),
  invokeApplyCandidate: vi.fn(async (_provider: string, _trackId: string, _ext: Record<string, unknown>) => undefined),
}));

vi.mock('@/services/metadata/MetadataService', () => ({
  metadataService: { updateManual: h.updateManual, invokeApplyCandidate: h.invokeApplyCandidate },
}));

function makeTrack(title: string): Track {
  return {
    id: newTrackId(),
    pluginId: 'yandex-disk',
    artist: 'Artist',
    title,
    albumId: null,
    coverUrl: null,
    sources: [],
    metadataCandidates: [],
    duplicateTrackIds: [],
    raw: null,
    hasId3Tags: false,
  };
}

function match(track: Track): TrackMatch {
  return {
    track,
    similarity: 0.95,
    candidate: { pluginId: 'zvuk', trackId: `id-${track.title}`, artist: 'Artist', title: track.title },
  };
}

beforeEach(() => {
  h.updateManual.mockReset();
  h.updateManual.mockResolvedValue(undefined);
  h.invokeApplyCandidate.mockReset();
  h.invokeApplyCandidate.mockResolvedValue(undefined);
});

describe('applyMatches', () => {
  it('метаданные и источник разделяются', async () => {
    await applyMatches([match(makeTrack('a'))], { applyMetadata: true, useAsSource: false });
    expect(h.updateManual).toHaveBeenCalledTimes(1);
    expect(h.invokeApplyCandidate).not.toHaveBeenCalled();

    h.updateManual.mockClear();
    await applyMatches([match(makeTrack('b'))], { applyMetadata: false, useAsSource: true });
    expect(h.updateManual).not.toHaveBeenCalled();
    expect(h.invokeApplyCandidate).toHaveBeenCalledTimes(1);
    expect(h.invokeApplyCandidate.mock.calls[0]?.[0]).toBe('zvuk');
  });

  it('без выбранных действий ничего не делает', async () => {
    const result = await applyMatches([match(makeTrack('a'))], { applyMetadata: false, useAsSource: false });

    expect(result).toMatchObject({ applied: 0, sources: 0, skipped: 0 });
    expect(h.updateManual).not.toHaveBeenCalled();
  });

  it('только метаданные: кандидат записан в patch', async () => {
    const result = await applyMatches([match(makeTrack('a')), match(makeTrack('b'))], {
      applyMetadata: true,
      useAsSource: false,
    });

    expect(result).toMatchObject({ applied: 2, skipped: 0 });
    expect(h.updateManual.mock.calls[0]?.[1]).toMatchObject({ artist: 'Artist', title: 'a' });
  });

  it('ошибка одного трека не прерывает пакет', async () => {
    h.updateManual.mockImplementationOnce(() => {
      throw new Error('boom');
    });

    const result = await applyMatches([match(makeTrack('bad')), match(makeTrack('good'))], {
      applyMetadata: true,
      useAsSource: false,
    });

    expect(result.applied).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.trackTitle).toBe('bad');
  });

  it('AbortError пробрасывается наружу', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      applyMatches([match(makeTrack('a'))], { applyMetadata: true, useAsSource: false, signal: controller.signal }),
    ).rejects.toThrow(/abort/i);
  });
});
