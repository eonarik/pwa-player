// server/src/playlist-import/providers/zvuk.js

import { ZvukAPI } from '../../plugins/zvuk/sberzvuk-api.js';
import { AppError, AuthError, ValidationError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';

const ZVUK_HOSTS = new Set(['zvuk.com', 'www.zvuk.com', 'sber-zvuk.ru', 'www.sber-zvuk.ru']);

const PAGE_LIMIT = 100;
const MAX_TRACKS = 1000;

/** Достаёт числовой идентификатор плейлиста из ссылки zvuk.com/playlist/<id>. */
export function extractZvukPlaylistId(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!ZVUK_HOSTS.has(parsed.hostname)) return null;

  const match = parsed.pathname.match(/\/playlist\/(\d+)/);
  return match ? match[1] : null;
}

export function isZvukPlaylistUrl(url) {
  return extractZvukPlaylistId(url) !== null;
}

function mapZvukTrack(track) {
  if (!track) return null;

  const artists = (track.artists || []).map((a) => a?.title).filter(Boolean);

  return {
    artist: artists.join(', '),
    title: track.title || '',
    album: track.release?.title || '',
    duration: typeof track.duration === 'number' ? track.duration : undefined,
  };
}

async function fetchAllTracks(api, playlistId) {
  const tracks = [];
  let offset = 0;

  while (tracks.length < MAX_TRACKS) {
    const data = await api.execute('getPlaylistTracks', {
      id: playlistId,
      limit: PAGE_LIMIT,
      offset,
    });

    const items = (data?.playlistTracks || []).filter(Boolean);
    tracks.push(...items.map(mapZvukTrack).filter((t) => t && t.title));

    if (items.length < PAGE_LIMIT) break;
    offset += PAGE_LIMIT;
  }

  return tracks;
}

export async function fetchZvukPlaylist(url, userToken) {
  const playlistId = extractZvukPlaylistId(url);
  if (!playlistId) {
    throw new ValidationError('Не удалось распознать ссылку СберЗвука');
  }

  const token = userToken || process.env.ZVUK_TOKEN;
  if (!token) {
    throw new AuthError('ZVUK_TOKEN is required');
  }

  const api = new ZvukAPI(token);

  const playlistsData = await api.execute('getPlaylists', { ids: [playlistId] });
  const playlist = playlistsData?.getPlaylists?.[0];

  if (!playlist) {
    throw new AppError('Плейлист приватный или не найден', 404, 'ZVUK_PLAYLIST_NOT_FOUND');
  }

  const tracks = await fetchAllTracks(api, playlistId);
  logger.info(`[playlist-import] zvuk playlist ${playlistId}: ${tracks.length} tracks`);

  return {
    name: playlist.title || 'Плейлист СберЗвука',
    tracks,
  };
}
