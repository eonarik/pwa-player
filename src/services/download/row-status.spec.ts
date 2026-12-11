// src/services/download/row-status.spec.ts

import { describe, expect, it, vi } from 'vitest';
import { newFolderId, newTrackId, newTrackSourceId, type FolderId } from '@/types/ids';
import type { Track, TrackSource } from '@/types/track';
import { downloadRowStatus } from './row-status';
import type { DownloadTarget } from './target';

vi.mock('@/plugins/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/plugins/registry')>();
  return {
    ...actual,
    // в тестах реестр пуст: задаём canDownload явно
    pluginCanDownload: (id: string) => id === 'yandex-disk',
  };
});

const FOLDER_ID = newFolderId();
const OTHER_FOLDER_ID = newFolderId();

function cloudSource(folderId: FolderId, pluginId = 'yandex-disk'): TrackSource {
  return {
    id: newTrackSourceId(),
    pluginId,
    priority: 20,
    kind: 'cloud',
    remotePath: '/music/track.mp3',
    folderId,
  };
}

function localSource(): TrackSource {
  return {
    id: newTrackSourceId(),
    pluginId: 'yandex-disk',
    priority: 10,
    kind: 'local',
    handle: { name: 'track.mp3' } as unknown as FileSystemFileHandle,
    folderId: newFolderId(),
  };
}

function streamingSource(): TrackSource {
  return {
    id: newTrackSourceId(),
    pluginId: 'zvuk',
    priority: 30,
    kind: 'streaming',
    url: 'https://zvuk/stream',
  };
}

function makeTrack(sources: TrackSource[]): Track {
  return {
    id: newTrackId(),
    pluginId: 'yandex-disk',
    artist: 'Artist',
    title: 'Title',
    albumId: null,
    coverUrl: null,
    sources,
    metadataCandidates: [],
    duplicateTrackIds: [],
    raw: null,
    hasId3Tags: false,
  };
}

const localTarget: DownloadTarget = { kind: 'local' };
const cloudTarget: DownloadTarget = {
  kind: 'cloud',
  pluginId: 'yandex-disk',
  folderId: FOLDER_ID,
  parentPath: '/music',
  folderName: 'Music',
};

describe('downloadRowStatus', () => {
  it('локальный источник при локальном назначении — in-target', () => {
    expect(downloadRowStatus(makeTrack([localSource()]), localTarget)).toBe('in-target');
  });

  it('cloud-источник той же папки — in-target', () => {
    expect(downloadRowStatus(makeTrack([cloudSource(FOLDER_ID)]), cloudTarget)).toBe('in-target');
  });

  it('cloud-источник другой папки — ready', () => {
    expect(downloadRowStatus(makeTrack([cloudSource(OTHER_FOLDER_ID)]), cloudTarget)).toBe('ready');
  });

  it('стриминговый источник не скачивается — unavailable', () => {
    expect(downloadRowStatus(makeTrack([streamingSource()]), localTarget)).toBe('unavailable');
  });

  it('стрим + cloud-источник скачивающего плагина — ready', () => {
    expect(downloadRowStatus(makeTrack([streamingSource(), cloudSource(FOLDER_ID)]), localTarget)).toBe('ready');
  });

  it('без переносимого источника — unavailable', () => {
    expect(downloadRowStatus(makeTrack([]), localTarget)).toBe('unavailable');
  });

  it('назначение считается раньше готовности: local-источник не мешает cloud-статусу', () => {
    const track = makeTrack([cloudSource(OTHER_FOLDER_ID), localSource()]);

    expect(downloadRowStatus(track, localTarget)).toBe('in-target');
    expect(downloadRowStatus(track, cloudTarget)).toBe('ready');
  });
});
