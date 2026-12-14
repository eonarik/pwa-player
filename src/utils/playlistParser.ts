// src/utils/playlistParser.ts

import type { PlaylistExportTrack } from '@/types/collection';
import { apiUrl } from '@/services/api/baseUrl';

interface RawJSONTrack {
  artist?: string;
  title?: string;
  album?: string;
  duration?: number;
  path?: string;
}

interface RawJSONPlaylist {
  format?: string;
  name?: string;
  tracks?: RawJSONTrack[];
}

export type PlaylistFormat = 'm3u' | 'json' | 'spotify' | 'youtube' | 'yandex' | 'sberzvuk';

export interface RemotePlaylist {
  name: string;
  tracks: PlaylistExportTrack[];
}

/** Причина, по которой удалённый плейлист не был загружен. */
export interface RemotePlaylistFailure {
  message: string;
  reason: string;
}

export type RemotePlaylistResult =
  | { ok: true; playlist: RemotePlaylist }
  | { ok: false; failure: RemotePlaylistFailure };

export function detectPlaylistFormat(content: string): PlaylistFormat | null {
  const trimmed = content.trim();

  // Проверяем на JSON
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';

  // Проверяем на M3U
  if (trimmed.includes('#EXTM3U') || trimmed.startsWith('#')) return 'm3u';

  // Проверяем на Spotify URL
  if (trimmed.includes('open.spotify.com') && trimmed.includes('/playlist/')) return 'spotify';

  // Проверяем на YouTube URL
  if (trimmed.includes('youtube.com') && (trimmed.includes('/watch?v=') || trimmed.includes('/playlist?list='))) return 'youtube';

  // Проверяем на Yandex Music URL
  if (/music\.yandex\.[a-z]+\/(users\/[^/]+\/)?playlists?\/\S+/.test(trimmed)) return 'yandex';

  // Проверяем на SberZvuk URL
  if (/zvuk\.com\/playlist\/\d+/.test(trimmed) || /sber-zvuk\.ru\/playlist\/\d+/.test(trimmed)) return 'sberzvuk';

  return null;
}

export function exportToM3U(tracks: PlaylistExportTrack[]): string {
  const lines = ['#EXTM3U'];

  for (const track of tracks) {
    const artist = track.artist || 'Unknown Artist';
    const title = track.title || 'Unknown Title';
    const duration = track.duration ? Math.floor(track.duration) : -1;

    lines.push(`#EXTINF:${duration},${artist} - ${title}`);
    lines.push(track.path || `${artist} - ${title}.mp3`);
  }

  return lines.join('\n');
}

export function parseM3U(content: string): PlaylistExportTrack[] {
  const lines = content.split(/\r?\n/);
  const tracks: PlaylistExportTrack[] = [];

  let currentMeta: { artist: string; title: string; duration?: number } | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      if (trimmed.startsWith('#EXTINF:')) {
        const match = trimmed.match(/#EXTINF:([^,]+),(.+)/);
        if (match) {
          const durationSec = parseFloat(match[1] || '-1');
          const fullTitle = match[2] || '';

          const parts = fullTitle.split(' - ');
          if (parts.length >= 2) {
            currentMeta = {
              artist: parts[0]!.trim(),
              title: parts.slice(1).join(' - ').trim(),
              duration: durationSec > 0 ? durationSec : undefined,
            };
          } else {
            currentMeta = {
              artist: '',
              title: fullTitle.trim(),
              duration: durationSec > 0 ? durationSec : undefined,
            };
          }
        }
      }
      continue;
    }

    if (currentMeta) {
      tracks.push({
        ...currentMeta,
        path: trimmed,
      });
      currentMeta = null;
    } else {
      const filename = trimmed.split('/').pop() || trimmed;
      const cleanTitle = filename.replace(/\.[^.]+$/, '');

      tracks.push({
        artist: '',
        title: cleanTitle,
        path: trimmed,
      });
    }
  }

  return tracks;
}

export function exportToJSON(name: string, tracks: PlaylistExportTrack[]): string {
  return JSON.stringify(
    {
      format: 'cuei-playlist',
      version: 1,
      name,
      tracks,
      exportedAt: new Date().toISOString(),
    },
    null,
    2,
  );
}

