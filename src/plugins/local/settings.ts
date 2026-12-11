// src/plugins/local/settings.ts

import { fileSystemService } from './FileSystemService';
import { createLibraryWriter } from '@/stores/library';
import { toastService } from '@/services/ui/ToastService';
import type { PluginSettingsFolderEntry, PluginSettingsSchema } from '@/plugins/settingsTypes';
import { logger } from '@/utils/logger';

const PLUGIN_ID = 'local';

async function getFolderEntries(): Promise<PluginSettingsFolderEntry[]> {
  const handles = await fileSystemService.getHandles();
  const entries: PluginSettingsFolderEntry[] = [];
  for (const h of handles) {
    let status: PluginSettingsFolderEntry['status'] = 'unknown';
    try {
      const q = await h.queryPermission({ mode: 'read' });
      status = q as PluginSettingsFolderEntry['status'];
    } catch {
      status = 'unknown';
    }
    entries.push({ name: h.name, status });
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
  if (localStorage.getItem('local-connected') === 'true') {
    fields.push({
      type: 'action',
      id: 'disconnect',
      label: 'Отключить локальную папку',
      description: 'Удалить треки источника и освобожденные handles FS Access',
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
    await rebuildAndSave();
  } catch (err) {
    logger.error('[local-settings] add folder failed', err);
    toastService.error('Не удалось добавить папку');
  }
}

async function rescanFolder(name: string): Promise<void> {
  try {
    const handles = await fileSystemService.getHandles();
    const handle = handles.find((h) => h.name === name);
    if (!handle) {
      toastService.error('Папка не найдена');
      return;
    }

    const granted = await fileSystemService.verifyPermission(handle, 'read');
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
    await fileSystemService.removeHandle(name);
    await rebuildAndSave();
    toastService.success(`Папка «${name}» удалена`);
  } catch (err) {
    logger.error('[local-settings] remove failed', err);
    toastService.error('Не удалось удалить папку');
  }
}

async function rebuildAndSave(): Promise<void> {
  const { loadPlugin } = await import('@/plugins/registry');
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
}

async function disconnectLocal(): Promise<void> {
  const confirmed = window.confirm(
    'Отключить локальную папку? Треки этого источника будут удалены из библиотеки.',
  );
  if (!confirmed) return;

  const { disconnectPluginById } = await import('@/composables/usePluginActions');
  await disconnectPluginById(PLUGIN_ID);
}
