// src/services/playlists/ImportService.ts

import { usePlaylistsStore } from '@/stores/playlists';
import { useLibraryStore, createLibraryWriter } from '@/stores/library';
import { useUiSettingsStore } from '@/stores/uiSettings';
import { findBestMatch } from '@/services/playlists/PlaylistMatcher';
import { merge, apply, buildLibraryIndex, saveCachesForPlugins } from '@/services/library/TrackMerger';
import {
  detectPlaylistFormat,
  parseM3U,
  parseJSON,
  parseSpotifyPlaylist,
  parseYouTubePlaylist,
  parseYandexPlaylist,
  parseSberZvukPlaylist,
  type PlaylistFormat,
  type RemotePlaylistResult,
} from '@/utils/playlistParser';
import { decodeBlueprint, type BlueprintData } from '@/utils/playlistBlueprint';
import type { PlaylistExportTrack } from '@/types/collection';
import type { PlaylistId, TrackId } from '@/types/ids';

export interface ImportStats {
  total: number;
  exact: number;
  fuzzy: number;
  unmatched: number;
}

export interface ImportResult {
  playlistId: PlaylistId;
  playlistName: string;
  stats: ImportStats;
}

export interface ParsedPlaylist {
  name: string;
  tracks: PlaylistExportTrack[];
}

/** Результат распознавания: успех либо причина, по которой импорт невозможен. */
export type ParseResult =
  | { ok: true; playlist: ParsedPlaylist }
  | { ok: false; message: string; reason: string };

type RemoteParser = (url: string) => Promise<RemotePlaylistResult>;

const MAX_NAME_SUFFIX = 999;

const REMOTE_PARSERS: Partial<Record<PlaylistFormat, RemoteParser>> = {
  spotify: parseSpotifyPlaylist,
  youtube: parseYouTubePlaylist,
  yandex: parseYandexPlaylist,
  sberzvuk: parseSberZvukPlaylist,
};

function failure(message: string, reason: string): ParseResult {
  return { ok: false, message, reason };
}

/**
 * Распознаёт сырой текст и возвращает нормализованный плейлист.
 * Поддерживает CUEI1:, M3U, JSON и ссылки внешних сервисов.
 * При неудаче возвращает причину, а не пустое значение.
 */
export async function parsePlaylistText(
  text: string,
  fallbackName = 'Импортированный плейлист',
): Promise<ParseResult> {
  const trimmed = text.trim();
  if (!trimmed) return failure('Пустой ввод', 'EMPTY_INPUT');

  // 1. Blueprint (CUEI1:)
  if (trimmed.startsWith('CUEI1:')) {
    const blueprint = await decodeBlueprint(trimmed);
    if (!blueprint) return failure('Не удалось прочитать код CUEI1', 'BAD_BLUEPRINT');
    return { ok: true, playlist: blueprintToParsed(blueprint, fallbackName) };
  }

  // 2. Внешние сервисы (Spotify, YouTube, Яндекс Музыка, СберЗвук)
  const format = detectPlaylistFormat(trimmed);
  const remoteParser = format ? REMOTE_PARSERS[format] : undefined;
  if (remoteParser) {
    const result = await remoteParser(trimmed);
    if (!result.ok) return failure(result.failure.message, result.failure.reason);
    return { ok: true, playlist: result.playlist };
  }

  // 3. M3U / JSON
  if (format === 'json') {
    const parsed = parseJSON(trimmed);
    if (!parsed) return failure('JSON не похож на плейлист CUEI', 'BAD_JSON');
    return { ok: true, playlist: { name: parsed.name || fallbackName, tracks: parsed.tracks } };
  }
  if (format === 'm3u') {
    const parsed = parseM3U(trimmed);
    if (parsed.length === 0) return failure('В M3U нет треков', 'EMPTY_PLAYLIST');
    return { ok: true, playlist: { name: fallbackName, tracks: parsed } };
  }

  return failure('Неизвестный формат', 'UNKNOWN_FORMAT');
}

function blueprintToParsed(bp: BlueprintData, fallbackName: string): ParsedPlaylist {
  return {
    name: bp.n?.trim() || fallbackName,
    tracks: bp.tr.map((t) => ({
      artist: t.a || '',
      title: t.t || 'Unknown Title',
      album: t.al,
      duration: t.d,
      path: undefined,
    })),
  };
}

