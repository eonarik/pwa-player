// src/services/download/single-track.retry.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track, TrackSource } from '@/types/track';
import type { TrackId } from '@/types/ids';
import type { LocalDirRef, LocalFileRef } from '@/types/localRef';
import type { DownloadTrackOptions, DownloadedTrackInfo, PluginContext } from '@/plugins/types';
import type { ParsedId3, TrackMetadata } from '@/services/metadata/types';
import type { DownloadProgress } from './active-downloads';
import { createActiveDownloads } from './active-downloads';
import { downloadTrackInternal, MAX_DOWNLOAD_ATTEMPTS } from './single-track';
import { DownloadError } from './types';
import { cloudSource, deferred, info, makeTrack, parsedWithArtist, PLUGIN_ID } from './single-track.fixtures';

/**
 * Повторы и отмена облачного пути. Моки-шпионы в vi.hoisted: они создаются до
 * исполнения импортов и опираются только на стёртые типы и литералы.
 */
const h = vi.hoisted(() => ({
  loadPlugin: vi.fn(async (_id: string): Promise<unknown> => ({})),
  createPluginContext: vi.fn((_id: string) => ({}) as unknown as PluginContext),
  updateTrackSources: vi.fn((_id: TrackId, _sources: TrackSource[]) => undefined),
  getPluginDir: vi.fn(
    async (_id: string): Promise<LocalDirRef> => ({ name: 'downloads', token: {}, writable: true }),
  ),
  parse: vi.fn(async (_file: File) => null as ParsedId3 | null),
  applyFromFile: vi.fn((_id: TrackId, _meta: TrackMetadata, _cover: Blob | null) => undefined),
  readFile: vi.fn(async (ref: LocalFileRef) => ({ name: ref.name }) as File),
  downloadTrack: vi.fn(
    async (_c: PluginContext, _t: Track, _s: TrackSource, _o: DownloadTrackOptions): Promise<DownloadedTrackInfo> => ({
      relativePath: 'music/track.mp3',
      size: 1024,
      ref: { name: 'track.mp3', token: {} },
    }),
  ),
  saveCache: vi.fn(async (_c: PluginContext) => undefined),
}));

vi.mock('@/plugins/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/plugins/registry')>();
  return {
    ...actual,
    loadPlugin: h.loadPlugin,
    // реестр в тестах пуст: canDownload задаём явно для плагина фикстур
    pluginCanDownload: (id: string) => id === PLUGIN_ID,
  };
});
vi.mock('@/plugins/context', () => ({ createPluginContext: h.createPluginContext }));
vi.mock('@/stores/library', () => ({
  createLibraryWriter: () => ({ updateTrackSources: h.updateTrackSources }),
}));
vi.mock('./DownloadSpaceService', () => ({ downloadSpaceService: { getPluginDir: h.getPluginDir } }));
vi.mock('@/services/localFiles', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/localFiles')>();
  return {
    ...actual,
    localFiles: () => ({ id: 'fsa' as const, canHandle: () => true, read: h.readFile }),
  };
});
// Скачивание в локальную папку (облачное назначение тестируется в target/transfer).
vi.mock('./target', () => ({
  resolveDownloadTarget: async () => ({ target: { kind: 'local' } }),
}));
vi.mock('../metadata/MetadataWorkerService', () => ({ metadataWorkerService: { parse: h.parse } }));
vi.mock('../metadata/MetadataService', () => ({ metadataService: { applyFromFile: h.applyFromFile } }));

