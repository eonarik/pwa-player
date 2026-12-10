// src/composables/useTrackCapabilities.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import type { Track } from '@/types/track';
import { asFolderId, asTrackSourceId, newTrackId } from '@/types/ids';
import { useTrackCapabilities } from './useTrackCapabilities';

const h = vi.hoisted(() => ({
  isLiveStream: vi.fn((_pluginId: string) => false),
  isLinearContent: vi.fn((_pluginId: string) => false),
  isStreamingPlugin: vi.fn((_pluginId: string) => false),
  pluginIdFromSource: vi.fn((pluginId: string) => `resolved:${pluginId}`),
  pickDownloadSourcePlugin: vi.fn((_track: unknown): string | null => null),
}));

vi.mock('@/plugins/registry', () => h);
// canDownload строится через pickDownloadSourcePlugin: мокаем сервисный слой целиком.
vi.mock('@/services/download/batch', () => ({ pickDownloadSourcePlugin: h.pickDownloadSourcePlugin }));

function trackWithSource(pluginId: string | null): Track {
  return {
    id: newTrackId(),
    pluginId: pluginId ?? 'local',
    artist: 'A',
    title: 'T',
    albumId: null,
    coverUrl: null,
    sources: pluginId
      ? [
          {
            id: asTrackSourceId('source-1'),
            pluginId,
            priority: 10,
            kind: 'local',
            handle: {} as FileSystemFileHandle,
            folderId: asFolderId('folder-1'),
          },
        ]
      : [],
    metadataCandidates: [],
    duplicateTrackIds: [],
    raw: null,
    hasId3Tags: false,
  };
}

function setup(pluginId: string | null = 'yandexDisk') {
  return useTrackCapabilities(ref(trackWithSource(pluginId)));
}

describe('useTrackCapabilities', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.pickDownloadSourcePlugin.mockReturnValue(null);
  });

  it('id источника резолвится через pluginIdFromSource', () => {
    const caps = setup();
    expect(caps.primaryPluginId.value).toBe('resolved:yandexDisk');
    expect(h.pluginIdFromSource).toHaveBeenCalledWith('yandexDisk');
  });

  it('без источников id пустой и скачивание запрещено', () => {
    const caps = setup(null);
    expect(caps.primaryPluginId.value).toBe('');
    expect(caps.canDownload.value).toBe(false);
  });

  it('cloud-источник с canDownload плагином можно скачать', () => {
    h.pickDownloadSourcePlugin.mockReturnValue('yandexDisk');
    const caps = setup();
    expect(caps.canDownload.value).toBe(true);
  });

  it('плагин без поддержки скачивания даёт false', () => {
    h.pickDownloadSourcePlugin.mockReturnValue(null);
    const caps = setup();
    expect(caps.canDownload.value).toBe(false);
  });

  it('эфирные плагины помечаются как эфир', () => {
    h.isLiveStream.mockImplementation(() => true);
    const caps = setup();
    expect(caps.isLive.value).toBe(true);
  });

  it('стриминговые плагины помечаются как стриминг', () => {
    h.isStreamingPlugin.mockImplementation(() => true);
    const caps = setup();
    expect(caps.isStreaming.value).toBe(true);
  });

  it('флаги линейности и эфира читаются из id плагина', () => {
    h.isLinearContent.mockImplementation(() => true);
    const caps = setup();
    expect(caps.isLinear.value).toBe(true);
    expect(h.isLinearContent).toHaveBeenCalledWith('resolved:yandexDisk');
  });
});
