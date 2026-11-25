<!-- src/components/library/FolderListItemActions.vue -->

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import DropdownMenu from '@/components/molecules/DropdownMenu.vue';
import Icon from '@/components/atoms/Icon.vue';
import IconButton from '@/components/atoms/IconButton.vue';
import { getExtensionFolderActions } from '@/plugins/extensions';
import { toastService } from '@/services/ui/ToastService';
import { urlPathToSegments } from '@/utils/urlPath';
import type { FolderRef } from '@/types/folder';
import type { PluginFolderAction } from '@/plugins/types';
import { logger } from '@/utils/logger';

const props = defineProps<{
  folder: FolderRef;
}>();

const router = useRouter();

/** Только button-действия (без toggle). */
const buttonActions = computed<PluginFolderAction[]>(() => {
  return getExtensionFolderActions().filter((a) => {
    if (a.render === 'toggle') return false;
    try {
      return a.shouldShow(props.folder);
    } catch (err) {
      logger.warn('[FolderListItemActions] shouldShow failed', err);
      return false;
    }
  });
});

async function runAction(action: PluginFolderAction): Promise<void> {
  try {
    const result = await action.run({
      folder: props.folder,
      showToast: (msg, type) => toastService.show(msg, type ?? 'info'),
      isEditMode: true,
    });
    if (result.kind === 'navigate') {
      router.push({
        name: 'folder',
        params: { pluginId: result.pluginId, path: urlPathToSegments(result.urlPath) },
      });
    }
  } catch (err) {
    logger.error(`[FolderListItemActions] action "${action.id}" failed`, err);
    toastService.error(err instanceof Error ? err.message : 'Не удалось выполнить действие');
  }
}
</script>

<template>
  <DropdownMenu v-if="buttonActions.length > 0" :width="220" align="right">
    <template #trigger="{ toggle, setTriggerRef }">
      <div :ref="setTriggerRef" @click.stop>
        <IconButton icon="dots" label="Действия" :data-testid="`folder-list-actions-${folder.id}`" @click="toggle" />
      </div>
    </template>

    <template #default="{ close }">
      <button
        v-for="action in buttonActions"
        :key="action.id"
        type="button"
        class="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-fg leading-tight transition hover:bg-hover-bg"
        :title="action.tooltip ?? action.label"
        :data-testid="`folder-list-action-${action.id}-${folder.id}`"
        @click="
          () => {
            close();
            void runAction(action);
          }
        "
      >
        <Icon v-if="action.icon" :name="action.icon" w="w-4" h="h-4" class="shrink-0 text-fg-muted" />
        <span class="truncate">{{ action.label }}</span>
      </button>
    </template>
  </DropdownMenu>
</template>
