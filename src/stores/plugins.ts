// src/stores/plugins.ts

import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { getUploadCapablePlugins, registryVersion } from '@/plugins/registry';

/** Компактная проекция манифеста для UI-списков (без вложенных сущностей). */
export interface UploadCapablePlugin {
  id: string;
  name: string;
}

/**
 * Реактивный статус плагинов для UI.
 *
 * Ядро (registry) остаётся источником истины; store лишь держит производный
 * список «плагинов, принимающих файлы» и перезагружает его по единому
 * сигналу registryVersion (connect/disconnect/reset/activate). Так
 * DownloadDestinationPicker и подобные подписчики обновляются без ручного
 * опроса.
 */
export const usePluginsStore = defineStore('plugins', () => {
  const uploadCapablePlugins = ref<UploadCapablePlugin[]>([]);
  const loaded = ref(false);

  async function refreshUploadPlugins(): Promise<void> {
    const manifests = await getUploadCapablePlugins();
    uploadCapablePlugins.value = manifests.map((m) => ({ id: m.id, name: m.name }));
    loaded.value = true;
  }

  // Любое изменение статуса плагина инвалидирует производный список.
  watch(registryVersion, () => {
    void refreshUploadPlugins();
  });

  const uploadCapableIds = computed(() => new Set(uploadCapablePlugins.value.map((p) => p.id)));

  return {
    uploadCapablePlugins,
    uploadCapableIds,
    loaded,
    refreshUploadPlugins,
  };
});
