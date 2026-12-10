// src/services/download/single-track.fixtures.ts

import type { CloudTrackSource, Track, TrackSource } from '@/types/track';
import type { DownloadedTrackInfo } from '@/plugins/types';
import type { ParsedId3 } from '@/services/metadata/types';
import { newFolderId, newTrackId, newTrackSourceId } from '@/types/ids';

export const PLUGIN_ID = 'yandex-disk';

/** Стаб handle: getFile нужен, чтобы путь разбора тегов доходил до parse. */
export function handle(): FileSystemFileHandle {
  return {
    name: 'track.mp3',
    getFile: async () => ({ name: 'track.mp3' }) as unknown as File,
  } as unknown as FileSystemFileHandle;
}

export function info(): DownloadedTrackInfo {
  return { relativePath: 'music/track.mp3', size: 1024, handle: handle() };
}

export function cloudSource(): CloudTrackSource {
  return {
    id: newTrackSourceId(),
    pluginId: `${PLUGIN_ID}:folder-1`,
    priority: 20,
    kind: 'cloud',
    remotePath: '/music/track.mp3',
    folderId: newFolderId(),
  };
}

export function localSource(): TrackSource {
  return {
    id: newTrackSourceId(),
    pluginId: PLUGIN_ID,
    priority: 10,
    kind: 'local',
    handle: handle(),
    folderId: newFolderId(),
  };
}

export function streamingSource(): TrackSource {
  return {
    id: newTrackSourceId(),
    pluginId: 'zvuk',
    priority: 5,
    kind: 'streaming',
    url: 'https://zvuk/stream',
  };
}

export function makeTrack(...sources: TrackSource[]): Track {
  return {
    id: newTrackId(),
    pluginId: PLUGIN_ID,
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

export function parsedWithArtist(): ParsedId3 {
  return {
    metadata: { artist: 'Artist', title: 'Title', album: 'Album', hasId3Tags: true },
    coverBlob: null,
  };
}

/** Управляемая задержка: даёт тесту дождаться реального старта загрузки. */
export function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
