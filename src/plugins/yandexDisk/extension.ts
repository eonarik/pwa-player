// src/plugins/yandexDisk/extension.ts

import type { PluginExtension, PluginFolderAction, PluginTrackAction, FolderActionResult } from '../types';
import { ref } from 'vue';
import { PLUGIN_ID } from './constants';
import { yandexDiskService } from './YandexDiskService';
import { modalService } from '@/services/ui/ModalService';
import { toastService } from '@/services/ui/ToastService';
import { loadPlugin } from '@/plugins/registry';
import { createPluginContext } from '@/plugins/context';
import CreateFolderModal from '../shared/CreateFolderModal.vue';
import FolderMovePicker from '../shared/FolderMovePicker.vue';
import { createUploadFilesAction } from './folderUpload';
import type { FolderRef } from '@/types/folder';
import type { CloudTrackSource, Track } from '@/types/track';
import { useLibraryStore } from '@/stores/library';
import { logger } from '@/utils/logger';

const EDIT_MODE_KEY = `${PLUGIN_ID}:editMode`;

/** Reactive ref для edit-mode (работает без setup-контекста). */
let _initialEditMode = false;
try {
  _initialEditMode = localStorage.getItem(EDIT_MODE_KEY) === 'true';
} catch {
  // ignore SecurityError
}
const _editModeRef = ref(_initialEditMode);

function getIsEditMode(): boolean {
  return _editModeRef.value;
}
function setIsEditMode(value: boolean): void {
  _editModeRef.value = value;
  try {
    localStorage.setItem(EDIT_MODE_KEY, String(value));
  } catch {
    // ignore SecurityError
  }
}

async function refreshAfterCreate(parentUrlPath: string): Promise<void> {
  const parentFolder = getDiskFolders().find((f) => f.urlPath === parentUrlPath);
  if (parentFolder) {
    await forceScanFolder(parentFolder.id);
  }
}

async function forceScanFolder(folderId: import('@/types/ids').FolderId): Promise<void> {
  const plugin = await loadPlugin(PLUGIN_ID);
  if (!plugin.scanFolder) return;
  const context = createPluginContext(PLUGIN_ID);
  await plugin.scanFolder(context, folderId, { recursive: false, force: true });
}

/** Является ли candidate потомком ancestor (или самим ancestor)? */
function isDescendant(candidate: FolderRef, ancestor: FolderRef): boolean {
  let current: FolderRef | undefined = candidate;
  while (current) {
    if (current.id === ancestor.id) return true;
    current = current.parentId ? (getDiskFolders().find((f) => f.id === current!.parentId)) : undefined;
  }
  return false;
}

// --- Folder actions --------------------------------------------------------

const editModeToggleAction: PluginFolderAction = {
  id: 'disk-edit-mode',
  label: 'Режим редактирования',
  tooltip: 'Включить CRUD для папок и файлов',
  render: 'toggle',
  isActive: _editModeRef,
  onToggle: (value: boolean) => setIsEditMode(value),
  shouldShow: (folder) => folder.pluginId === PLUGIN_ID,
  run: async (): Promise<FolderActionResult> => ({ kind: 'noop' }),
};

