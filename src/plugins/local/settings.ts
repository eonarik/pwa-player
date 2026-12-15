// src/plugins/local/settings.ts

import { fileSystemService } from './FileSystemService';
import { isLocalConnected, setLocalConnected } from './connection';
import { localDirs } from '@/services/localFiles';
import { createLibraryWriter } from '@/stores/library';
import { toastService } from '@/services/ui/ToastService';
import type { PluginSettingsFolderEntry, PluginSettingsSchema } from '@/plugins/settingsTypes';
import { logger } from '@/utils/logger';

const PLUGIN_ID = 'local';

async function getFolderEntries(): Promise<PluginSettingsFolderEntry[]> {
  const dirs = await fileSystemService.getDirs();
  const entries: PluginSettingsFolderEntry[] = [];
  for (const dir of dirs) {
    let status: PluginSettingsFolderEntry['status'] = 'unknown';
    try {
      const state = await localDirs().permissionState(dir);
      status = state as PluginSettingsFolderEntry['status'];
    } catch {
      status = 'unknown';
    }
    entries.push({ name: dir.name, status });
  }
  return entries;
}

export async function getLocalSettingsSchema(): Promise<PluginSettingsSchema> {
  const folders = await getFolderEntries();

  const fields: PluginSettingsSchema['sections'][number]['fields'] = [
    { type: 'folderList', id: 'folders', folders },
    {
      type: 'action',
      id: 'add-folder',
      label: 'Добавить папку',
      description: 'Выбрать папку на устройстве',
    },
  ];

  // Действие отключения имеет смысл только когда источник подключен.
  if (isLocalConnected()) {
    fields.push({
      type: 'action',
      id: 'disconnect',
      label: 'Отключить локальную папку',
      description: 'Удалить треки источника и освободить доступ к папкам',
      variant: 'danger',
    });
  }

  return {
    sections: [
      {
        id: 'local-folders',
        title: 'Локальные папки',
        description:
          'Папки с музыкой на этом устройстве. Можно добавить несколько. Папки с одинаковыми именами перезапишут друг друга.',
        fields,
      },
    ],
  };
}

export async function runLocalSettingsAction(actionId: string, payload?: unknown): Promise<void> {
  if (actionId === 'add-folder') {
    await addFolder();
    return;
  }

  if (actionId === 'disconnect') {
    await disconnectLocal();
    return;
  }

  if (actionId === 'rescan-folder') {
    const { name } = (payload ?? {}) as { name?: string };
    if (!name) return;
    await rescanFolder(name);
    return;
  }

  if (actionId === 'remove-folder') {
    const { name } = (payload ?? {}) as { name?: string };
    if (!name) return;
    await removeFolder(name);
    return;
  }
}

async function addFolder(): Promise<void> {
  try {
    const { status, name } = await fileSystemService.pickAndAddFolder();

    if (status === 'cancelled') return;

    if (status === 'duplicate') {
      toastService.info(`Папка «${name}» уже добавлена`);
      return;
    }

    toastService.success(`Папка «${name}» добавлена`);
    // После добавления папка есть, значит источник подключён: без отметки
    // карточка на главной осталась бы в состоянии «Добавить папку».
    setLocalConnected(true);
    await rebuildAndSave();
  } catch (err) {
    logger.error('[local-settings] add folder failed', err);
    toastService.error('Не удалось добавить папку');
  }
}

async function rescanFolder(name: string): Promise<void> {
  try {
    const dirs = await fileSystemService.getDirs();
    const dir = dirs.find((d) => d.name === name);
    if (!dir) {
      toastService.error('Папка не найдена');
      return;
    }

    const granted = await fileSystemService.verifyPermission(dir);
    if (!granted) {
      toastService.error('Нет доступа к папке');
      return;
    }

    await rebuildAndSave();
    toastService.success(`Папка «${name}» обновлена`);
  } catch (err) {
    logger.error('[local-settings] rescan failed', err);
    toastService.error('Не удалось обновить папку');
  }
}

async function removeFolder(name: string): Promise<void> {
  const confirmed = window.confirm(`Удалить папку «${name}» из библиотеки?`);
  if (!confirmed) return;

  try {
    await fileSystemService.forgetDir(name);
    // Папок не осталось, источник больше не подключён: карточка должна
    // вернуться к «Добавить папку» без перезагрузки страницы.
    const dirs = await fileSystemService.getDirs();
    if (dirs.length === 0) setLocalConnected(false);
    await rebuildAndSave();
    toastService.success(`Папка «${name}» удалена`);
  } catch (err) {
    logger.error('[local-settings] remove failed', err);
    toastService.error('Не удалось удалить папку');
  }
}

async function rebuildAndSave(): Promise<void> {
  const { loadPlugin, setPluginDisconnected } = await import('@/plugins/registry');
  const { createPluginContext } = await import('@/plugins/context');

  // Пересобираем библиотеку из ФС: load() сканирует корни, обновляет folderMap/
  // rootFolderId в storage и пишет localPersistenceService.
  const plugin = await loadPlugin(PLUGIN_ID);
  const context = createPluginContext(PLUGIN_ID);
  const snapshot = await plugin.load(context);

  const writer = createLibraryWriter();
  // setFolders делает только upsert, поэтому сначала чистим старый скоуп local,
  // иначе удалённые/перестроенные папки останутся в сторе.
  await writer.removeBySource(PLUGIN_ID);
  await writer.setLibrary(snapshot, PLUGIN_ID);

  // Плагин остаётся источником истины о своём флаге, но ядро должно узнать о
  // смене: иначе карточка на главной держит старый набор кнопок до перезагрузки.
  setPluginDisconnected(PLUGIN_ID, plugin.isDisconnected?.() ?? false);
}

async function disconnectLocal(): Promise<void> {
  const confirmed = window.confirm(
    'Отключить локальную папку? Треки этого источника будут удалены из библиотеки.',
  );
  if (!confirmed) return;

  const { disconnectPluginById } = await import('@/composables/usePluginActions');
  await disconnectPluginById(PLUGIN_ID);
}
