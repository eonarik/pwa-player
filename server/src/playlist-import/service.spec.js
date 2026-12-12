// server/src/playlist-import/service.spec.js

import { describe, it, expect, vi, afterEach } from 'vitest';
import { extractYandexPlaylistId, mapYandexPlaylist } from './providers/yandex.js';
import { extractZvukPlaylistId } from './providers/zvuk.js';
import { importPlaylist } from './service.js';

describe('playlist-import', () => {
  describe('детект ссылок', () => {
    it('Яндекс: список и вложенный путь', () => {
      expect(extractYandexPlaylistId('https://music.yandex.ru/playlists/407d0494')).toBe('407d0494');
      expect(extractYandexPlaylistId('https://music.yandex.ru/users/me/playlists/ps.36a9')).toBe('ps.36a9');
      expect(extractYandexPlaylistId('https://example.com/playlists/1')).toBeNull();
    });

    it('Звук: только числовой id плейлиста', () => {
      expect(extractZvukPlaylistId('https://zvuk.com/playlist/123456')).toBe('123456');
      expect(extractZvukPlaylistId('https://zvuk.com/album/123456')).toBeNull();
      expect(extractZvukPlaylistId('https://music.yandex.ru/playlists/1')).toBeNull();
    });
  });

  describe('мапперы', () => {
    it('Яндекс: треки и название', () => {
      const mapped = mapYandexPlaylist({
        title: 'Чарт',
        tracks: [
          { track: { title: 'T', durationMs: 122720, artists: [{ name: 'A' }, { name: 'B' }], albums: [{ title: 'Al' }] } },
          { track: null },
        ],
      });

      expect(mapped.name).toBe('Чарт');
      expect(mapped.tracks).toEqual([{ artist: 'A, B', title: 'T', album: 'Al', duration: 123 }]);
    });
  });

  describe('importPlaylist', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('неизвестная ссылка', async () => {
      await expect(importPlaylist('https://example.com/playlist/1')).rejects.toMatchObject({ status: 400 });
    });

    it('пустой url', async () => {
      await expect(importPlaylist('   ')).rejects.toMatchObject({ status: 400 });
    });

    it('Яндекс: маппит ответ API', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ result: { title: 'Чарт', tracks: [{ track: { title: 'T', durationMs: 1000 } }] } }),
        }),
      );

      const result = await importPlaylist('https://music.yandex.ru/playlists/407d0494');
      expect(result).toEqual({ name: 'Чарт', tracks: [{ artist: '', title: 'T', album: '', duration: 1 }] });
    });

    it('Яндекс: 404 от апстрима означает приватный или удалённый плейлист', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status: 404,
          json: () => Promise.resolve({ error: { name: 'playlist-not-found' } }),
        }),
      );

      await expect(importPlaylist('https://music.yandex.ru/playlists/407d0494')).rejects.toMatchObject({
        status: 404,
        code: 'YANDEX_PRIVATE_OR_MISSING',
      });
    });

    it('Яндекс: сетевая ошибка апстрима', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
      await expect(importPlaylist('https://music.yandex.ru/playlists/407d0494')).rejects.toMatchObject({
        status: 502,
        code: 'YANDEX_NETWORK_ERROR',
      });
    });
  });
});
