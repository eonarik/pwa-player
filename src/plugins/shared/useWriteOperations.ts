// src/plugins/shared/useWriteOperations.ts

import { ref } from 'vue';
import { toastService } from '@/services/ui/ToastService';
import { logger } from '@/utils/logger';
import type { FolderId } from '@/types/ids';

export interface WriteOperationsService {
  createFolder(parentPath: string, name: string): Promise<{ ok: true; path: string }>;
  removeResource(path: string): Promise<{ ok: true }>;
  moveResource(fromPath: string, toPath: string): Promise<{ ok: true }>;
}

export interface UseWriteOperationsDeps {
  /** id плагина (например, 'yandex' или 'yandex-self'). */
  pluginId: string;
  /** Сервис с методами createFolder/removeResource/moveResource. */
  service: WriteOperationsService;
  /** Функция: force-скан родительской папки. */
  scanFolder: (folderId: FolderId) => Promise<void>;
}

export interface UseWriteOperationsResult {
  isWriting: ReturnType<typeof ref<boolean>>;
  /**
   * Создаёт папку `name` в `parentPath`.
   * @returns path новой папки или null при ошибке.
   */
  createFolder: (parentPath: string, name: string) => Promise<string | null>;
  /**
   * Переименовывает/перемещает ресурс.
   * @returns true при успехе.
   */
  renameFolder: (oldPath: string, newPath: string) => Promise<boolean>;
  /**
   * Перемещает ресурс в другую папку (или переименовывает).
   * Возвращает true при успехе. Отличие от renameFolder: может менять родителя.
   */
  moveResource: (fromPath: string, toPath: string) => Promise<boolean>;
  /**
   * Удаляет ресурс (файл/папку) и сканирует родителя.
   * @returns true при успехе.
   */
  removeResource: (path: string) => Promise<boolean>;
}

export function useWriteOperations({
  pluginId,
  service,
  scanFolder,
}: UseWriteOperationsDeps): UseWriteOperationsResult {
  const isWriting = ref(false);

  /**
   * Находит folderId родителя и запускает force-скан.
   */
  async function refreshAfterWrite(parentUrlPath: string): Promise<void> {
    const { useLibraryStore } = await import('@/stores/library');
    const lib = useLibraryStore();
    const parentFolder = Object.values(lib.folders).find(
      (f) => f.pluginId === pluginId && f.urlPath === parentUrlPath,
    );

    if (parentFolder) {
      await scanFolder(parentFolder.id);
    }
  }

  async function createFolder(parentPath: string, name: string): Promise<string | null> {
    if (isWriting.value) return null;
    isWriting.value = true;

    try {
      const fullPath = parentPath ? `${parentPath}/${name}` : name;
      await service.createFolder(parentPath, name);
      await refreshAfterWrite(parentPath);
      toastService.success(`Папка «${name}» создана`);
      return fullPath;
    } catch (err) {
      logger.error('[write-operations] createFolder failed', err);
      const msg = err instanceof Error ? err.message : 'Не удалось создать папку';
      if (msg.includes('уже существует') || msg.includes('409') || msg.includes('Conflict')) {
        toastService.error('Папка уже существует');
      } else {
        toastService.error(msg);
      }
      return null;
    } finally {
      isWriting.value = false;
    }
  }

  async function renameFolder(oldPath: string, newPath: string): Promise<boolean> {
    if (isWriting.value) return false;
    isWriting.value = true;

    try {
      await service.moveResource(oldPath, newPath);
      toastService.success('Переименовано');
      return true;
    } catch (err) {
      logger.error('[write-operations] renameFolder failed', err);
      const msg = err instanceof Error ? err.message : 'Не удалось переименовать';
      if (msg.includes('уже существует') || msg.includes('409') || msg.includes('Conflict')) {
        toastService.error('Ресурс с таким именем уже существует');
      } else {
        toastService.error(msg);
      }
      return false;
    } finally {
      isWriting.value = false;
    }
  }

  async function removeResource(path: string): Promise<boolean> {
    if (isWriting.value) return false;
    isWriting.value = true;

    try {
      await service.removeResource(path);
      toastService.success('Удалено');
      return true;
    } catch (err) {
      logger.error('[write-operations] removeResource failed', err);
      const msg = err instanceof Error ? err.message : 'Не удалось удалить';
      toastService.error(msg);
      return false;
    } finally {
      isWriting.value = false;
    }
  }

  async function moveResource(fromPath: string, toPath: string): Promise<boolean> {
    if (isWriting.value) return false;
    isWriting.value = true;

    try {
      await service.moveResource(fromPath, toPath);
      return true;
    } catch (err) {
      logger.error('[write-operations] moveResource failed', err);
      const msg = err instanceof Error ? err.message : 'Не удалось переместить';
      if (msg.includes('уже существует') || msg.includes('409') || msg.includes('Conflict')) {
        toastService.error('Ресурс с таким именем уже существует');
      } else {
        toastService.error(msg);
      }
      return false;
    } finally {
      isWriting.value = false;
    }
  }

  return { isWriting, createFolder, renameFolder, moveResource, removeResource };
}
