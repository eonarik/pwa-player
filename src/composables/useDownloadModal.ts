// src/composables/useDownloadModal.ts
//
// Открывает модалку пакетного скачивания треков.
// Ядро не знает конкретных плагинов: назначение выбирается через
// DownloadDestinationPicker (контракты uploadFile / canDownload).

import { modalService } from '@/services/ui/ModalService';
import { pickDownloadSourcePlugin } from '@/services/download/batch';
import { hasLocalSource } from '@/services/library/selectors';
import DownloadModal from '@/components/download/DownloadModal.vue';
import type { Track } from '@/types/track';

export function useDownloadModal() {
  const hasDownloadable = (tracks: Track[]): boolean =>
    tracks.some((t) => pickDownloadSourcePlugin(t) !== null);

  const hasPending = (tracks: Track[]): boolean =>
    tracks.some((t) => !hasLocalSource(t));

  function open(tracks: Track[]): void {
    if (tracks.length === 0) return;

    void modalService.show({
      title: 'Скачать треки',
      type: 'custom',
      component: DownloadModal,
      props: { tracks },
      disableBackdropClose: false,
    });
  }

  return { hasDownloadable, hasPending, open };
}
