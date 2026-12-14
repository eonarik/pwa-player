// src/services/download/single-track.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalTrackSource, Track, TrackSource } from '@/types/track';
import type { TrackId } from '@/types/ids';
import type { LocalDirRef, LocalFileRef } from '@/types/localRef';
import type { DownloadTrackOptions, DownloadedTrackInfo, PluginContext } from '@/plugins/types';
import type { ParsedId3, TrackMetadata } from '@/services/metadata/types';
import type { DownloadProgress } from './active-downloads';
import { createActiveDownloads } from './active-downloads';
import { downloadTrackInternal } from './single-track';
import {
	cloudSource,
	info,
	localSource,
	makeTrack,
	parsedWithArtist,
	PLUGIN_ID,
	streamingSource,
} from './single-track.fixtures';

/**
 * Облачный путь скачивания и сохранение без облачного файла. Шпионы создаются
 * в vi.hoisted (до исполнения импортов), поэтому опираются только на стёртые
 * типы и литералы. Типизация сигнатур даёт проверенные `mock.calls` без кастов.
 * Повторы и отмена — в `single-track.retry.spec.ts`.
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
// Скачивание в локальную папку (облачное назначение тестируется отдельно в target/transfer).
vi.mock('./target', () => ({
  resolveDownloadTarget: async () => ({ target: { kind: 'local' } }),
}));
vi.mock('../metadata/MetadataWorkerService', () => ({ metadataWorkerService: { parse: h.parse } }));
vi.mock('../metadata/MetadataService', () => ({ metadataService: { applyFromFile: h.applyFromFile } }));

function download(track: Track, signal: AbortSignal | null = null, retryDelayMs = 0) {
  const active = createActiveDownloads();
  return { active, promise: downloadTrackInternal(track, signal, { active, retryDelayMs }) };
}

const writtenSources = (): TrackSource[] => h.updateTrackSources.mock.calls[0]?.[1] ?? [];

const asLocal = (sources: TrackSource[]): LocalTrackSource | undefined =>
  sources.find((s): s is LocalTrackSource => s.kind === 'local');

beforeEach(() => {
  vi.clearAllMocks();
  // Базовые реализации задаются явно каждый раз: mockImplementation перекрывает
  // то, что могло остаться из предыдущего теста.
  h.loadPlugin.mockResolvedValue({
    id: PLUGIN_ID,
    canDownload: true,
    downloadTrack: h.downloadTrack,
    saveCache: h.saveCache,
  });
  h.downloadTrack.mockImplementation(async () => info());
  h.parse.mockResolvedValue(parsedWithArtist());
});

describe('предусловия', () => {
  it('уже скачанный трек пропускается без обращения к плагину', async () => {
    const track = makeTrack(localSource());

    await download(track).promise;

    expect(h.loadPlugin).not.toHaveBeenCalled();
    expect(h.downloadTrack).not.toHaveBeenCalled();
  });

  it('стрим без скачиваемого cloud-источника — ошибка, плагин не грузится', async () => {
    const track = makeTrack(streamingSource());

    await expect(download(track).promise).rejects.toThrow(/не имеет скачиваемого источника/);

    expect(h.loadPlugin).not.toHaveBeenCalled();
    expect(h.downloadTrack).not.toHaveBeenCalled();
  });

  it('плагин без canDownload — ошибка, скачивание не начинается', async () => {
    h.loadPlugin.mockResolvedValue({ id: PLUGIN_ID, canDownload: false });

    await expect(download(makeTrack(cloudSource())).promise).rejects.toThrow(/does not support download/);
    expect(h.downloadTrack).not.toHaveBeenCalled();
  });

  it('id источника усекается до id плагина', async () => {
    await download(makeTrack(cloudSource())).promise;

    expect(h.loadPlugin).toHaveBeenCalledWith(PLUGIN_ID);
    expect(h.createPluginContext).toHaveBeenCalledWith(PLUGIN_ID);
  });

  it('внешний сигнал уже отменён — плагин не вызывается', async () => {
    const controller = new AbortController();
    controller.abort();
    const track = makeTrack(cloudSource());
    const { active, promise } = download(track, controller.signal);

    await expect(promise).rejects.toThrow('Aborted');
    expect(h.downloadTrack).not.toHaveBeenCalled();
    expect(active.has(track.id)).toBe(false);
  });
});

describe('успешное скачивание', () => {
  it('во время загрузки трек учтён, после — снят с учёта', async () => {
    const track = makeTrack(cloudSource());
    const active = createActiveDownloads();
    let during: boolean | null = null;

    h.downloadTrack.mockImplementation(async (_c, t, _s, options) => {
      during = active.has(t.id);
      options.onProgress?.(300, 1000);
      return info();
    });

    await downloadTrackInternal(track, null, { active, retryDelayMs: 0 });

    expect(during).toBe(true);
    expect(active.has(track.id)).toBe(false);
  });

  it('прогресс плагина виден в реестре активных загрузок', async () => {
    const track = makeTrack(cloudSource());
    const active = createActiveDownloads();
    let observed: DownloadProgress | null = null;

    h.downloadTrack.mockImplementation(async (_c, t, _s, options) => {
      options.onProgress?.(300, 1000);
      observed = active.progressOf(t.id);
      return info();
    });

    await downloadTrackInternal(track, null, { active, retryDelayMs: 0 });

    expect(observed).toEqual({ written: 300, total: 1000 });
  });

  it('локальный источник добавлен, порядок источников по priority', async () => {
    const cloud = cloudSource();
    const track = makeTrack(cloud, streamingSource());

    await download(track).promise;

    expect(h.updateTrackSources).toHaveBeenCalledTimes(1);
    expect(h.updateTrackSources.mock.calls[0]?.[0]).toBe(track.id);

    const sources = writtenSources();
    expect(sources.map((s) => s.kind)).toEqual(['streaming', 'local', 'cloud']);
    expect(asLocal(sources)).toMatchObject({ priority: 10, pluginId: PLUGIN_ID, folderId: cloud.folderId });
  });

  it('уже скачанный (local + cloud) пропускается, источники не переписываются', async () => {
    await download(makeTrack(localSource(), cloudSource())).promise;

    expect(h.updateTrackSources).not.toHaveBeenCalled();
  });

  it('парсит теги и применяет их, когда локального источника не было', async () => {
    const track = makeTrack(cloudSource());

    await download(track).promise;

    expect(h.applyFromFile).toHaveBeenCalledWith(track.id, expect.objectContaining({ artist: 'Artist' }), null);
  });

  it('не парсит теги, если первым уже стоит локальный источник', async () => {
    await download(makeTrack(localSource(), cloudSource())).promise;

    expect(h.parse).not.toHaveBeenCalled();
    expect(h.applyFromFile).not.toHaveBeenCalled();
  });

  it('пустой artist из тегов — метаданные не применяются', async () => {
    h.parse.mockResolvedValue({
      metadata: { artist: '', title: 'T', album: '', hasId3Tags: false },
      coverBlob: null,
    });

    await download(makeTrack(cloudSource())).promise;

    expect(h.applyFromFile).not.toHaveBeenCalled();
  });

  it('сбой разбора тегов не срывает загрузку', async () => {
    h.parse.mockRejectedValue(new Error('broken file'));
    const track = makeTrack(cloudSource());

    await expect(download(track).promise).resolves.toBeUndefined();
    expect(h.updateTrackSources).toHaveBeenCalledTimes(1);
  });

  it('обложка из ID3 передаётся в applyFromFile', async () => {
    const blob = new Blob(['img']);
    h.parse.mockResolvedValue({ metadata: parsedWithArtist().metadata, coverBlob: blob });
    const track = makeTrack(cloudSource());

    await download(track).promise;

    expect(h.applyFromFile).toHaveBeenCalledWith(track.id, expect.anything(), blob);
  });

  it('сохраняет кеш плагина', async () => {
    await download(makeTrack(cloudSource())).promise;

    expect(h.saveCache).toHaveBeenCalledTimes(1);
  });

  it('без saveCache у плагина загрузка проходит', async () => {
    h.loadPlugin.mockResolvedValue({ id: PLUGIN_ID, canDownload: true, downloadTrack: h.downloadTrack });

    await expect(download(makeTrack(cloudSource())).promise).resolves.toBeUndefined();
  });
});



