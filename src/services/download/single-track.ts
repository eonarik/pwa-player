// src/services/download/single-track.ts

import type { Track } from '@/types/track';
import { loadPlugin } from '@/plugins/registry';
import { createPluginContext } from '@/plugins/context';
import { localFiles } from '@/services/localFiles';
import { downloadSpaceService } from './DownloadSpaceService';
import { DownloadError } from './types';
import { metadataWorkerService } from '../metadata/MetadataWorkerService';
import { metadataService } from '../metadata/MetadataService';
import { logger } from '@/utils/logger';
import type { ActiveDownloads } from './active-downloads';
import { resolveDownloadTarget } from './target';
import { attachCloudSource, pickDownloadSource, transferTrackToCloud } from './transfer';
import { attachLocalSource } from './local-source';

export const MAX_DOWNLOAD_ATTEMPTS = 3;

export interface SingleTrackOptions {
  active: ActiveDownloads;
  /** Задержка перед повтором (мс). В продакшене 2000, в тестах 0. */
  retryDelayMs: number;
}

export async function downloadTrackInternal(
  track: Track,
  externalSignal: AbortSignal | null,
  options: SingleTrackOptions,
): Promise<void> {
  const resolved = await resolveDownloadTarget();
  if (resolved.target.kind === 'cloud') {
    const abort = new AbortController();
    if (externalSignal) {
      if (externalSignal.aborted) throw new DOMException('Aborted', 'AbortError');
      externalSignal.addEventListener('abort', () => abort.abort(), { once: true });
    }
    options.active.begin(track.id, abort);
    try {
      const result = await transferTrackToCloud(track, resolved.target, { signal: abort.signal });
      if (result) attachCloudSource(track, result.source);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        logger.error(`[download] cloud transfer failed for "${track.title}"`, err);
      }
      throw err;
    } finally {
      options.active.finish(track.id);
    }
    return;
  }

  // Скачиваем тот источник, чей плагин поддерживает downloadTrack: в плейлисте
  // трек может приходить из нескольких плагинов (стрим + файл на Диске).
  // Уже скачан — выходим без действий.
  const hasLocal = track.sources.some((s) => s.kind === 'local');
  if (hasLocal) return;

  const picked = pickDownloadSource(track);
  if (!picked) {
    throw new Error(`Трек "${track.title}" не имеет скачиваемого источника`);
  }

  const { pluginId, source: cloudSource } = picked;
  const plugin = await loadPlugin(pluginId);
  if (!plugin.canDownload || !plugin.downloadTrack) {
    throw new Error(`Plugin "${pluginId}" does not support download`);
  }

  const targetDir = await downloadSpaceService.getPluginDir(pluginId);
  const pluginContext = createPluginContext(pluginId);

  const abort = new AbortController();
  if (externalSignal) {
    if (externalSignal.aborted) throw new DOMException('Aborted', 'AbortError');
    externalSignal.addEventListener('abort', () => abort.abort(), { once: true });
  }

  options.active.begin(track.id, abort);

  let attempt = 0;
  const { active, retryDelayMs } = options;

  try {
    while (attempt < MAX_DOWNLOAD_ATTEMPTS) {
      try {
        const result = await plugin.downloadTrack(pluginContext, track, cloudSource, {
          targetDir,
          signal: abort.signal,
          onProgress: (written: number, total: number) => {
            active.reportProgress(track.id, written, total);
          },
        });

        attachLocalSource(track, pluginId, cloudSource.folderId, result.ref);

        if (track.sources[0]?.kind !== 'local') {
          try {
            const file = await localFiles().read(result.ref);
            const parsed = await metadataWorkerService.parse(file);
            if (parsed && parsed.metadata.artist) {
              metadataService.applyFromFile(track.id, parsed.metadata, parsed.coverBlob);
            }
          } catch (err) {
            logger.warn('[download] failed to parse tags after download', err);
          }
        }

        if (plugin.saveCache) {
          await plugin.saveCache(pluginContext);
        }
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }

        const isBrokenFile = err instanceof DownloadError && (err.status === 404 || err.status === 410);
        if (isBrokenFile) {
          throw err;
        }

        attempt++;
        logger.warn(`[download] attempt ${attempt} failed for "${track.title}":`, err);

        if (attempt >= MAX_DOWNLOAD_ATTEMPTS) {
          throw err;
        }

        active.resetProgress(track.id);

        await retryDelay(retryDelayMs, abort.signal);
      }
    }
  } finally {
    active.finish(track.id);
  }
}

function retryDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}
