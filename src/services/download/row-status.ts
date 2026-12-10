// src/services/download/row-status.ts

import type { Track } from '@/types/track';
import { hasDownloadSource, isInTarget } from './batch';
import type { DownloadTarget } from './target';
import type { DownloadRowStatus } from './types';

/**
 * Статус трека относительно назначения: уже в папке / нечего качать / готов.
 * Тот же критерий, что у батча (`selectDownloadable`), поэтому список в
 * `DownloadModal` не расходится с тем, что реально будет скачиваться.
 */
export function downloadRowStatus(track: Track, target: DownloadTarget): DownloadRowStatus {
  if (isInTarget(track, target)) return 'in-target';
  return hasDownloadSource(track, target) ? 'ready' : 'unavailable';
}
