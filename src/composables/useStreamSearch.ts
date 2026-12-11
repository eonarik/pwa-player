// src/composables/useStreamSearch.ts
//
// Открывает универсальную модалку поиска треков в стримингах.
// Ядро не знает конкретных плагинов: доступность определяет getStreamingPlugins().

import { computed } from 'vue';
import { modalService } from '@/services/ui/ModalService';
import { getStreamingPlugins } from '@/plugins/searchStreams';
import StreamSearchModal from '@/components/streamSearch/StreamSearchModal.vue';
import type { Track } from '@/types/track';

export function useStreamSearch() {
  const hasStreamingPlugins = computed(() => getStreamingPlugins().length > 0);

  function openStreamSearch(tracks: Track[]): void {
    if (tracks.length === 0 || !hasStreamingPlugins.value) return;

    void modalService.show({
      title: 'Поиск в стримингах',
      type: 'custom',
      component: StreamSearchModal,
      props: { tracks },
      disableBackdropClose: false,
    });
  }

  return { hasStreamingPlugins, openStreamSearch };
}