function download(track: Track, signal: AbortSignal | null = null, retryDelayMs = 0) {
  const active = createActiveDownloads();
  return { active, promise: downloadTrackInternal(track, signal, { active, retryDelayMs }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.loadPlugin.mockResolvedValue({
    id: PLUGIN_ID,
    canDownload: true,
    downloadTrack: h.downloadTrack,
    saveCache: h.saveCache,
  });
  h.downloadTrack.mockImplementation(async () => info());
  h.parse.mockResolvedValue(parsedWithArtist());
});

describe('повторы', () => {
  it('первая попытка упала, вторая успешна', async () => {
    h.downloadTrack.mockRejectedValueOnce(new Error('temporary'));

    await expect(download(makeTrack(cloudSource())).promise).resolves.toBeUndefined();
    expect(h.downloadTrack).toHaveBeenCalledTimes(2);
  });

  it('после неудачной попытки прогресс обнуляется', async () => {
    const track = makeTrack(cloudSource());
    const active = createActiveDownloads();
    const seen: Array<DownloadProgress | null> = [];
    let attempts = 0;

    h.downloadTrack.mockImplementation(async (_c, t, _s, options) => {
      attempts++;
      seen.push(active.progressOf(t.id));
      options.onProgress?.(400, 1000);
      if (attempts === 1) {
        throw new Error('temporary');
      }
      return info();
    });

    await downloadTrackInternal(track, null, { active, retryDelayMs: 0 });

    // Первая попытка: 0/0. Вторая: снова 0/0, хотя до ошибки было 400/1000.
    expect(seen).toEqual([
      { written: 0, total: 0 },
      { written: 0, total: 0 },
    ]);
  });

  it('исчерпание попыток бросает последнюю ошибку', async () => {
    h.downloadTrack.mockRejectedValue(new Error('always down'));

    await expect(download(makeTrack(cloudSource())).promise).rejects.toThrow('always down');
    expect(h.downloadTrack).toHaveBeenCalledTimes(MAX_DOWNLOAD_ATTEMPTS);
  });

  it('404 не повторяется', async () => {
    h.downloadTrack.mockRejectedValue(new DownloadError(404, 'not found'));

    await expect(download(makeTrack(cloudSource())).promise).rejects.toThrow('not found');
    expect(h.downloadTrack).toHaveBeenCalledTimes(1);
  });

  it('410 не повторяется', async () => {
    h.downloadTrack.mockRejectedValue(new DownloadError(410, 'gone'));

    await expect(download(makeTrack(cloudSource())).promise).rejects.toThrow('gone');
    expect(h.downloadTrack).toHaveBeenCalledTimes(1);
  });

  it('5xx повторяется', async () => {
    h.downloadTrack.mockRejectedValue(new DownloadError(503, 'unavailable'));

    await expect(download(makeTrack(cloudSource())).promise).rejects.toThrow('unavailable');
    expect(h.downloadTrack).toHaveBeenCalledTimes(MAX_DOWNLOAD_ATTEMPTS);
  });

  it('AbortError из плагина не порождает повторов', async () => {
    h.downloadTrack.mockRejectedValue(new DOMException('Aborted', 'AbortError'));

    await expect(download(makeTrack(cloudSource())).promise).rejects.toThrow('Aborted');
    expect(h.downloadTrack).toHaveBeenCalledTimes(1);
  });
});

describe('отмена', () => {
  it('внешняя отмена во время загрузки пробрасывается в сигнал плагина', async () => {
    const controller = new AbortController();
    const started = deferred();
    let sawAbort = false;

    h.downloadTrack.mockImplementation((_c, _t, _s, options) => {
      started.resolve();
      return new Promise<DownloadedTrackInfo>((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => {
          sawAbort = true;
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });

    const { promise } = download(makeTrack(cloudSource()), controller.signal);
    await started.promise;
    controller.abort();

    await expect(promise).rejects.toThrow('Aborted');
    expect(sawAbort).toBe(true);
  });

  it('отмена во время паузы перед повтором обрывает повторы', async () => {
    const controller = new AbortController();
    let attempts = 0;

    h.downloadTrack.mockImplementation(async () => {
      attempts++;
      setTimeout(() => controller.abort(), 0);
      throw new Error('temporary');
    });

    const { promise } = download(makeTrack(cloudSource()), controller.signal, 50);

    await expect(promise).rejects.toThrow('Aborted');
    expect(attempts).toBe(1);
  });

  it('после отмены загрузка снята с учёта', async () => {
    const track = makeTrack(cloudSource());
    const controller = new AbortController();
    const active = createActiveDownloads();

    h.downloadTrack.mockImplementation(async () => {
      controller.abort();
      throw new DOMException('Aborted', 'AbortError');
    });

    await expect(downloadTrackInternal(track, controller.signal, { active, retryDelayMs: 0 })).rejects.toThrow(
      'Aborted',
    );
    expect(active.has(track.id)).toBe(false);
  });
});