const createSubfolderAction: PluginFolderAction = {
  id: 'disk-create-folder',
  label: 'Создать подпапку',
  icon: 'plus',
  tooltip: 'Новая папка внутри текущей',
  shouldShow: (folder) => folder.pluginId === PLUGIN_ID && getIsEditMode(),
  run: async ({ folder }): Promise<FolderActionResult> => {
    const created = await modalService.show<string | null>({
      title: 'Новая папка',
      type: 'custom',
      component: CreateFolderModal,
      props: {
        title: 'Новая папка',
        label: 'Имя',
        placeholder: '',
        namePrefix: '',
        submitLabel: 'Создать',
        validateName: (name: string): string | null => {
          if (!name.trim()) return 'Введите имя папки';
          if (/[\\/:*?"<>|]/.test(name)) return 'Имя не должно содержать \\ / : * ? " < > |';
          return null;
        },
        onSubmit: async (finalName: string): Promise<string | null> => {
          try {
            await yandexDiskService.createFolder(folder.urlPath, finalName);
          } catch (err) {
            throw err instanceof Error ? err : new Error('Не удалось создать папку');
          }
          await refreshAfterCreate(folder.urlPath);
          const fullPath = folder.urlPath ? `${folder.urlPath}/${finalName}` : finalName;
          toastService.success(`Папка «${finalName}» создана`);
          return fullPath;
        },
      },
      disableBackdropClose: true,
    });

    if (created) {
      return { kind: 'navigate', pluginId: PLUGIN_ID, urlPath: created };
    }
    return { kind: 'noop' };
  },
};

const uploadFilesAction = createUploadFilesAction({
  isEditMode: getIsEditMode,
  scanFolder: forceScanFolder,
});

const renameFolderAction: PluginFolderAction = {
  id: 'disk-rename-folder',
  label: 'Переименовать',
  icon: 'pencil',
  tooltip: 'Переименовать эту папку',
  shouldShow: (folder) => folder.pluginId === PLUGIN_ID && getIsEditMode() && folder.parentId !== null,
  run: async ({ folder }): Promise<FolderActionResult> => {
    const oldUrlPath = folder.urlPath;
    const oldName = folder.name;
    const parentFolder = folder.parentId ? getDiskFolders().find((f) => f.id === folder.parentId) : null;
    const parentPath = parentFolder?.urlPath ?? '';

    const newPathForName = (name: string): string => (parentPath ? `${parentPath}/${name}` : name);

    await modalService.show<string | null>({
      title: 'Переименовать папку',
      type: 'custom',
      component: CreateFolderModal,
      props: {
        title: 'Переименовать папку',
        label: 'Новое имя',
        placeholder: oldName,
        namePrefix: '',
        initialName: oldName,
        submitLabel: 'Сохранить',
        validateName: (name: string): string | null => {
          if (!name.trim()) return 'Введите имя';
          if (name === oldName) return 'Имя не изменилось';
          if (/[\\/:*?"<>|]/.test(name)) return 'Имя не должно содержать \\ / : * ? " < > |';
          return null;
        },
        onSubmit: async (newName: string): Promise<string | null> => {
          const newUrlPath = newPathForName(newName);
          try {
            await yandexDiskService.moveResource(oldUrlPath, newUrlPath);
          } catch (err) {
            logger.error('[rename-folder] failed', err);
            throw err instanceof Error ? err : new Error('Не удалось переименовать');
          }

          // Обновляем library точечно после move
          const writer = (await import('@/stores/library')).createLibraryWriter();
          await writer.renameFolderSubtree(oldUrlPath, newUrlPath);

          toastService.success('Переименовано');
          return newUrlPath;
        },
      },
      disableBackdropClose: true,
    });

    return { kind: 'noop' };
  },
};

const deleteFolderAction: PluginFolderAction = {
  id: 'disk-delete-folder',
  label: 'Удалить папку',
  icon: 'trash',
  tooltip: 'Удалить эту папку и всё её содержимое с диска',
  shouldShow: (folder) => folder.pluginId === PLUGIN_ID && getIsEditMode() && folder.parentId !== null,
  run: async ({ folder }): Promise<FolderActionResult> => {
    const confirmed = window.confirm(
      `Удалить папку «${folder.name}» и всё её содержимое? Это действие необратимо.`,
    );
    if (!confirmed) return { kind: 'noop' };

    try {
      await yandexDiskService.removeResource(folder.urlPath);
    } catch (err) {
      logger.error('[delete-folder] failed', err);
      const msg = err instanceof Error ? err.message : 'Не удалось удалить';
      toastService.error(msg);
      return { kind: 'noop' };
    }

    toastService.success('Удалено');

    // Force-scan родителя
    if (folder.parentId) {
      const parentFolder = getDiskFolders().find((f) => f.id === folder.parentId);
      if (parentFolder) {
        await forceScanFolder(parentFolder.id);
      }
      return { kind: 'navigate', pluginId: PLUGIN_ID, urlPath: parentFolder?.urlPath ?? '' };
    }

    return { kind: 'noop' };
  },
};

const moveFolderAction: PluginFolderAction = {
  id: 'disk-move-folder',
  label: 'Переместить в...',
  icon: 'folder',
  tooltip: 'Переместить эту папку в другую',
  shouldShow: (folder) => {
    if (folder.pluginId !== PLUGIN_ID || !getIsEditMode() || folder.parentId === null) return false;
    // Кнопку не показываем, если нет ни одной доступной цели перемещения:
    // нельзя переместить в себя, в потомка или в текущего родителя (уже там).
    return getDiskFolders().some(
      (f) => f.id !== folder.id && f.id !== folder.parentId && !isDescendant(f, folder),
    );
  },
  run: async ({ folder }): Promise<FolderActionResult> => {
    const targetFolder = await modalService.show<FolderRef | null>({
      title: 'Переместить папку',
      type: 'custom',
      component: FolderMovePicker,
      props: {
        // Полный список: дерево показываем целиком, а запрещённые узлы
        // (объект, его потомки, текущий родитель) пикер помечает как muted.
        folders: getDiskFolders(),
        excludeId: folder.id,
        currentParentId: folder.parentId,
      },
      disableBackdropClose: true,
    });

    if (!targetFolder) return { kind: 'noop' };

    const targetParentPath = targetFolder.urlPath;
    const toPath = targetParentPath ? `${targetParentPath}/${folder.name}` : folder.name;

    try {
      await yandexDiskService.moveResource(folder.urlPath, toPath);
    } catch (err) {
      logger.error('[move-folder] failed', err);
      const msg = err instanceof Error ? err.message : 'Не удалось переместить';
      toastService.error(msg);
      return { kind: 'noop' };
    }

    // Обновляем subtree в library
    const writer = (await import('@/stores/library')).createLibraryWriter();
    await writer.renameFolderSubtree(folder.urlPath, toPath);

    toastService.success('Перемещено');
    return { kind: 'noop' };
  },
};

// --- Track actions ---------------------------------------------------------

const deleteTrackAction: PluginTrackAction = {
  id: 'disk-delete-file',
  label: 'Удалить файл с диска',
  icon: 'trash',
  shouldShow: (track: Track) => {
    if (!getIsEditMode()) return false;
    return hasYandexCloudSource(track);
  },
  run: async ({ track, showToast }): Promise<void> => {
    const cloudSource = findYandexCloudSource(track);
    if (!cloudSource) return;

    const remotePath = cloudSource.remotePath;
    const fileName = remotePath.split('/').pop() ?? '';
    const parentDir = remotePath.slice(0, -fileName.length).replace(/\/+$/, '');

    const confirmed = window.confirm(`Удалить файл «${fileName}» с Яндекс.Диска? Это действие необратимо.`);
    if (!confirmed) return;

    try {
      await yandexDiskService.removeResource(remotePath);
      // Удаляем cloud-source из library (без force-скана всей папки — слишком дорого)
      const writer = (await import('@/stores/library')).createLibraryWriter();
      await writer.removeTrackSource(track.id, cloudSource.id);
      showToast('Файл удалён с диска', 'success');
      // Force-scan родительской папки чтобы синхронизировать files/trackIds
      const parentFolder = getDiskFolders().find((f) => f.urlPath === parentDir);
      if (parentFolder) {
        await forceScanFolder(parentFolder.id);
      }
    } catch (err) {
      logger.error('[yandex-disk] delete file failed', err);
      showToast(err instanceof Error ? err.message : 'Не удалось удалить файл', 'error');
    }
  },
};

const moveTrackAction: PluginTrackAction = {
  id: 'disk-move-file',
  label: 'Переместить файл в...',
  icon: 'folder',
  shouldShow: (track: Track) => {
    if (!getIsEditMode()) return false;
    return hasYandexCloudSource(track);
  },
  run: async ({ track, showToast }): Promise<void> => {
    const cloudSource = findYandexCloudSource(track);
    if (!cloudSource) return;

    const remotePath = cloudSource.remotePath;
    const fileName = remotePath.split('/').pop() ?? '';
    const sourceParentDir = remotePath.slice(0, -fileName.length).replace(/\/+$/, '');
    const sourceParent = getDiskFolders().find((f) => f.urlPath === sourceParentDir);

    const targetFolder = await modalService.show<FolderRef | null>({
      title: 'Переместить файл',
      type: 'custom',
      component: FolderMovePicker,
      props: {
        folders: getDiskFolders(),
        excludeId: null,
        // Текущая папка файла — muted «уже здесь».
        currentParentId: sourceParent?.id ?? null,
      },
      disableBackdropClose: true,
    });

    if (!targetFolder) return;

    const targetParentPath = targetFolder.urlPath;
    const toPath = targetParentPath ? `${targetParentPath}/${fileName}` : fileName;

    try {
      await yandexDiskService.moveResource(remotePath, toPath);
      showToast('Файл перемещён', 'success');
      // Force-scan обеих папок (родителя источника + целевой)
      if (sourceParent) {
        await forceScanFolder(sourceParent.id);
      }
      if (targetFolder.id !== sourceParent?.id) {
        await forceScanFolder(targetFolder.id);
      }
    } catch (err) {
      logger.error('[yandex-disk] move file failed', err);
      showToast(err instanceof Error ? err.message : 'Не удалось переместить файл', 'error');
    }
  },
};

function hasYandexCloudSource(track: Track): boolean {
  return track.sources.some((s) => s.kind === 'cloud' && s.pluginId === PLUGIN_ID);
}

function findYandexCloudSource(track: Track): CloudTrackSource | null {
  for (const s of track.sources) {
    if (s.kind === 'cloud' && s.pluginId === PLUGIN_ID) return s;
  }
  return null;
}

// --- Helpers ----------------------------------------------------------------

/** Все папки этого плагина из library. */
function getDiskFolders(): FolderRef[] {
  const store = useLibraryStore();
  return Object.values(store.folders).filter((f) => f.pluginId === PLUGIN_ID);
}

// --- Export ----------------------------------------------------------------

export default {
  folderActions: [
    editModeToggleAction,
    createSubfolderAction,
    uploadFilesAction,
    renameFolderAction,
    deleteFolderAction,
    moveFolderAction,
  ],
  trackActions: [deleteTrackAction, moveTrackAction],
} satisfies PluginExtension;
