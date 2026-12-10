<!-- src/components/library/TrackActions.vue -->

<script setup lang="ts">
import { computed } from 'vue';
import { usePlaylistsStore } from '@/stores/playlists';
import { toPlaylistId } from '@/types/ids';
import { getExtensionTrackActions } from '@/plugins/extensions';
import type { Track } from '@/types/track';
import type { PluginTrackAction } from '@/plugins/types';
import TrackReactionButtons from '../ui/TrackReactionButtons.vue';
import DropdownMenu from '@/components/molecules/DropdownMenu.vue';
import IconButton from '@/components/atoms/IconButton.vue';
import PlaylistSubmenu from './PlaylistSubmenu.vue';
import Divider from '../atoms/Divider.vue';
import Icon from '../atoms/Icon.vue';
import TrackMetadataMenu from './TrackMetadataMenu.vue';
import TrackDownloadItem from './TrackDownloadItem.vue';
import { useTrackCapabilities } from '@/composables/useTrackCapabilities';
import { useTrackMetadataActions } from '@/composables/useTrackMetadataActions';
import { useTrackDownloadAction } from '@/composables/useTrackDownloadAction';
import { useStreamSearch } from '@/composables/useStreamSearch';
import { toastService } from '@/services/ui/ToastService';
import { logger } from '@/utils/logger';

const props = defineProps<{
  track: Track;
  playlistId?: string;
  queueIndex?: number;
}>();

const emit = defineEmits<{
  (e: 'removed-from-playlist'): void;
  (e: 'removed-from-queue'): void;
}>();

const playlists = usePlaylistsStore();

const track = computed(() => props.track);

const { isLinear, isLive, isStreaming, canDownload } = useTrackCapabilities(track);

const {
  isSearchingMetadata,
  hasMetadataEdits,
  libraryTrack,
  candidateCount,
  openMetadataEditor,
  openCandidates,
  removeMetadata,
  findMetadata,
} = useTrackMetadataActions(track, { isStreaming });

const { isDownloading, isDownloaded, downloadLabel, onDownload } = useTrackDownloadAction(track, libraryTrack);

const { hasStreamingPlugins, openStreamSearch } = useStreamSearch();

function searchInStreams(close: () => void): void {
  close();
  openStreamSearch([props.track]);
}

function removeFromPlaylist(close: () => void): void {
  const playlistId = toPlaylistId(props.playlistId);
  if (!playlistId) return;
  playlists.removeTrackFromPlaylist(playlistId, props.track.id);
  emit('removed-from-playlist');
  close();
}

function removeFromQueue(close: () => void): void {
  if (props.queueIndex === undefined) return;
  emit('removed-from-queue');
  close();
}

const visibleTrackActions = computed<PluginTrackAction[]>(() => {
  return getExtensionTrackActions().filter((a) => {
    try {
      return a.shouldShow(props.track);
    } catch (err) {
      logger.warn('[TrackActions] trackAction.shouldShow failed', err);
      return false;
    }
  });
});

async function runTrackAction(action: PluginTrackAction): Promise<void> {
  try {
    await action.run({
      track: props.track,
      showToast: (msg, type) => toastService.show(msg, type ?? 'info'),
    });
  } catch (err) {
    logger.error(`[TrackActions] trackAction "${action.id}" failed`, err);
    toastService.error(err instanceof Error ? err.message : 'Не удалось выполнить действие');
  }
}
</script>

<template>
  <div class="flex items-center gap-0.5">
    <TrackReactionButtons v-if="!isLive && !isLinear" :track="track" size="sm" dislike-mode="toggle" />

    <DropdownMenu :width="256">
      <template #trigger="{ toggle, setTriggerRef }">
        <div :ref="setTriggerRef">
          <IconButton icon="dots" label="Действия" data-testid="track-actions-trigger" @click="toggle" />
        </div>
      </template>

      <template #default="{ close }">
        <template v-if="!isLive">
          <PlaylistSubmenu :tracks="[track]" in-dropdown @close="close" />
          <Divider />
        </template>

        <TrackMetadataMenu
          :is-live="isLive"
          :is-linear="isLinear"
          :is-searching="isSearchingMetadata"
          :has-metadata-edits="hasMetadataEdits"
          :is-streaming="isStreaming"
          :candidate-count="candidateCount"
          @find="findMetadata(close)"
          @edit="openMetadataEditor(close)"
          @remove="removeMetadata(close)"
          @candidates="openCandidates(close)"
        />

        <button
          v-if="playlistId"
          type="button"
          class="block w-full px-4 py-2.5 text-left text-sm text-red-400 transition hover:bg-hover-bg"
          data-testid="track-action-remove-from-playlist"
          @click="removeFromPlaylist(close)"
        >
          Убрать из плейлиста
        </button>

        <button
          v-if="queueIndex !== undefined"
          type="button"
          class="block w-full px-4 py-2.5 text-left text-sm text-red-400 transition hover:bg-hover-bg"
          data-testid="track-action-remove-from-queue"
          @click="removeFromQueue(close)"
        >
          Убрать из очереди
        </button>

        <TrackDownloadItem
          v-if="canDownload"
          :is-known="libraryTrack !== null"
          :is-downloaded="isDownloaded"
          :is-downloading="isDownloading"
          :label="downloadLabel"
          @click="onDownload(close)"
        />

        <button
          v-if="hasStreamingPlugins && !isLive && !isLinear"
          type="button"
          class="block w-full px-4 py-2.5 text-left text-sm text-fg transition hover:bg-hover-bg"
          data-testid="track-action-stream-search"
          @click="searchInStreams(close)"
        >
          Найти в стримингах
        </button>

        <!-- Extension track actions -->
        <template v-if="visibleTrackActions.length > 0">
          <Divider />
          <button
            v-for="action in visibleTrackActions"
            :key="action.id"
            type="button"
            class="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-fg leading-tight transition hover:bg-hover-bg"
            :title="action.tooltip ?? action.label"
            :data-testid="`track-action-${action.id}`"
            @click="
              () => {
                close();
                void runTrackAction(action);
              }
            "
          >
            <Icon v-if="action.icon" :name="action.icon" w="w-4" h="h-4" class="shrink-0 text-fg-muted" />
            <span class="truncate">{{ action.label }}</span>
          </button>
        </template>
      </template>
    </DropdownMenu>
  </div>
</template>
