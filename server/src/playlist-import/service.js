// server/src/playlist-import/service.js

import { ValidationError } from '../shared/errors.js';
import { fetchYandexPlaylist, isYandexPlaylistUrl } from './providers/yandex.js';
import { fetchZvukPlaylist, isZvukPlaylistUrl } from './providers/zvuk.js';

/**
 * Импортирует публичный плейлист по ссылке.
 * Возвращает { name, tracks } в нормализованном виде.
 */
export async function importPlaylist(url, userToken) {
  const target = typeof url === 'string' ? url.trim() : '';
  if (!target) {
    throw new ValidationError('url is required');
  }

  if (isYandexPlaylistUrl(target)) {
    return fetchYandexPlaylist(target);
  }

  if (isZvukPlaylistUrl(target)) {
    return fetchZvukPlaylist(target, userToken);
  }

  throw new ValidationError('Ссылка не поддерживается');
}