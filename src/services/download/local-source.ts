// src/services/download/local-source.ts

import type { Track, TrackSource } from '@/types/track';
import type { LocalFileRef } from '@/types/localRef';
import { createLibraryWriter } from '@/stores/library';
import { newTrackSourceId, type FolderId } from '@/types/ids';

/**
 * Скачанный файл становится локальным источником трека: он добавляется с
 * приоритетом 10 (локальный выигрывает), остальные источники сохраняются,
 * порядок пересобирается по priority.
 *
 * `folderId` - папка-источник (cloud), откуда скачан файл. Для офлайн-копий
 * стриминговых треков папки нет - тогда folderId не задаём: локальный файл
 * играбелен по ссылке, reconcile его не чистит (проверяет только cloud).
 *
 * Вынесено из `single-track`, чтобы `local-save` и `single-track` не зацикливались.
 */
export function attachLocalSource(
  track: Track,
  pluginId: string,
  folderId: FolderId | undefined,
  ref: LocalFileRef,
): void {
  const localSource: TrackSource = {
    id: newTrackSourceId(),
    pluginId,
    priority: 10,
    kind: 'local',
    ref,
    ...(folderId ? { folderId } : {}),
  };

  const nextSources = [localSource, ...track.sources.filter((s) => s.kind !== 'local')].sort(
    (a, b) => a.priority - b.priority,
  );

  createLibraryWriter().updateTrackSources(track.id, nextSources);
}
