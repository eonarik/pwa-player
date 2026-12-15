// src/composables/usePluginActions.ts

import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useLibraryStore, createLibraryWriter } from '@/stores/library';
import { usePlayerStore } from '@/stores/player';
import { loadPlugin, pluginIdFromSource, setPluginDisconnected } from '@/plugins/registry';
import { createPluginContext } from '@/plugins/context';
import { toastService } from '@/services/ui/ToastService';
import { audioService } from '@/services/audio/AudioService';
import type { PluginManifest, PluginSnapshot } from '@/plugins/types';
import type { FolderRef } from '@/types/folder';
import { urlPathToSegments } from '@/utils/urlPath';
import { logger } from '@/utils/logger';

export interface OpenPluginOptions {
  localOnly?: boolean;
}

/**
 * Отключение плагина без UI-обвязки: plugin.disconnect + очистка плеера.
 * Используется и карточками на главной, и действиями в настройках плагина.
 */
export async function disconnectPluginById(pluginId: string): Promise<void> {
  const plugin = await loadPlugin(pluginId);
  try {
    await plugin.disconnect(createPluginContext(pluginId));
  } finally {
    // Плагин снимает свой флаг до очистки данных, поэтому фактическое состояние
    // перечитываем даже при ошибке: иначе карточка осталась бы «подключённой».
    setPluginDisconnected(pluginId, plugin.isDisconnected?.() ?? true);
  }

  // Останавливаем плеер, если текущий трек был из этого плагина.
  const player = usePlayerStore();
  const currentPluginId = player.currentTrack?.sources[0]?.pluginId;
  const wasCurrentFromPlugin =
    currentPluginId !== undefined && pluginIdFromSource(currentPluginId) === pluginId;

  player.removeTracksByPlugin(pluginId);

  // Если текущий трек затронут (или очередь опустела) — освобождаем File/objectURL
  // в AudioService. removeTracksByPlugin мог уже вызвать stop(), но гарантируем.
  if (wasCurrentFromPlugin || player.queue.length === 0) {
    audioService.releaseCurrent();
  }
}

export function usePluginActions({ onReload }: { onReload: () => Promise<void> }) {
  const router = useRouter();
  const library = useLibraryStore();
  const isLoading = ref<string | null>(null);

  function findRoot(sourceId: string): FolderRef | undefined {
    return Object.values(library.folders).find((f) => f.pluginId === sourceId && f.parentId === null);
  }

  async function doOpenPlugin(row: { manifest: PluginManifest }, options?: OpenPluginOptions) {
    const { manifest } = row;
    if (manifest.customRoute) {
      router.push({ name: manifest.customRoute });
      return;
    }

    const plugin = await loadPlugin(manifest.id);
    const context = createPluginContext(manifest.id);
    const writer = createLibraryWriter();

    let snapshot: PluginSnapshot | null = null;

    if (options?.localOnly && plugin.restoreFromLocalFiles) {
      snapshot = await plugin.restoreFromLocalFiles(context);
    }

    // Отключённый источник не синхронизируется с облаком:
    // только локальные файлы, без fallback на plugin.load().
    if (!snapshot && !plugin.isDisconnected?.()) {
      snapshot = await plugin.load(context);
    }

    if (!snapshot) {
      toastService.error(`Источник «${manifest.name}» пуст`);
      return;
    }

    if (!snapshot.alreadyApplied) {
      await writer.setLibrary(snapshot, manifest.id);
    }

    const root = findRoot(manifest.id);
    if (!root) {
      toastService.error(`Источник «${manifest.name}» пуст`);
      return;
    }

    router.push({
      name: 'folder',
      params: {
        pluginId: manifest.id,
        path: urlPathToSegments(root.urlPath),
      },
    });
  }

  async function openPlugin(row: { manifest: PluginManifest }, options?: OpenPluginOptions) {
    if (isLoading.value) return;
    isLoading.value = row.manifest.id;
    try {
      await doOpenPlugin(row, options);
    } catch (err) {
      logger.error('[plugin-actions] open failed', err);
      toastService.error(err instanceof Error ? err.message : 'Не удалось открыть источник');
    } finally {
      isLoading.value = null;
    }
  }

  async function connectPlugin(row: { manifest: PluginManifest }) {
    if (isLoading.value) return;
    isLoading.value = row.manifest.id;
    try {
      const plugin = await loadPlugin(row.manifest.id);
      const context = createPluginContext(row.manifest.id);
      await plugin.connect(context);
      // Кеш «отключён» в реестре инвалидируется только через setPluginDisconnected,
      // иначе оценка воспроизводимости треков остаётся «нужен reconnect»
      setPluginDisconnected(row.manifest.id, false);
      toastService.success(`Источник «${row.manifest.name}» подключён`);
      await onReload();
      await doOpenPlugin(row);
    } catch (err) {
      if (err instanceof Error && (err.message === 'cancelled' || err.message === 'redirect')) return;
      toastService.error(err instanceof Error ? err.message : 'Ошибка');
    } finally {
      isLoading.value = null;
    }
  }

  async function disconnectPlugin(row: { manifest: PluginManifest }) {
    if (isLoading.value) return;
    isLoading.value = row.manifest.id;
    try {
      await disconnectPluginById(row.manifest.id);
    } catch (err) {
      logger.error('[plugin-actions] disconnect failed', err);
      toastService.error(err instanceof Error ? err.message : 'Не удалось отключить источник');
    } finally {
      // Всегда перечитываем список плагинов — даже при ошибке.
      try {
        await onReload();
      } catch (reloadErr) {
        logger.warn('[plugin-actions] onReload after disconnect failed', reloadErr);
      }
      isLoading.value = null;
    }
  }

  return {
    isLoading,
    isOpening: (id: string) => isLoading.value === id,
    openPlugin,
    connectPlugin,
    disconnectPlugin,
  };
}
