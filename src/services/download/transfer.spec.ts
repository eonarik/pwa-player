// src/services/download/transfer.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newFolderId, newTrackId, newTrackSourceId } from '@/types/ids';
import type { CloudTrackSource, Track, TrackSource } from '@/types/track';
import { UploadConflictError } from '@/shared/upload';
import {
  attachCloudSource,
  baseFileName,
  pickTransferSource,
  transferTrackToCloud,
  withSuffix,
} from './transfer';
import type { DownloadTarget } from './target';

const h = vi.hoisted(() => ({
  loadPlugin: vi.fn(async (_id: string): Promise<unknown> => ({})),
  uploadFile: vi.fn(
    async (_ctx: unknown, _parent: string, _name: string, _blob: Blob, _opts?: { overwrite?: boolean }) => ({
      path: '/music/track.mp3',
    }),
  ),
  updateTrackSources: vi.fn((_id: string, _sources: TrackSource[]) => undefined),
  resolveConflict: vi.fn(async (_fileName: string, _folderName: string) => 'cancel' as 'overwrite' | 'rename' | 'cancel'),
}));

vi.mock('@/plugins/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/plugins/registry')>();
  return { ...actual, loadPlugin: h.loadPlugin };
});
vi.mock('@/plugins/context', () => ({ createPluginContext: () => ({}) }));
vi.mock('@/stores/library', () => ({
  createLibraryWriter: () => ({ updateTrackSources: h.updateTrackSources }),
}));
vi.mock('./uploadConflict', () => ({ uploadConflictService: { resolve: h.resolveConflict } }));

function cloudTarget(): Extract<DownloadTarget, { kind: 'cloud' }> {
  return {
    kind: 'cloud',
    pluginId: 'yandex-disk',
    folderId: newFolderId(),
    parentPath: '/music',
    folderName: 'Music',
  };
}

function cloudSource(remotePath = '/music/track.mp3'): CloudTrackSource {
  return {
    id: newTrackSourceId(),
    pluginId: 'yandex-disk',
    priority: 20,
    kind: 'cloud',
    remotePath,
    folderId: newFolderId(),
  };
}

function makeTrack(sources: TrackSource[], artist = 'Artist', title = 'Song'): Track {
  return {
    id: newTrackId(),
    pluginId: 'yandex-disk',
    artist,
    title,
    albumId: null,
    coverUrl: null,
    sources,
    metadataCandidates: [],
    duplicateTrackIds: [],
    raw: null,
    hasId3Tags: false,
  };
}

const blob = (): Blob => new Blob(['x']);

beforeEach(() => {
  h.uploadFile.mockReset();
  h.uploadFile.mockResolvedValue({ path: '/music/track.mp3' });
  h.updateTrackSources.mockClear();
  h.resolveConflict.mockReset();
  h.loadPlugin.mockReset();
  h.loadPlugin.mockResolvedValue({ uploadFile: h.uploadFile });
});

describe('baseFileName / withSuffix', () => {
  it('санитизирует запрещённые символы и пустые поля', () => {
    expect(baseFileName({ artist: 'A/B', title: 'C:D' })).toBe('AB - CD.mp3');
    expect(baseFileName({ artist: '', title: '' })).toBe('Unknown - Track.mp3');
  });

  it('добавляет суффикс перед расширением', () => {
    expect(withSuffix('song.mp3', 1)).toBe('song.mp3');
    expect(withSuffix('song.mp3', 2)).toBe('song-2.mp3');
    expect(withSuffix('song', 3)).toBe('song-3');
  });
});

describe('pickTransferSource', () => {
  it('предпочитает cloud, затем local; streaming не переносится', () => {
    const streaming: TrackSource = {
      id: newTrackSourceId(),
      pluginId: 'zvuk',
      priority: 30,
      kind: 'streaming',
      url: 'https://zvuk/stream',
    };
    const local: TrackSource = {
      id: newTrackSourceId(),
      pluginId: 'yandex-disk',
      priority: 10,
      kind: 'local',
      handle: { name: 'track.mp3' } as FileSystemFileHandle,
      folderId: newFolderId(),
    };
    const cloud = cloudSource();

    expect(pickTransferSource(makeTrack([streaming, local, cloud]))).toBe(cloud);
    expect(pickTransferSource(makeTrack([streaming, local]))).toBe(local);
    expect(pickTransferSource(makeTrack([streaming]))).toBeNull();
    expect(pickTransferSource(makeTrack([]))).toBeNull();
  });
});

