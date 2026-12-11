// src/composables/useTrackDisplay.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { computed, ref } from 'vue';
import { useTrackDisplay } from './useTrackDisplay';
import { useUiSettingsStore } from '@/stores/uiSettings';
import { newFolderId, newTrackId, newTrackSourceId } from '@/types/ids';
import type { Track, CloudTrackSource, LocalTrackSource } from '@/types/track';

vi.mock('@/plugins/lookup', () => ({
  getPluginName: (id: string) => (id === 'yandex' ? 'Яндекс.Диск' : id === 'local' ? 'Локальная папка' : id),
}));

function cloudSource(remotePath: string): CloudTrackSource {
  return {
    id: newTrackSourceId(),
    pluginId: 'yandex',
    priority: 20,
    kind: 'cloud',
    remotePath,
    folderId: newFolderId(),
  };
}

function localSource(relativePath: string): LocalTrackSource {
  return {
    id: newTrackSourceId(),
    pluginId: 'local',
    priority: 10,
    kind: 'local',
    handle: {} as FileSystemFileHandle,
    relativePath,
    folderId: newFolderId(),
  };
}

function makeTrack(sources: Track['sources']): Track {
  return {
    id: newTrackId(),
    pluginId: sources[0]?.pluginId ?? '',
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

describe('useTrackDisplay: subtitle (показать источник)', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('cloud: путь без имени файла, последние 3 папки', () => {
    const ui = useUiSettingsStore();
    ui.showSource = true;

    const track = makeTrack([cloudSource('Music/Album/2020/Song.mp3')]);
    const { subtitle } = useTrackDisplay(computed(() => track));

    expect(subtitle.value).toBe('…/Music/Album/2020');
  });

  it('cloud: короткий путь, имя файла отброшено', () => {
    const ui = useUiSettingsStore();
    ui.showSource = true;

    const track = makeTrack([cloudSource('Album/Song.mp3')]);
    const { subtitle } = useTrackDisplay(computed(() => track));

    expect(subtitle.value).toBe('…/Album');
  });

  it('cloud: файл в корне — fallback на имя плагина', () => {
    const ui = useUiSettingsStore();
    ui.showSource = true;

    const track = makeTrack([cloudSource('Song.mp3')]);
    const { subtitle } = useTrackDisplay(computed(() => track));

    expect(subtitle.value).toBe('Яндекс.Диск');
  });

  it('local: путь без имени файла через relativePath', () => {
    const ui = useUiSettingsStore();
    ui.showSource = true;

    const track = makeTrack([localSource('A/B/C/D/track.flac')]);
    const { subtitle } = useTrackDisplay(computed(() => track));

    expect(subtitle.value).toBe('…/B/C/D');
  });

  it('showSource выключен — subtitle пустой', () => {
    const ui = useUiSettingsStore();
    ui.showSource = false;

    const track = makeTrack([cloudSource('Music/Album/Song.mp3')]);
    const { subtitle, hasSubtitle } = useTrackDisplay(computed(() => track));

    expect(subtitle.value).toBe('');
    expect(hasSubtitle.value).toBe(false);
  });

  it('нет трека — subtitle пустой', () => {
    const ui = useUiSettingsStore();
    ui.showSource = true;

    const { subtitle } = useTrackDisplay(ref(null));

    expect(subtitle.value).toBe('');
  });
});