/**
 * Имена плейлистов, занятые в библиотеке (нормализованные: trim + lowerCase).
 */
function takenNames(): Set<string> {
  return new Set(usePlaylistsStore().sortedPlaylists.map((p) => p.name.trim().toLowerCase()));
}

/**
 * Подбирает свободное имя: «Имя (2)», «Имя (3)» и так далее.
 * Занятым считается любое имя, включая само исходное.
 */
export function uniquePlaylistName(name: string, taken: Set<string> = takenNames()): string {
  const base = name.trim() || 'Новый плейлист';
  if (!taken.has(base.toLowerCase())) return base;

  for (let i = 2; i <= MAX_NAME_SUFFIX; i++) {
    const candidate = `${base} (${i})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} (${Date.now()})`;
}

/**
 * Создаёт плейлист из распарсенных треков.
 * При коллизии имени создаётся новый плейлист с суффиксом, а не слияние со старым.
 * Пытается найти точные и fuzzy-совпадения в библиотеке.
 * Если не находит — создаёт виртуальный трек (pluginId='imported', пустые sources).
 */
export async function importPlaylist(parsed: ParsedPlaylist): Promise<ImportResult> {
  const playlists = usePlaylistsStore();
  const library = useLibraryStore();
  const uiSettings = useUiSettingsStore();
  const writer = createLibraryWriter();

  const playlistId = playlists.createPlaylist(uniquePlaylistName(parsed.name));
  const playlist = playlists.getPlaylist(playlistId);
  if (!playlist) {
    throw new Error('[import] failed to create playlist');
  }

  const allTracks = Object.values(library.tracks);
  const libraryIndex = buildLibraryIndex(allTracks);
  const threshold = uiSettings.playlistMatchThreshold;

  const stats: ImportStats = {
    total: parsed.tracks.length,
    exact: 0,
    fuzzy: 0,
    unmatched: 0,
  };

  const trackIdsSet = new Set<TrackId>();
  const pluginIdsToSave = new Set<string>();

  for (const t of parsed.tracks) {
    const incomingArtist = (t.artist || '').trim();
    const incomingTitle = (t.title || '').trim();

    if (!incomingTitle) continue;

    const exactMatch = allTracks.find(
      (libTrack) =>
        libTrack.title.toLowerCase().trim() === incomingTitle.toLowerCase() &&
        libTrack.artist.toLowerCase().trim() === incomingArtist.toLowerCase(),
    );

    if (exactMatch) {
      stats.exact++;
      trackIdsSet.add(exactMatch.id);
      continue;
    }

    const bestMatch = findBestMatch(t, libraryIndex, threshold);
    if (bestMatch.track) {
      stats.fuzzy++;
      trackIdsSet.add(bestMatch.track.id);
      continue;
    }

    stats.unmatched++;

    const dummySource = {
      pluginId: 'imported',
      priority: 999,
      kind: 'streaming' as const,
      url: '',
    };

    const mergeResult = merge(
      {
        artist: incomingArtist,
        title: incomingTitle,
        album: t.album || '',
        coverUrl: null,
        hasId3Tags: false,
        source: dummySource,
      },
      {
        libraryIndex,
        existingAlbums: Object.values(library.albums),
        threshold,
      },
    );

    const pid = apply(mergeResult, { writer });
    if (pid) pluginIdsToSave.add(pid);

    const artistKey = (mergeResult.track.artist || '').trim().toLowerCase();
    const list = libraryIndex.get(artistKey) || [];
    if (!list.some((tr) => tr.id === mergeResult.track.id)) {
      list.push(mergeResult.track);
      libraryIndex.set(artistKey, list);
    }

    trackIdsSet.add(mergeResult.track.id);
  }

  if (pluginIdsToSave.size > 0) {
    await saveCachesForPlugins(Array.from(pluginIdsToSave));
  }

  playlist.trackIds = Array.from(trackIdsSet);
  playlist.updatedAt = Date.now();
  playlists.save();

  return { playlistId, playlistName: playlist.name, stats };
}
