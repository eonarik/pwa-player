<!-- src/components/download/DownloadDestinationPicker.vue -->

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useLibraryStore } from '@/stores/library';
import { downloadSpaceService } from '@/services/download/DownloadSpaceService';
import { syncService } from '@/services/download/SyncService';
import { toastService } from '@/services/ui/ToastService';
import { getPlugins } from '@/plugins/registry';
import { usePluginsStore } from '@/stores/plugins';
import { getPluginName } from '@/plugins/lookup';
import { modalService } from '@/services/ui/ModalService';
import type { FolderRef } from '@/types/folder';
import type { DownloadTargetSetting } from '@/stores/uiSettings/schema';
import { toFolderId } from '@/types/ids';
import SelectMenu from '@/components/atoms/SelectMenu.vue';
import Button from '@/components/atoms/Button.vue';
import Icon from '@/components/atoms/Icon.vue';
import FolderTreePicker from '@/plugins/shared/FolderTreePicker.vue';

const props = defineProps<{
  modelValue: DownloadTargetSetting;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: DownloadTargetSetting];
}>();

const library = useLibraryStore();
const pluginsStore = usePluginsStore();

interface ProviderOption {
  value: string;
  label: string;
}

const isPickingSpace = ref(false);
const uploadPlugins = computed<ProviderOption[]>(() =>
  pluginsStore.uploadCapablePlugins.map((p) => ({ value: p.id, label: getPluginName(p.id, p.name) })),
);

const spaceName = computed(() => downloadSpaceService.spaceName.value);
const needsPermission = computed(() => downloadSpaceService.needsPermission.value);
const hasSpace = computed(() => downloadSpaceService.hasSpace.value);

const isLocalSelected = computed(() => !props.modelValue.pluginId);

const providerOptions = computed<ProviderOption[]>(() => {
  const options: ProviderOption[] = [{ value: 'local', label: 'Локальная папка' }, ...uploadPlugins.value];
  return options;
});

/** Вариант один - выбирать не из чего, показываем его текстом. */
const singleOption = computed<ProviderOption | null>(() =>
  providerOptions.value.length > 1 ? null : (providerOptions.value[0] ?? null),
);

/** Корневая папка плагина в библиотеке (parentId === null). */
function rootFolderOf(pluginId: string): FolderRef | null {
  const roots = Object.values(library.folders).filter((f) => f.pluginId === pluginId && f.parentId === null);
  return roots[0] ?? null;
}

const selectedProvider = computed<string>({
  get() {
    if (!props.modelValue.pluginId) return 'local';
    return props.modelValue.pluginId;
  },
  set(value: string) {
    if (value === 'local') {
      emit('update:modelValue', { pluginId: null, folderId: null });
      // Папка ранее не выбрана - сразу открываем системный выбор папки.
      if (!downloadSpaceService.hasSpace.value) void pickSpace();
      return;
    }

    const current = props.modelValue;
    if (current.pluginId === value) return;
    // Для cloud назначением по умолчанию всегда становится корневая папка.
    emit('update:modelValue', { pluginId: value, folderId: rootFolderOf(value)?.id ?? null });
  },
});

const selectedFolder = computed<FolderRef | null>(() => {
  const id = toFolderId(props.modelValue.folderId);
  if (!id) return null;
  const folder = library.getFolder(id);
  return folder && folder.pluginId === props.modelValue.pluginId ? folder : null;
});

/** Путь папки для подписи: '/' у корня, иначе '/music/album'. */
function folderPath(folder: FolderRef): string {
  return folder.urlPath ? `/${folder.urlPath}` : '/';
}

const displayLabel = computed(() => {
  if (isLocalSelected.value) {
    return `Локальная папка · ${hasSpace.value ? (spaceName.value ?? 'выбрана') : 'не выбрана'}`;
  }

  const pluginId = props.modelValue.pluginId as string;
  const pluginName = getPluginName(pluginId, pluginId);
  const folder = selectedFolder.value;
  return `${pluginName} · ${folder ? folderPath(folder) : 'папка не выбрана'}`;
});

onMounted(() => {
  void pluginsStore.refreshUploadPlugins().then(applyDefaultCloudFolder);
});

