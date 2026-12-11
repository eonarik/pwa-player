<!-- src/views/playlist/PlaylistHeader.vue -->

<script setup lang="ts">
import { ref } from 'vue';
import DropdownMenu from '@/components/molecules/DropdownMenu.vue';
import IconButton from '@/components/atoms/IconButton.vue';
import Icon from '@/components/atoms/Icon.vue';
import Divider from '@/components/atoms/Divider.vue';
import PlaylistShareMenu from '@/components/playlists/PlaylistShareMenu.vue';
import CreateFolderModal from '@/plugins/shared/CreateFolderModal.vue';
import { modalService } from '@/services/ui/ModalService';
import { useStreamSearch } from '@/composables/useStreamSearch';
import { useDownloadModal } from '@/composables/useDownloadModal';
import type { Playlist } from '@/types/collection';
import type { Track } from '@/types/track';

const props = defineProps<{
  playlist: Playlist;
  isFavorites: boolean;
  resolvedTracks: Track[];
  unavailableCount: number;
}>();

const emit = defineEmits<{
  (e: 'rename', value: string): void;
  (e: 'delete'): void;
}>();

const shareMenu = ref<InstanceType<typeof PlaylistShareMenu> | null>(null);

const { openStreamSearch } = useStreamSearch();
const { open: openDownloadModal } = useDownloadModal();

async function onRename(): Promise<void> {
  // Переиспользуем общий CreateFolderModal: он умеет предзаполнение имени
  // и инлайн-валидацию, в отличие от modalService type: 'input'.
  await modalService
    .show<string | null>({
      title: 'Переименовать плейлист',
      type: 'custom',
      component: CreateFolderModal,
      props: {
        title: 'Переименовать плейлист',
        label: 'Название',
        initialName: props.playlist.name,
        submitLabel: 'Сохранить',
        validateName: (name: string): string | null => {
          if (!name.trim()) return 'Введите название';
          if (name === props.playlist.name) return 'Название не изменилось';
          return null;
        },
        onSubmit: async (newName: string): Promise<string | null> => {
          emit('rename', newName);
          return newName;
        },
      },
      disableBackdropClose: true,
    })
    .catch(() => null);
}

function onDelete(): void {
  // Подтверждение и удаление — ответственность родителя (PlaylistRoute).
  emit('delete');
}
</script>

<template>
  <div class="flex items-center gap-2">
    <DropdownMenu :width="220" align="right">
      <template #trigger="{ toggle, setTriggerRef }">
        <div :ref="setTriggerRef">
          <IconButton icon="dots" label="Действия" data-testid="playlist-actions-trigger" @click="toggle" />
        </div>
      </template>

      <template #default="{ close }">
        <!-- Поделиться -->
        <button
          type="button"
          class="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-fg transition hover:bg-hover-bg disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="playlist-action-share"
          @click="shareMenu?.open(); close()"
        >
          <Icon name="share" w="w-4" h="h-4" class="shrink-0 text-fg-muted" />
          Поделиться
        </button>

        <!-- Найти в стримингах -->
        <button
          type="button"
          class="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-fg transition hover:bg-hover-bg disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="playlist-action-stream-search"
          @click="openStreamSearch(resolvedTracks); close()"
        >
          <Icon name="search" w="w-4" h="h-4" class="shrink-0 text-fg-muted" />
          Найти в стримингах
        </button>

        <Divider />

        <!-- Скачать -->
        <button
          type="button"
          class="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-fg transition hover:bg-hover-bg disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="playlist-action-download"
          @click="openDownloadModal(resolvedTracks); close()"
        >
          <Icon name="download" w="w-4" h="h-4" class="shrink-0 text-fg-muted" />
          Скачать
        </button>

        <Divider v-if="!isFavorites" />

        <!-- Переименовать -->
        <button
          v-if="!isFavorites"
          type="button"
          class="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-fg transition hover:bg-hover-bg disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="playlist-action-rename"
          @click="
            () => {
              close();
              void onRename();
            }
          "
        >
          <Icon name="pencil" w="w-4" h="h-4" class="shrink-0 text-fg-muted" />
          Переименовать
        </button>

        <!-- Удалить -->
        <button
          v-if="!isFavorites"
          type="button"
          class="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-red-400 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="playlist-action-delete"
          @click="onDelete(); close()"
        >
          <Icon name="trash" w="w-4" h="h-4" class="shrink-0" />
          Удалить
        </button>
      </template>
    </DropdownMenu>

    <!-- Скрытый компонент для модалки шаринга -->
    <PlaylistShareMenu ref="shareMenu" :playlist="playlist" :hide-trigger="true" />
  </div>
</template>