export function parseJSON(content: string): { name: string; tracks: PlaylistExportTrack[] } | null {
  try {
    const data = JSON.parse(content) as RawJSONPlaylist;

    if (data.format !== 'cuei-playlist' || !Array.isArray(data.tracks)) {
      return null;
    }

    return {
      name: data.name || 'Импортированный плейлист',
      tracks: data.tracks.map((t) => ({
        artist: t.artist || '',
        title: t.title || 'Unknown Title',
        album: t.album,
        duration: t.duration,
        path: t.path,
      })),
    };
  } catch {
    return null;
  }
}

// Импорт плейлистов внешних сервисов идёт через серверный прокси /api/import/playlist
const IMPORT_ENDPOINT = '/api/import/playlist';

interface RawRemoteTrack {
  artist?: string;
  title?: string;
  album?: string;
  duration?: number;
}

interface RawRemotePlaylist {
  name?: string;
  tracks?: RawRemoteTrack[];
}

interface ValidRemotePlaylist {
  name?: string;
  tracks: RawRemoteTrack[];
}

function isRemotePlaylist(data: unknown): data is ValidRemotePlaylist {
  if (typeof data !== 'object' || data === null) return false;
  return Array.isArray((data as RawRemotePlaylist).tracks);
}

function readFailure(data: unknown): RemotePlaylistFailure {
  const payload = data as { error?: unknown; reason?: unknown } | null;
  const error = payload?.error;
  if (typeof error !== 'string' || !error) {
    return { message: 'Не удалось загрузить плейлист', reason: 'IMPORT_FAILED' };
  }

  const reason = typeof payload?.reason === 'string' && payload.reason ? payload.reason : 'IMPORT_FAILED';
  return { message: error, reason };
}

async function fetchRemotePlaylist(url: string): Promise<RemotePlaylistResult> {
  let res: Response;
  try {
    res = await fetch(apiUrl(`${IMPORT_ENDPOINT}?url=${encodeURIComponent(url)}`));
  } catch (err) {
    console.warn('[playlist-import] request failed', err);
    return { ok: false, failure: { message: 'Сервер импорта недоступен', reason: 'NETWORK_ERROR' } };
  }

  if (!res.ok) {
    const data: unknown = await res.json().catch(() => null);
    const failure = readFailure(data);
    console.warn(`[playlist-import] ${res.status} ${failure.reason} for ${url}`);
    return { ok: false, failure };
  }

  const data: unknown = await res.json();
  if (!isRemotePlaylist(data)) {
    return { ok: false, failure: { message: 'Неожиданный ответ сервера', reason: 'BAD_RESPONSE' } };
  }

  const tracks: PlaylistExportTrack[] = [];
  for (const t of data.tracks) {
    if (typeof t.title !== 'string' || !t.title) continue;
    tracks.push({
      artist: t.artist || '',
      title: t.title,
      album: t.album,
      duration: t.duration,
    });
  }

  if (tracks.length === 0) {
    return { ok: false, failure: { message: 'В плейлисте нет треков', reason: 'EMPTY_PLAYLIST' } };
  }

  return { ok: true, playlist: { name: data.name?.trim() || 'Импортированный плейлист', tracks } };
}

export async function parseSpotifyPlaylist(_url: string): Promise<RemotePlaylistResult> {
  // Требуется API Spotify, публичного доступа нет
  return { ok: false, failure: { message: 'Spotify ещё не поддерживается', reason: 'NOT_IMPLEMENTED' } };
}

export async function parseYouTubePlaylist(_url: string): Promise<RemotePlaylistResult> {
  // Требуется API YouTube, публичного доступа нет
  return { ok: false, failure: { message: 'YouTube ещё не поддерживается', reason: 'NOT_IMPLEMENTED' } };
}

export async function parseYandexPlaylist(url: string): Promise<RemotePlaylistResult> {
  return fetchRemotePlaylist(url);
}

export async function parseSberZvukPlaylist(url: string): Promise<RemotePlaylistResult> {
  return fetchRemotePlaylist(url);
}
