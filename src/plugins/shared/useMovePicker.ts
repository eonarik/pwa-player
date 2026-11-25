// src/plugins/shared/useMovePicker.ts

import { computed, ref } from 'vue';
import { modalService } from '@/services/ui/ModalService';
import type { FolderRef } from '@/types/folder';

export interface MovePickerResult {
  sourcePath: string;
  sourceName: string;
  /** Полный путь целевого ресурса (включая имя). */
  targetPath: string;
  /** Путь выбранной родительской папки ('' = корень). */
  targetParentPath: string;
}

export interface UseMovePickerDeps {
  /** id плагина. */
  pluginId: string;
  /** Все папки плагина. */
  folders: Record<string, FolderRef>;
}

/**
 * Composable для выбора целевой папки перемещения.
 * Открывает модалку со списком папок → пользователь выбирает → возвращает путь.
 */
export function useMovePicker({ pluginId, folders }: UseMovePickerDeps) {
  const isWriting = ref(false);

  const targetFolders = computed(() =>
    Object.values(folders).filter((f) => f.pluginId === pluginId),
  );

  /**
   * Возвращает полный путь (включая имя файла/папки) в целевой родитель.
   * parentPath + '/' + fileName.
   */
  function buildTargetPath(parentFolder: FolderRef | null, fileName: string): string {
    const parentPath = parentFolder?.urlPath ?? '';
    return parentPath ? `${parentPath}/${fileName}` : fileName;
  }

  /**
   * Открывает модалку выбора целевой папки.
   * @param sourcePath — текущий путь ресурса.
   * @param sourceName — имя файла/папки.
   * @returns { sourcePath, sourceName, targetPath, targetName } или null при отмене.
   */
  async function openPicker(sourcePath: string, sourceName: string): Promise<MovePickerResult | null> {
    if (isWriting.value) return null;
    isWriting.value = true;

    try {
      const result = await modalService.show<FolderRef | null>({
        title: 'Выберите папку',
        type: 'custom',
        component: () => import('./FolderMovePicker.vue'),
        props: {
          folders: targetFolders.value,
        },
        disableBackdropClose: true,
      });

      if (!result) return null;

      const targetParentPath = result.urlPath;
      const targetPath = buildTargetPath(result, sourceName);
      return { sourcePath, sourceName, targetPath, targetParentPath };
    } finally {
      isWriting.value = false;
    }
  }

  return { isWriting, openPicker };
}
