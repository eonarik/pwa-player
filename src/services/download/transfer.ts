// src/services/download/transfer.ts

import type { CloudTrackSource, Track, TrackSource } from '@/types/track';
import { newTrackSourceId } from '@/types/ids';
import { getPlugins, isLinearContent, isLiveStream, loadPlugin, pluginCanDownload, pluginIdFromSource } from '@/plugins/registry';
import { createPluginContext } from '@/plugins/context';
import { createLibraryWriter } from '@/stores/library';
import { localFiles } from '@/services/localFiles';
import { UploadConflictError } from '@/shared/upload';
import { DownloadError } from './types';
import { uploadConflictService } from './uploadConflict';
import type { DownloadTarget } from './target';

type CloudTarget = Extract<DownloadTarget, { kind: 'cloud' }>;

/** Имя файла для переноса: "{artist} - {title}.mp3". */
export function baseFileName(track: Pick<Track, 'artist' | 'title'>): string {
  const sanitize = (s: string): string =>
    s
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const artist = sanitize(track.artist) || 'Unknown';
  const title = sanitize(track.title) || 'Track';
  return `${artist} - ${title}.mp3`;
}

/** "song.mp3" + 2 -> "song-2.mp3". */
export function withSuffix(fileName: string, index: number): string {
  if (index <= 1) return fileName;
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return `${fileName}-${index}`;
  return `${fileName.slice(0, dot)}-${index}${fileName.slice(dot)}`;
}

/**
 * Источник байтов для переноса: только файл (cloud либо локальный).
 *
 * Стрим в расчёт не берётся: у стримингового плагина `canDownload: false`,
 * байты стрима в файл не материализуем. Линейный контент (радио, подкасты)
 * тоже не переносится.
 */
export function pickTransferSource(track: Track): TrackSource | null {
  const movable = track.sources.filter((s) => {
    const pluginId = pluginIdFromSource(s.pluginId);
    return !isLiveStream(pluginId) && !isLinearContent(pluginId);
  });
  return movable.find((s) => s.kind === 'cloud') ?? movable.find((s) => s.kind === 'local') ?? null;
}

/**
 * Cloud-источник, который умеет скачивать свой плагин: первый источник с
 * `canDownload: true` в порядке приоритета трека.
 *
 * Трек в плейлисте может приходить из нескольких плагинов (стрим Звука +
 * файл на Диске), поэтому скачиваем не `sources[0]`, а тот источник, чей
 * плагин поддерживает `downloadTrack`. Стрим-источники не подходят: у
 * стриминговых плагинов `canDownload: false`.
 */
export function pickDownloadSource(track: Track): { pluginId: string; source: CloudTrackSource } | null {
  for (const source of track.sources) {
    if (source.kind !== 'cloud') continue;
    const pluginId = pluginIdFromSource(source.pluginId);
    if (pluginCanDownload(pluginId)) return { pluginId, source };
  }
  return null;
}

/** Читает байты источника: локальный файл, cloud-ссылку или стрим-URL. */
export async function readSourceBlob(track: Track, source: TrackSource): Promise<Blob> {
  if (source.kind === 'local') {
    return localFiles().read(source.ref);
  }

  const plugin = await loadPlugin(pluginIdFromSource(source.pluginId));
  const url =
    source.kind === 'cloud'
      ? (plugin.buildDownloadUrl?.(track, source) ?? plugin.buildStreamUrl(source))
      : plugin.buildStreamUrl(source);

  const res = await fetch(url);
  if (!res.ok) {
    throw new DownloadError(res.status, `Не удалось получить звук (${res.status})`);
  }
  return res.blob();
}

function buildCloudSource(target: CloudTarget, remotePath: string): CloudTrackSource {
  const manifest = getPlugins().find((m) => m.id === target.pluginId);
  return {
    id: newTrackSourceId(),
    pluginId: target.pluginId,
    priority: manifest?.sourcePriority ?? 20,
    kind: 'cloud',
    remotePath,
    folderId: target.folderId,
  };
}

/**
 * Добавляет cloud-source назначения к треку.
 * Совпадающий remotePath того же плагина — no-op (повторный перенос).
 */
export function attachCloudSource(track: Track, source: CloudTrackSource): void {
  const exists = track.sources.some(
    (s) =>
      s.kind === 'cloud' &&
      pluginIdFromSource(s.pluginId) === pluginIdFromSource(source.pluginId) &&
      s.remotePath === source.remotePath,
  );
  if (exists) return;

  const nextSources = [...track.sources, source].sort((a, b) => a.priority - b.priority);
  createLibraryWriter().updateTrackSources(track.id, nextSources);
}

export interface TransferOptions {
  /** Готовое имя файла (например, из поиска кандидатов). */
  fileName?: string;
  /** Готовые байты (например, из стриминга). Иначе читаем из источника трека. */
  blob?: Blob;
  signal?: AbortSignal;
}

export interface TransferResult {
  path: string;
  source: CloudTrackSource;
  /** Имя, под которым файл реально лёг (может отличаться при «Переименовать»). */
  fileName: string;
}

/**
 * Переносит трек в облачную папку назначения.
 *
 * Возвращает null, если пользователь отменил конфликт имён.
 * 409 от сервера превращается в `UploadConflictError`, который мы
 * превращаем в вопрос пользователю.
 */
export async function transferTrackToCloud(
  track: Track,
  target: CloudTarget,
  options: TransferOptions = {},
): Promise<TransferResult | null> {
  const source = options.blob ? null : pickTransferSource(track);
  if (!options.blob && !source) {
    throw new Error(`Трек "${track.title}" нечего переносить`);
  }

  const plugin = await loadPlugin(target.pluginId);
  if (!plugin.uploadFile) {
    throw new Error(`Плагин "${target.pluginId}" не принимает файлы`);
  }

  const context = createPluginContext(target.pluginId);
  const blob = options.blob ?? (await readSourceBlob(track, source!));
  const baseName = options.fileName ?? baseFileName(track);

  let fileName = baseName;
  for (let attempt = 0; attempt < 50; attempt++) {
    options.signal?.throwIfAborted();

    try {
      const uploaded = await plugin.uploadFile(context, target.parentPath, fileName, blob);
      return { path: uploaded.path, source: buildCloudSource(target, uploaded.path), fileName };
    } catch (err) {
      if (!(err instanceof UploadConflictError)) throw err;

      const choice = await uploadConflictService.resolve(fileName, target.folderName);
      if (choice === 'cancel') return null;

      if (choice === 'overwrite') {
        const uploaded = await plugin.uploadFile(context, target.parentPath, fileName, blob, {
          overwrite: true,
        });
        return { path: uploaded.path, source: buildCloudSource(target, uploaded.path), fileName };
      }

      fileName = withSuffix(baseName, attempt + 2);
    }
  }

  throw new Error('Не удалось подобрать свободное имя файла');
}
