// src/services/download/local-save.ts

import type { CloudTrackSource, Track } from '@/types/track';
import type { LocalFileRef } from '@/types/localRef';
import { downloadSpaceService } from './DownloadSpaceService';
import { pickTransferSource, readSourceBlob, baseFileName } from './transfer';
import { downloadBlobToFile } from './downloadBlobToFile';
import { attachLocalSource } from './local-source';
import { pluginIdFromSource } from '@/plugins/registry';
import { logger } from '@/utils/logger';

export interface LocalSaveOptions {
  signal?: AbortSignal;
  onProgress?: (written: number, total: number) => void;
}

export interface LocalSaveResult {
  ref: LocalFileRef;
  fileName: string;
}

/**
 * Локальное сохранение трека: читает blob из любого источника (cloud/streaming)
 * и записывает в скачанную папку.
 *
 * Если трек уже имеет локальный источник — no-op (возвращает текущий handle).
 * Ядро не знает конкретных плагинов: источник определяется контрактом
 * `pickTransferSource`, а запись идёт через общий `downloadBlobToFile`.
 */
export async function downloadToLocal(track: Track, options: LocalSaveOptions = {}): Promise<LocalSaveResult | null> {
  // Уже скачан
  const hasLocal = track.sources.some((s) => s.kind === 'local');
  if (hasLocal) {
    const localSource = track.sources.find((s) => s.kind === 'local');
    if (localSource?.kind === 'local') {
      return { ref: localSource.ref, fileName: '' };
    }
  }

  const source = pickTransferSource(track);
  if (!source) {
    logger.warn(`[local-save] no transfer source for "${track.title}"`);
    return null;
  }

  const pluginId = pluginIdFromSource(source.pluginId);
  const targetDir = await downloadSpaceService.getPluginDir(pluginId);
  const blob = await readSourceBlob(track, source);
  const fileName = baseFileName(track);

  const result = await downloadBlobToFile(blob, {
    targetDir,
    relativePath: fileName,
    signal: options.signal,
    onProgress: options.onProgress,
  });

  // folderId берём из облачного источника того же плагина, если он есть.
  // Для streaming-only треков папки-источника нет - local-source прикрепляется
  // без folderId: файл играбелен по ссылке, reconcile его не чистит.
  const cloudSource = track.sources.find(
    (s): s is CloudTrackSource => s.kind === 'cloud' && pluginIdFromSource(s.pluginId) === pluginId,
  );
  attachLocalSource(track, pluginId, cloudSource?.folderId, result.ref);

  return { ref: result.ref, fileName };
}