describe('attachCloudSource', () => {
  it('no-op при повторе того же remotePath', () => {
    const track = makeTrack([cloudSource('/music/track.mp3')]);

    attachCloudSource(track, cloudSource('/music/track.mp3'));

    expect(h.updateTrackSources).not.toHaveBeenCalled();
  });

  it('добавляет источник и сортирует по priority', () => {
    const existing = cloudSource('/music/other.mp3');
    existing.priority = 30;
    const track = makeTrack([existing]);
    const added = cloudSource('/music/track.mp3');
    added.priority = 10;

    attachCloudSource(track, added);

    expect(h.updateTrackSources).toHaveBeenCalledTimes(1);
    const sources = h.updateTrackSources.mock.calls[0]?.[1] ?? [];
    expect(sources.map((s) => s.priority)).toEqual([10, 30]);
  });
});

describe('transferTrackToCloud', () => {
  it('успешная загрузка возвращает path и cloud-source назначения', async () => {
    const track = makeTrack([]);
    const target = cloudTarget();

    const result = await transferTrackToCloud(track, target, { blob: blob() });

    expect(result?.path).toBe('/music/track.mp3');
    expect(result?.source).toMatchObject({ kind: 'cloud', pluginId: 'yandex-disk', folderId: target.folderId });
  });

  it('409 + rename: повторяет загрузку с суффиксом -2', async () => {
    const track = makeTrack([]);
    h.uploadFile
      .mockRejectedValueOnce(new UploadConflictError('Artist - Song.mp3'))
      .mockResolvedValueOnce({ path: '/music/Artist - Song-2.mp3' });
    h.resolveConflict.mockResolvedValue('rename');

    const result = await transferTrackToCloud(track, cloudTarget(), { blob: blob() });

    expect(h.uploadFile).toHaveBeenCalledTimes(2);
    expect(h.uploadFile.mock.calls[1]?.[2]).toBe('Artist - Song-2.mp3');
    expect(result?.fileName).toBe('Artist - Song-2.mp3');
  });

  it('409 + overwrite: повторяет с флагом overwrite', async () => {
    const track = makeTrack([]);
    h.uploadFile
      .mockRejectedValueOnce(new UploadConflictError('Artist - Song.mp3'))
      .mockResolvedValueOnce({ path: '/music/Artist - Song.mp3' });
    h.resolveConflict.mockResolvedValue('overwrite');

    const result = await transferTrackToCloud(track, cloudTarget(), { blob: blob() });

    expect(h.uploadFile).toHaveBeenCalledTimes(2);
    expect(h.uploadFile.mock.calls[1]?.[4]).toEqual({ overwrite: true });
    expect(result).not.toBeNull();
  });

  it('409 + cancel: возвращает null', async () => {
    const track = makeTrack([]);
    h.uploadFile.mockRejectedValue(new UploadConflictError('Artist - Song.mp3'));
    h.resolveConflict.mockResolvedValue('cancel');

    const result = await transferTrackToCloud(track, cloudTarget(), { blob: blob() });

    expect(result).toBeNull();
    expect(h.uploadFile).toHaveBeenCalledTimes(1);
  });

  it('без blob и без источника бросает ошибку', async () => {
    await expect(transferTrackToCloud(makeTrack([]), cloudTarget())).rejects.toThrow('нечего переносить');
  });

  it('плагин без uploadFile бросает ошибку', async () => {
    h.loadPlugin.mockResolvedValue({});

    await expect(transferTrackToCloud(makeTrack([]), cloudTarget(), { blob: blob() })).rejects.toThrow(
      'не принимает файлы',
    );
  });
});
