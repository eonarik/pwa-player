// src/services/download/target.ts

import type { FolderId } from '@/types/ids';
import { toFolderId } from '@/types/ids';
import { loadPlugin } from '@/plugins/registry';
import { useLibraryStore } from '@/stores/library';
import { useUiSettingsStore } from '@/stores/uiSettings';
import type { DownloadTargetSetting } from '@/stores/uiSettings/schema';
import type { FolderRef } from '@/types/folder';

/**
 * Куда кладётся скачанный/перенесённый файл.
 *
 * - `local` — локальная папка downloadSpace (офлайн-кэш), как было.
 * - `cloud` — папка облачного плагина, принимающего файлы (`uploadFile`).
 *
 * Ядро не знает конкретных плагинов: назначение задаётся настройкой
 * `uiSettings.downloadTarget` и резолвится через контракт `uploadFile`.
 */
export type DownloadTarget =
  | { kind: 'local' }
  | { kind: 'cloud'; pluginId: string; folderId: FolderId; parentPath: string; folderName: string };

export interface ResolvedDownloadTarget {
  target: DownloadTarget;
  /** Причина отката на локальную папку, если выбранная облачная недоступна. */
  fallbackReason?: 'no-folder' | 'no-upload';
}

/**
 * Собирает назначение из настройки и папки. Если папки нет или она принадлежит
 * другому плагину - локальное назначение. Синхронная версия без проверки
 * контракта `uploadFile`: используется UI для статуса треков.
 */
export function toDownloadTarget(setting: DownloadTargetSetting, folder: FolderRef | null): DownloadTarget {
  if (!setting.pluginId || !folder || folder.pluginId !== setting.pluginId) {
    return { kind: 'local' };
  }
  return {
    kind: 'cloud',
    pluginId: folder.pluginId,
    folderId: folder.id,
    parentPath: folder.urlPath,
    folderName: folder.name,
  };
}

/**
 * Резолвит выбранное назначение. Если выбранная облачная папка исчезла или
 * плагин больше не принимает файлы, возвращает локальное назначение с причиной.
 */
export async function resolveDownloadTarget(): Promise<ResolvedDownloadTarget> {
  const ui = useUiSettingsStore();
  const { pluginId, folderId } = ui.downloadTarget;
  if (!pluginId || !folderId) return { target: { kind: 'local' } };

  const id = toFolderId(folderId);
  if (!id) return { target: { kind: 'local' }, fallbackReason: 'no-folder' };

  const folder = useLibraryStore().getFolder(id);
  if (!folder || folder.pluginId !== pluginId) {
    return { target: { kind: 'local' }, fallbackReason: 'no-folder' };
  }

  const plugin = await loadPlugin(pluginId);
  if (!plugin.uploadFile) {
    return { target: { kind: 'local' }, fallbackReason: 'no-upload' };
  }

  return { target: toDownloadTarget(ui.downloadTarget, folder) };
}
