// src/composables/useTrackCapabilities.ts

import { computed, type Ref } from 'vue';
import type { Track } from '@/types/track';
import { isLinearContent, isLiveStream, isStreamingPlugin, pluginIdFromSource } from '@/plugins/registry';
import { pickDownloadSourcePlugin } from '@/services/download/batch';

/**
 * Что разрешено делать с треком. Всё выводится из плагина первого (приоритетного)
 * источника: у радио- и подкаст-плагинов свои ограничения на скачивание и метаданные.
 *
 * `canDownload` определяется не первым источником, а любым cloud-источником,
 * чей плагин умеет качать (`canDownload: true`): в плейлисте трек может быть
 * «солянкой» (стрим Звука + файл на Диске).
 */
export function useTrackCapabilities(track: Ref<Track>) {
  const primaryPluginId = computed(() =>
    track.value.sources[0] ? pluginIdFromSource(track.value.sources[0].pluginId) : '',
  );

  /** Линейный контент (радио/подкаст) — без реакций и ручной правки метаданных. */
  const isLinear = computed(() => isLinearContent(primaryPluginId.value));

  /** Прямой эфир — нельзя ни скачать, ни показать метаданные. */
  const isLive = computed(() => isLiveStream(primaryPluginId.value));

  /** Стриминг по URL — метаданные не редактируют, файлы не качают. */
  const isStreaming = computed(() => isStreamingPlugin(primaryPluginId.value));

  const canDownload = computed(() => pickDownloadSourcePlugin(track.value) !== null);

  return { primaryPluginId, isLinear, isLive, isStreaming, canDownload };
}
