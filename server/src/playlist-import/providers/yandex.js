// server/src/playlist-import/providers/yandex.js

import { AppError, ValidationError } from '../../shared/errors.js';

const YANDEX_API = 'https://api.music.yandex.net/playlist';

const YANDEX_HOSTS = new Set([
  'music.yandex.ru',
  'music.yandex.com',
  'music.yandex.by',
  'music.yandex.kz',
  'music.yandex.uz',
]);

/** Достаёт идентификатор плейлиста из ссылки music.yandex.ru/playlists/<id>. */
export function extractYandexPlaylistId(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!YANDEX_HOSTS.has(parsed.hostname)) return null;

  const match = parsed.pathname.match(/\/playlists?\/([^/?#]+)/);
  return match ? match[1] : null;
}

export function isYandexPlaylistUrl(url) {
  return extractYandexPlaylistId(url) !== null;
}

function mapYandexTrack(entry) {
  const track = entry?.track;
  if (!track) return null;

  const artists = (track.artists || []).map((a) => a?.name).filter(Boolean);

  return {
    artist: artists.join(', '),
    title: track.title || '',
    album: track.albums?.[0]?.title || '',
    duration: typeof track.durationMs === 'number' ? Math.round(track.durationMs / 1000) : undefined,
  };
}

export function mapYandexPlaylist(result) {
  const tracks = (result?.tracks || []).map(mapYandexTrack).filter((t) => t && t.title);

  return {
    name: result?.title || 'Плейлист Яндекс Музыки',
    tracks,
  };
}

/** Яндекс отдаёт playlist-not-found и для приватного, и для несуществующего плейлиста. */
function yandexErrorMessage(payload, status) {
  const name = payload?.error?.name;
  if (name === 'playlist-not-found') {
    return {
      message: 'Плейлист приватный или не найден: Яндекс Музыка не отдаёт его без авторизации',
      reason: 'YANDEX_PRIVATE_OR_MISSING',
    };
  }
  return {
    message: `Яндекс Музыка ответила ${status}`,
    reason: 'YANDEX_UPSTREAM_ERROR',
  };
}

export async function fetchYandexPlaylist(url) {
  const id = extractYandexPlaylistId(url);
  if (!id) {
    throw new ValidationError('Не удалось распознать ссылку Яндекс Музыки');
  }

  let response;
  try {
    response = await fetch(`${YANDEX_API}/${encodeURIComponent(id)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'application/json',
      },
    });
  } catch {
    throw new AppError('Яндекс Музыка недоступна: нет соединения', 502, 'YANDEX_NETWORK_ERROR');
  }

  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    const { message, reason } = yandexErrorMessage(payload, response.status);
    throw new AppError(message, response.status === 404 ? 404 : 502, reason);
  }

  const payload = await response.json();
  return mapYandexPlaylist(payload?.result);
}
