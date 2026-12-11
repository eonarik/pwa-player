// src/services/download/batch.ts

import { ref, shallowRef, type Ref } from 'vue';
import type { Track } from '@/types/track';
import { pluginIdFromSource } from '@/plugins/registry';
import { pickDownloadSource, pickTransferSource } from './transfer';
import type { DownloadTarget } from './target';

export interface BatchResult {
  succeeded: number;
  failed: number;
  skipped: number;
  errors: Array<{ track: Track; message: string }>;
  aborted: boolean;
}

export interface BatchProgress {
  done: number;
  total: number;
  currentName: string;
}

/** Загрузка одного трека в составе батча. Бросает AbortError при отмене. */
export type DownloadOne = (track: Track, signal: AbortSignal) => Promise<void>;

/**
 * Трек уже лежит в назначении: локальный файл либо cloud-источник этой же
 * папки того же плагина. Используется и для фильтрации батча, и для статуса
 * трека в UI (`DownloadModal`), чтобы они не разъезжались.
 */
export function isInTarget(track: Track, target: DownloadTarget): boolean {
  if (target.kind === 'local') {
    return track.sources.some((s) => s.kind === 'local');
  }
  return track.sources.some(
    (s) =>
      s.kind === 'cloud' &&
      pluginIdFromSource(s.pluginId) === target.pluginId &&
      s.folderId === target.folderId,
  );
}

/** Есть ли у трека источник, скачиваемый его плагином (cloud-источник с canDownload). */
export function pickDownloadSourcePlugin(track: Track): string | null {
  return pickDownloadSource(track)?.pluginId ?? null;
}

/** Есть ли переносимый источник байтов (cloud|local, без стрима). */
export function hasTransferableSource(track: Track): boolean {
  return pickTransferSource(track) !== null;
}

/**
 * Есть ли у трека источник байтов для данного назначения:
 * - локальная папка: cloud-источник плагина с `canDownload`;
 * - облачная папка: переносимый файл (cloud|local).
 */
export function hasDownloadSource(track: Track, target: DownloadTarget): boolean {
  return target.kind === 'local' ? pickDownloadSourcePlugin(track) !== null : hasTransferableSource(track);
}

/**
 * Скачиваем ли трек в данное назначение: есть чем качать и его ещё нет в
 * назначении.
 */
export function isDownloadable(track: Track, target: DownloadTarget): boolean {
  return hasDownloadSource(track, target) && !isInTarget(track, target);
}

/**
 * Треки, подлежащие переносу в выбранное назначение.
 */
export function selectDownloadable(tracks: Track[], target: DownloadTarget = { kind: 'local' }): Track[] {
  return tracks.filter((track) => isDownloadable(track, target));
}

function emptyResult(skipped = 0): BatchResult {
  return { succeeded: 0, failed: 0, skipped, errors: [], aborted: false };
}

export interface BatchRunner {
  readonly isBatchDownloading: Ref<boolean>;
  readonly batchProgress: Ref<BatchProgress | null>;
  downloadMany(tracks: Track[], target?: DownloadTarget): Promise<BatchResult>;
  cancelBatch(): void;
}

/**
 * Последовательная пакетная загрузка. Параллельная не делается намеренно:
 * качаем по одному, чтобы не создавать нагрузку на диск и облако.
 */
export function createBatchRunner(downloadOne: DownloadOne): BatchRunner {
  const isBatchDownloading = ref(false);
  const batchProgress = shallowRef<BatchProgress | null>(null);
  let batchAbort: AbortController | null = null;

  function cancelBatch(): void {
    batchAbort?.abort();
  }

  async function downloadMany(tracks: Track[], target: DownloadTarget = { kind: 'local' }): Promise<BatchResult> {
    // Повторный запуск игнорируется: идёт только один батч за раз.
    if (isBatchDownloading.value) return emptyResult();

    const toDownload = selectDownloadable(tracks, target);
    const skipped = tracks.length - toDownload.length;
    if (toDownload.length === 0) return emptyResult(skipped);

    isBatchDownloading.value = true;
    batchProgress.value = { done: 0, total: toDownload.length, currentName: '' };
    batchAbort = new AbortController();

    const errors: BatchResult['errors'] = [];
    let succeeded = 0;
    let aborted = false;

    const report = (currentName: string): void => {
      batchProgress.value = { done: succeeded + errors.length, total: toDownload.length, currentName };
    };

    try {
      for (const track of toDownload) {
        if (batchAbort.signal.aborted) {
          aborted = true;
          break;
        }

        report(track.title);

        try {
          await downloadOne(track, batchAbort.signal);
          succeeded++;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            aborted = true;
            break;
          }
          errors.push({ track, message: err instanceof Error ? err.message : String(err) });
        }

        report(track.title);
      }
    } finally {
      isBatchDownloading.value = false;
      batchProgress.value = null;
      batchAbort = null;
    }

    return { succeeded, failed: errors.length, skipped, errors, aborted };
  }

  return { isBatchDownloading, batchProgress, downloadMany, cancelBatch };
}
