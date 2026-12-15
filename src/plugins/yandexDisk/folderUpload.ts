// src/plugins/yandexDisk/folderUpload.ts

import type { FolderId } from '@/types/ids';
import type { FolderActionContext, FolderActionResult, PluginFolderAction } from '../types';
import { PLUGIN_ID } from './constants';
import { yandexDiskService } from './YandexDiskService';
import { uploadConflictService } from '@/services/download/uploadConflict';
import { uploadWithConflict } from '@/services/download/uploadWithConflict';
import { modalService } from '@/services/ui/ModalService';
import { toastService } from '@/services/ui/ToastService';
import UploadFilesModal from '../shared/UploadFilesModal.vue';
import { logger } from '@/utils/logger';

/** Лимит сервера: файл больше 30 МБ не отправляем и предупреждаем сразу. */
export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

export interface UploadFilesActionDeps {
  /** Edit-mode плагина: без него действие не показываем. */
  isEditMode: () => boolean;
  /** Force-скан папки: загруженные файлы должны попасть в library. */
  scanFolder: (folderId: FolderId) => Promise<void>;
}

/** Защита от повторного запуска, пока идёт модалка или батч. */
let isUploading = false;

const MAX_MB = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));

async function pickFiles(folderName: string): Promise<File[]> {
  const picked = await modalService
    .show<File[] | null>({
      title: 'Загрузить файлы',
      type: 'custom',
      component: UploadFilesModal,
      props: { folderName },
      disableBackdropClose: true,
    })
    .catch(() => null);

  return picked ?? [];
}

export function createUploadFilesAction(deps: UploadFilesActionDeps): PluginFolderAction {
  return {
    id: 'disk-upload-files',
    label: 'Загрузить файлы',
    icon: 'arrow-up',
    tooltip: 'Загрузить файлы с устройства в эту папку',
    shouldShow: (folder) => folder.pluginId === PLUGIN_ID && deps.isEditMode(),
    run: async ({ folder }: FolderActionContext): Promise<FolderActionResult> => {
      if (isUploading) return { kind: 'noop' };

      isUploading = true;
      try {
        const picked = await pickFiles(folder.name);
        if (picked.length === 0) return { kind: 'noop' };

        let uploaded = 0;
        let cancelled = false;

        uploadConflictService.beginBatch();
        try {
          for (const file of picked) {
            if (file.size > MAX_UPLOAD_BYTES) {
              toastService.error(`Файл «${file.name}» больше ${MAX_MB} МБ`);
              continue;
            }

            try {
              const result = await uploadWithConflict({
                uploadFile: (fileName, uploadOptions) =>
                  yandexDiskService.uploadFile(folder.urlPath, fileName, file, uploadOptions),
                baseName: file.name,
                folderName: folder.name,
              });

              if (!result) {
                // Отмена в конфликте останавливает весь батч: уже
                // загруженные файлы остаются на диске.
                cancelled = true;
                break;
              }

              uploaded += 1;
            } catch (err) {
              logger.error('[yandex-disk] upload file failed', err);
              toastService.error(
                err instanceof Error ? err.message : `Не удалось загрузить «${file.name}»`,
              );
            }
          }
        } finally {
          uploadConflictService.endBatch();
        }

        if (uploaded > 0) {
          await deps.scanFolder(folder.id).catch((err: unknown) => {
            logger.error('[yandex-disk] rescan after upload failed', err);
          });
          toastService.success(`Загружено файлов: ${uploaded}`);
        }

        if (cancelled) {
          toastService.info('Загрузка остановлена');
        }

        return { kind: 'noop' };
      } finally {
        isUploading = false;
      }
    },
  };
}
