// src/services/playlists/ImportService.spec.ts

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { parsePlaylistText, importPlaylist, uniquePlaylistName } from './ImportService';
import { useLibraryStore } from '@/stores/library';
import { usePlaylistsStore } from '@/stores/playlists';
import { asFolderId, asTrackSourceId, newTrackId } from '@/types/ids';
import type { Track } from '@/types/track';

vi.mock('@/plugins/registry', () => ({
  loadPlugin: vi.fn().mockResolvedValue({ saveCache: vi.fn() }),
  pluginIdFromSource: vi.fn((id: string) => id.split(':')[0]),
}));

function makeTrack(artist: string, title: string, albumId = null): Track {
  return {
    id: newTrackId(),
    pluginId: 'local',
    artist,
    title,
    albumId,
    coverUrl: null,
    sources: [
      {
        id: asTrackSourceId('src-1'),
        pluginId: 'local',
        priority: 10,
        kind: 'local',
        handle: {} as FileSystemFileHandle,
        folderId: asFolderId('f1'),
      },
    ],
    metadataCandidates: [],
    duplicateTrackIds: [],
    raw: null,
    hasId3Tags: true,
  };
}

describe('ImportService', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  describe('parsePlaylistText', () => {
    it('парсит M3U', async () => {
      const m3u = '#EXTM3U\n#EXTINF:-1,Artist A - Track 1\n/track1.mp3';
      const res = await parsePlaylistText(m3u, 'My M3U');
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.playlist.name).toBe('My M3U');
      expect(res.playlist.tracks).toHaveLength(1);
      expect(res.playlist.tracks[0]?.artist).toBe('Artist A');
    });

    it('парсит JSON', async () => {
      const json = JSON.stringify({
        format: 'cuei-playlist',
        name: 'My JSON',
        tracks: [{ artist: 'Artist B', title: 'Track 2' }],
      });
      const res = await parsePlaylistText(json);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.playlist.name).toBe('My JSON');
      expect(res.playlist.tracks[0]?.artist).toBe('Artist B');
    });

    it('парсит Blueprint', async () => {
      const { encodeBlueprint } = await import('@/utils/playlistBlueprint');
      const encoded = await encodeBlueprint({
        n: 'My Blueprint',
        tr: [{ a: 'Artist C', t: 'Track 3' }],
      });
      const res = await parsePlaylistText(encoded);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.playlist.name).toBe('My Blueprint');
      expect(res.playlist.tracks[0]?.artist).toBe('Artist C');
    });

    it('возвращает причину для неверного формата', async () => {
      const res = await parsePlaylistText('invalid text');
      expect(res).toMatchObject({ ok: false, reason: 'UNKNOWN_FORMAT' });
    });
  });

  describe('importPlaylist', () => {
    it('создаёт плейлист, находит точные, fuzzy и unmatched треки', async () => {
      const library = useLibraryStore();
      const playlists = usePlaylistsStore();

      // Библиотека
      const exactTrack = makeTrack('Radiohead', 'Creep');
      const fuzzyTrack = makeTrack('Muse', 'Supermassive Black Hole');
      library.tracks[exactTrack.id] = exactTrack;
      library.tracks[fuzzyTrack.id] = fuzzyTrack;

      // Импорт
      const res = await importPlaylist({
        name: 'My Import',
        tracks: [
          { artist: 'Radiohead', title: 'Creep' }, // exact
          { artist: 'Muse', title: 'Supermassive Black Hol' }, // fuzzy
          { artist: 'Unknown', title: 'Something New' }, // unmatched
        ],
      });

      expect(res.playlistId).toBeDefined();
      expect(res.stats).toEqual({ total: 3, exact: 1, fuzzy: 1, unmatched: 1 });

      const playlist = playlists.getPlaylist(res.playlistId);
      expect(playlist?.trackIds).toHaveLength(3);
    });

    it('при коллизии имени создаёт новый плейлист с суффиксом', async () => {
      const library = useLibraryStore();
      const playlists = usePlaylistsStore();

      library.tracks[makeTrack('Radiohead', 'Creep').id] = makeTrack('Radiohead', 'Creep');
      const first = playlists.createPlaylist('Чарт');

      const res = await importPlaylist({
        name: 'чарт',
        tracks: [
          { artist: 'Radiohead', title: 'Creep' },
          { artist: 'Unknown', title: 'Something New' },
        ],
      });

      expect(res.playlistName).toBe('чарт (2)');
      expect(res.playlistId).not.toBe(first);

      const original = playlists.getPlaylist(first);
      expect(original?.trackIds).toHaveLength(0);
      expect(playlists.getPlaylist(res.playlistId)?.trackIds).toHaveLength(2);
    });

    it('создаёт плейлист под именем, которое задал пользователь', async () => {
      const playlists = usePlaylistsStore();
      playlists.createPlaylist('Чарт');

      const res = await importPlaylist({
        name: 'Чарт 2024',
        tracks: [{ artist: 'Unknown', title: 'Something New' }],
      });

      expect(res.playlistName).toBe('Чарт 2024');
      expect(playlists.getPlaylist(res.playlistId)?.name).toBe('Чарт 2024');
      expect(playlists.sortedPlaylists.filter((p) => p.name.trim().toLowerCase() === 'чарт')).toHaveLength(1);
    });

    it('уникальное имя пропускает свободное и добавляет суффикс при коллизии', () => {
      expect(uniquePlaylistName('Новый', new Set(['новый']))).toBe('Новый (2)');
      expect(uniquePlaylistName('Новый', new Set(['новый', 'новый (2)']))).toBe('Новый (3)');
      expect(uniquePlaylistName('Новый', new Set())).toBe('Новый');
      expect(uniquePlaylistName('  ', new Set())).toBe('Новый плейлист');
    });
  });
});