watch(
  () => [pluginsStore.loaded, pluginsStore.uploadCapableIds] as const,
  () => {
    const pluginId = props.modelValue.pluginId;
    if (!pluginId || !pluginsStore.loaded) return;
    if (!pluginsStore.uploadCapableIds.has(pluginId)) {
      emit('update:modelValue', { pluginId: null, folderId: null });
    }
  },
);

/**
 * Сохранённое назначение без рабочей папки (старая настройка или удалённая
 * папка) для cloud источника получает корневую папку плагина.
 */
function applyDefaultCloudFolder(): void {
  const pluginId = props.modelValue.pluginId;
  if (!pluginId || selectedFolder.value) return;

  const root = rootFolderOf(pluginId);
  if (root) emit('update:modelValue', { pluginId, folderId: root.id });
}

function rescanDownloadCapable(): void {
  for (const p of getPlugins().filter((pl) => pl.canDownload)) {
    void syncService.scanPlugin(p.id);
  }
}

async function pickSpace(): Promise<void> {
  if (isPickingSpace.value) return;
  isPickingSpace.value = true;
  try {
    const handle = await downloadSpaceService.pickSpace();
    if (handle) {
      toastService.success('Папка скачивания выбрана');
      rescanDownloadCapable();
    }
  } finally {
    isPickingSpace.value = false;
  }
}

async function restoreAccess(): Promise<void> {
  const state = await downloadSpaceService.requestAccess();
  if (state === 'granted') {
    toastService.success('Доступ восстановлен');
    rescanDownloadCapable();
  } else {
    toastService.error('Доступ отклонён');
  }
}

async function pickCloudFolder(): Promise<void> {
  const pluginId = props.modelValue.pluginId;
  if (!pluginId) return;

  const folders = Object.values(library.folders).filter((f) => f.pluginId === pluginId);
  if (folders.length === 0) {
    toastService.info('Нет доступных папок этого плагина');
    return;
  }

  const result = await modalService.show<FolderRef | null>({
    title: 'Выберите папку для скачивания',
    type: 'custom',
    component: FolderTreePicker,
    props: {
      folders,
      excludeId: null,
      currentParentId: null,
      confirmLabel: 'Выбрать',
      initialSelectedId: props.modelValue.folderId,
    },
    disableBackdropClose: true,
  });

  if (!result) return;
  if (result.pluginId !== pluginId) return;

  emit('update:modelValue', { pluginId, folderId: result.id });
}

/** Открыть выбор папки текущего назначения. Подпись кнопки при этом не меняется. */
function chooseDestination(): void {
  if (isLocalSelected.value) {
    void pickSpace();
    return;
  }
  void pickCloudFolder();
}
</script>

<template>
  <div class="flex flex-col gap-2" data-testid="download-destination-picker">
    <div class="flex min-w-0 items-center gap-2">
      <div
        v-if="singleOption"
        class="flex w-full min-w-[50%] items-center gap-2 rounded-btn bg-bg-elevated px-2 py-1 text-sm text-fg"
        data-testid="download-destination-provider-label"
      >
        <Icon name="folder" w="w-4" h="h-4" class="shrink-0 text-active" />
        <span class="min-w-0 flex-1 truncate">{{ singleOption.label }}</span>
      </div>
      <SelectMenu
        v-else
        v-model="selectedProvider"
        :options="providerOptions"
        icon="folder"
        class="w-full min-w-[50%]"
        data-testid="download-destination-provider"
      />

      <Button
        v-if="isLocalSelected && needsPermission"
        variant="secondary"
        size="sm"
        class="shrink-0"
        data-testid="download-destination-restore-access"
        @click="restoreAccess"
      >
        Восстановить
      </Button>
      <Button
        v-else
        variant="secondary"
        size="sm"
        class="shrink-0"
        :disabled="isLocalSelected && isPickingSpace"
        data-testid="download-destination-choose"
        @click="chooseDestination"
      >
        Выбрать папку
      </Button>
    </div>

    <p class="truncate text-xs text-fg-muted" data-testid="download-destination-label">
      {{ displayLabel }}
    </p>

    <p v-if="isLocalSelected && needsPermission" class="text-xs text-fg-muted">
      Требуется подтвердить доступ к папке скачивания
    </p>
  </div>
</template>
