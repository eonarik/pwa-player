// src/stores/library/store/reconcile.ts

import type { FolderId, TrackId } from '@/types/ids';
import type { LibraryRefs } from './state';
import { isFolderSource } from '@/services/library/selectors';
import { logger } from '@/utils/logger';

export function createLibraryReconcile(refs: LibraryRefs) {
  const { tracks, folders } = refs;

  /**
   * Синхронизация связей `folder.trackIds` <-> `source.folderId`.
   *
   * Ответственности разделены:
   * - reconcile только чинит индекс folder.trackIds и чистит cloud-source,
   *   указывающий на несуществующую папку (такой источник не играбелен);
   * - локальный файл (есть handle) играбелен сам по себе, его folderId -
   *   вторичная индексная связь, поэтому local-source никогда не удаляем;
   * - сиротство трека (нет persistent-source) решает cleanupOrphanTracks;
   * - физическое исчезновение файла - scanDownloads/manage, отключение
   *   плагина - removeBySource.
   *
   * НЕ удаляет треки. Только чинит связи.
   */
  function reconcileFolderTrackIds(): void {
    // 1. Чистим cloud-source с битым folderId. local не трогаем.
    for (const track of Object.values(tracks.value)) {
      const nextSources = track.sources.filter((s) => {
        if (s.kind !== 'cloud') return true;
        if (!s.folderId || folders.value[s.folderId]) return true;
        logger.warn(
          `[reconcile] track "${track.title}" has cloud source in unknown folder "${s.folderId}", removing source`,
        );
        return false;
      });

      if (nextSources.length !== track.sources.length) {
        tracks.value[track.id] = { ...track, sources: nextSources };
      }
    }

    // 2. Индекс folderId -> trackId за один проход по трекам.
    //    Раньше для каждой папки обходили все треки: O(папки x треки).
    const trackIdsByFolder = new Map<FolderId, TrackId[]>();
    for (const track of Object.values(tracks.value)) {
      const foldersOfTrack = new Set<FolderId>();
      for (const source of track.sources) {
        if (!isFolderSource(source) || !source.folderId) continue;
        if (foldersOfTrack.has(source.folderId)) continue;
        foldersOfTrack.add(source.folderId);

        const bucket = trackIdsByFolder.get(source.folderId);
        if (bucket) bucket.push(track.id);
        else trackIdsByFolder.set(source.folderId, [track.id]);
      }
    }

    // 3. Перезаписываем trackIds только там, где порядок или состав изменились.
    for (const folder of Object.values(folders.value)) {
      const nextTrackIds = trackIdsByFolder.get(folder.id) ?? [];
      const currentIds = folder.trackIds;

      const same = currentIds.length === nextTrackIds.length && currentIds.every((id, i) => id === nextTrackIds[i]);
      if (same) continue;

      folders.value[folder.id] = { ...folder, trackIds: nextTrackIds };
    }
  }

  return { reconcileFolderTrackIds };
}
