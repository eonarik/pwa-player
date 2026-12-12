// src/utils/playlistParser.spec.ts

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  exportToM3U,
  parseM3U,
  exportToJSON,
  parseJSON,
  detectPlaylistFormat,
  parseYandexPlaylist,
  parseSberZvukPlaylist,
} from './playlistParser';

describe('playlistParser', () => {
  describe('M3U', () => {
    it('экспортирует и парсит обратно', () => {
      const tracks = [
        { artist: 'Radiohead', title: 'Karma Police', duration: 261, path: '/music/karma.mp3' },
        { artist: 'Portishead', title: 'Glory Box', duration: 300, path: '/music/glory.mp3' },
      ];

      const m3u = exportToM3U(tracks);
      expect(m3u).toContain('#EXTM3U');
      expect(m3u).toContain('#EXTINF:261,Radiohead - Karma Police');

      const parsed = parseM3U(m3u);
      expect(parsed).toHaveLength(2);
      expect(parsed[0]!.artist).toBe('Radiohead');
      expect(parsed[0]!.title).toBe('Karma Police');
      expect(parsed[0]!.path).toBe('/music/karma.mp3');
    });

    it('парсит трек без артиста (только Title)', () => {
      const m3u = `#EXTM3U\n#EXTINF:-1,Song Title\n/song.mp3`;
      const parsed = parseM3U(m3u);
      expect(parsed[0]!.artist).toBe('');
      expect(parsed[0]!.title).toBe('Song Title');
    });

    it('парсит URL потока', () => {
      const m3u = `#EXTM3U\n#EXTINF:-1,Radio Station\nhttp://stream.url/play`;
      const parsed = parseM3U(m3u);
      expect(parsed[0]!.path).toBe('http://stream.url/play');
    });
  });

  describe('JSON', () => {
    it('экспортирует и парсит обратно', () => {
      const tracks = [{ artist: 'A', title: 'T', album: 'Al' }];
      const json = exportToJSON('My Playlist', tracks);

      const parsed = parseJSON(json);
      expect(parsed).not.toBeNull();
      expect(parsed!.name).toBe('My Playlist');
      expect(parsed!.tracks[0]!.artist).toBe('A');
    });

    it('возвращает null при неверном формате', () => {
      expect(parseJSON('{}')).toBeNull();
      expect(parseJSON('invalid json')).toBeNull();
    });
  });

  describe('detectPlaylistFormat', () => {
    it('распознаёт ссылки сервисов', () => {
      expect(detectPlaylistFormat('https://music.yandex.ru/playlists/407d0494-d589')).toBe('yandex');
      expect(detectPlaylistFormat('https://music.yandex.ru/users/me/playlists/407d0494')).toBe('yandex');
      expect(detectPlaylistFormat('https://zvuk.com/playlist/123456')).toBe('sberzvuk');
      expect(detectPlaylistFormat('https://open.spotify.com/playlist/abc')).toBe('spotify');
      expect(detectPlaylistFormat('https://example.com/playlist/1')).toBeNull();
    });
  });

  describe('внешние плейлисты', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    function stubFetch(payload: unknown, ok = true, status = 200) {
      const fetchMock = vi.fn().mockResolvedValue({ ok, status, json: () => Promise.resolve(payload) });
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }

    it('отдаёт нормализованные треки с именем плейлиста', async () => {
      const fetchMock = stubFetch({
        name: 'Чарт',
        tracks: [
          { artist: 'A, B', title: 'Track', album: 'Album', duration: 200 },
          { artist: '', title: '' },
        ],
      });

      const result = await parseYandexPlaylist('https://music.yandex.ru/playlists/407d0494');

      expect(fetchMock).toHaveBeenCalledWith('/api/import/playlist?url=https%3A%2F%2Fmusic.yandex.ru%2Fplaylists%2F407d0494');
      expect(result).toEqual({
        ok: true,
        playlist: {
          name: 'Чарт',
          tracks: [{ artist: 'A, B', title: 'Track', album: 'Album', duration: 200 }],
        },
      });
    });

    it('передаёт причину ошибки сервера', async () => {
      stubFetch(
        { error: 'Плейлист приватный или не найден', reason: 'YANDEX_PRIVATE_OR_MISSING' },
        false,
        404,
      );

      const result = await parseYandexPlaylist('https://music.yandex.ru/playlists/407d0494');
      expect(result).toEqual({
        ok: false,
        failure: {
          message: 'Плейлист приватный или не найден',
          reason: 'YANDEX_PRIVATE_OR_MISSING',
        },
      });
    });

    it('возвращает причину при пустом списке треков', async () => {
      stubFetch({ name: 'Пусто', tracks: [] });
      expect(await parseYandexPlaylist('https://music.yandex.ru/playlists/407d0494')).toEqual({
        ok: false,
        failure: { message: 'В плейлисте нет треков', reason: 'EMPTY_PLAYLIST' },
      });
    });

    it('возвращает причину при недоступном сервере', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
      const result = await parseSberZvukPlaylist('https://zvuk.com/playlist/123456');
      expect(result).toEqual({
        ok: false,
        failure: { message: 'Сервер импорта недоступен', reason: 'NETWORK_ERROR' },
      });
    });
  });
});
