// src/composables/useTrackDisplay.ts

import { computed, type Ref } from 'vue';
import { storeToRefs } from 'pinia';
import { useUiSettingsStore } from '@/stores/uiSettings';
import { getPluginName } from '@/plugins/lookup';
import type { Track, CloudTrackSource, LocalTrackSource } from '@/types/track';

export function useTrackDisplay(track: Ref<Track | null | undefined>) {
  const uiSettings = useUiSettingsStore();
  const { showSource } = storeToRefs(uiSettings);

  const hasArtist = computed(() => Boolean(track.value?.artist?.trim()));
  const title = computed(() => track.value?.title ?? '');

  /**
   * Последние N папок пути источника, без имени файла.
   */
  const PATH_TAIL_SECTIONS = 3;

  function extractPathTail(source: CloudTrackSource | LocalTrackSource): string {
    const raw = source.kind === 'cloud' ? source.remotePath : (source as LocalTrackSource).relativePath ?? '';
    if (!raw) return '';
    // Отбрасываем имя файла (последняя секция после последнего '/')
    const lastSlash = raw.lastIndexOf('/');
    const pathWithoutFile = lastSlash > 0 ? raw.slice(0, lastSlash) : '';
    if (!pathWithoutFile) return '';
    const parts = pathWithoutFile.split('/').filter(Boolean);
    if (parts.length === 0) return '';
    return '…/' + parts.slice(-PATH_TAIL_SECTIONS).join('/');
  }

  const subtitle = computed(() => {
    const t = track.value;
    if (!t) return '';
    if (!showSource.value) return '';

    const pluginNames = new Set<string>();
    for (const s of t.sources) {
      // cloud/local с путём показывают хвост пути, остальные — имя плагина.
      if (s.kind === 'cloud' || s.kind === 'local') {
        const tail = extractPathTail(s);
        if (tail) {
          pluginNames.add(tail);
          continue;
        }
      }
      pluginNames.add(getPluginName(s.pluginId));
    }
    if (pluginNames.size === 0) return '';
    return Array.from(pluginNames).join(', ');
  });

  const hasSubtitle = computed(() => subtitle.value.length > 0);

  return { showSource, hasArtist, title, subtitle, hasSubtitle };
}
