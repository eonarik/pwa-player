// src/stores/player/actions/navigation.ts

import { audioService } from '@/services/audio/AudioService';
import { resolveTrackSource } from '@/services/audio/resolveTrackSource';
import { toastService } from '@/services/ui/ToastService';
import { AuthError } from '@/services/api/errors';
import { metadataService } from '@/services/metadata/MetadataService';
import { isLiveStream } from '@/plugins/registry';
import { useLibraryStore } from '@/stores/library';
import { useUiSettingsStore } from '@/stores/uiSettings';
import { sortSourcesForPlayback } from '../sourcePriority';
import { shuffleArray, findPlayableIndex, findFirstPlayableIndex } from '../playerHelpers';
import type { PlayerActionsRefs } from './types';
import type { Helpers } from './helpers';
import type { Errors } from './errors';
import type { TrackSource } from '@/types/track';
import { logger } from '@/utils/logger';

export function createNavigation(refs: PlayerActionsRefs, helpers: Helpers, errors: Errors) {
  const {
    queue,
    originalQueue,
    currentIndex,
    currentTrack,
    duration,
    currentTime,
    repeatMode,
    shuffle,
    playbackVersion,
  } = refs;
  const { shouldSkipAuto } = helpers;
  const { handleAuthError, skipToNextOnError } = errors;

  /** Источники в порядке воспроизведения, без выключенных плагинов. */
  function playbackSources(sources: readonly TrackSource[]): TrackSource[] {
    const ui = useUiSettingsStore();
    return sortSourcesForPlayback(sources, ui.sourcePriorityOrder, (pluginId) =>
      ui.isSourcePriorityEnabled(pluginId),
    );
  }

  function stopOnError(): void {
    refs.isPlaying.value = false;
    audioService.pause();
  }

  async function playAt(index: number): Promise<void> {
    let track = queue.value[index];
    if (!track) return;

    playbackVersion.value++;

    let sortedSources = playbackSources(track.sources);

    // Авто-восстановление источника: если трек без источников (например,
    // виртуальный из плейлиста), пробуем найти метаданные (Звук → iTunes → Deezer).
    // Если найдено — applyCandidate от плагина добавит streaming-source.
    if (sortedSources.length === 0) {
      try {
        const result = await metadataService.fetchAndApply(track.id, undefined, true);
        if (result.status === 'applied') {
          const lib = useLibraryStore();
          const updated = lib.getTrack(track.id);
          if (updated && updated.sources.length > 0) {
            queue.value[index] = { ...track, ...updated };
            track = queue.value[index]!;
            sortedSources = playbackSources(track.sources);
          }
        }
      } catch (err) {
        logger.warn('[player] auto-restore source failed', err);
      }
    }

    if (sortedSources.length === 0) {
      toastService.error('Не удалось воспроизвести трек (все источники недоступны)');

      if (queue.value.length > 1 && useUiSettingsStore().autoSkipOnError) {
        skipToNextOnError();
      } else if (queue.value.length > 1) {
        stopOnError();
      } else {
        refs.isPlaying.value = false;
        audioService.pause();
        queue.value = [];
        originalQueue.value = [];
        currentIndex.value = -1;
        currentTrack.value = null;
        currentTime.value = 0;
        duration.value = 0;
      }
      return;
    }

    currentIndex.value = index;
    currentTrack.value = track;
    duration.value = 0;
    currentTime.value = 0;

    let lastError: Error | null = null;
    let authFailed = false;

    for (const source of sortedSources) {
      try {
        const resolved = await resolveTrackSource(track, source);
        audioService.load(resolved);
        await audioService.play();
        return;
      } catch (err) {
        if (err instanceof AuthError) {
          // Не выходим из цикла: другие источники могут быть живы
          // (например, yandexDisk с истёкшей сессией + zvuk streaming).
          handleAuthError(err, track, source.id);
          authFailed = true;
          lastError = err;
          continue;
        }
        lastError = err instanceof Error ? err : new Error(String(err));
        logger.warn(`[player] Source ${source.id} failed, trying next...`, err);
      }
    }

    if (authFailed) {
      // Все источники перебраны, ни один не заиграл, но среди падений был
      // AuthError — тост «Подключить?» уже показан, тишину не добавляем.
      logger.error('[player] All sources failed for track (auth)', track.id, lastError);
      return;
    }

    logger.error('[player] All sources failed for track', track.id, lastError);
    toastService.error('Не удалось воспроизвести трек (все источники недоступны)');

    if (useUiSettingsStore().autoSkipOnError) {
      skipToNextOnError();
    } else {
      stopOnError();
    }
  }

  function next(): void {
    if (queue.value.length === 0) return;
    if (currentTrack.value && isLiveStream(currentTrack.value.pluginId)) return;
    const nextIndex = findPlayableIndex(queue.value, currentIndex.value + 1, 1, shouldSkipAuto);
    if (nextIndex !== -1) {
      void playAt(nextIndex);
      return;
    }
    if (repeatMode.value === 'all') {
      const wrapIndex = findPlayableIndex(queue.value, 0, 1, shouldSkipAuto);
      if (wrapIndex !== -1) {
        void playAt(wrapIndex);
        return;
      }
    }
    if (shuffle.value) {
      const currentId = currentTrack.value?.id;
      const rest = queue.value.filter((t) => t.id !== currentId);
      const reshuffled = shuffleArray(rest);
      if (reshuffled.length > 0) {
        queue.value = reshuffled;
        const firstPlayable = findFirstPlayableIndex(reshuffled, 0, shouldSkipAuto);
        if (firstPlayable !== -1) {
          void playAt(firstPlayable);
          return;
        }
      }
    }
    refs.isPlaying.value = false;
    audioService.pause();
  }

  function prev(): void {
    if (queue.value.length === 0) return;
    if (currentTrack.value && isLiveStream(currentTrack.value.pluginId)) return;
    if (audioService.currentTime > 3) {
      audioService.seek(0);
      return;
    }
    const prevIndex = findPlayableIndex(queue.value, currentIndex.value - 1, -1, shouldSkipAuto);
    if (prevIndex !== -1) {
      void playAt(prevIndex);
      return;
    }
    if (repeatMode.value === 'all') {
      const wrapIndex = findPlayableIndex(queue.value, queue.value.length - 1, -1, shouldSkipAuto);
      if (wrapIndex !== -1) {
        void playAt(wrapIndex);
        return;
      }
    }
    audioService.seek(0);
  }

  function toggleShuffle(): void {
    shuffle.value = !shuffle.value;
    if (queue.value.length <= 1) return;

    const current = queue.value[currentIndex.value];
    if (!current) return;

    if (shuffle.value) {
      const rest = queue.value.filter((t) => t.id !== current.id);
      queue.value = [current, ...shuffleArray(rest)];
      currentIndex.value = 0;
    } else {
      queue.value = [...originalQueue.value];
      const newIndex = queue.value.findIndex((t) => t.id === current.id);
      currentIndex.value = newIndex !== -1 ? newIndex : 0;
    }
  }

  function handleTrackEnd(): void {
    if (repeatMode.value === 'one') {
      audioService.seek(0);
      audioService.play().catch(() => {});
      return;
    }
    next();
  }

  return {
    playAt,
    next,
    prev,
    toggleShuffle,
    handleTrackEnd,
  };
}

export type Navigation = ReturnType<typeof createNavigation>;
