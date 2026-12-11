<!-- src/components/download/DownloadTrackList.vue -->

<script setup lang="ts">
/**
 * Список треков в модалке скачивания: чекбокс выбора + статус относительно
 * выбранного назначения. Рамки нет - список читается как обычный плейлист.
 * Компонент презентационный: строки считает вызывающий (`DownloadModal`).
 */
import Icon from '@/components/atoms/Icon.vue';
import type { DownloadRow } from '@/services/download/types';
import type { TrackId } from '@/types/ids';

withDefaults(
  defineProps<{
    rows: DownloadRow[];
    /** Подпись для треков, которые уже лежат в выбранной папке. */
    inTargetLabel?: string;
  }>(),
  { inTargetLabel: 'Уже скачано' },
);

const emit = defineEmits<{ (e: 'toggle', trackId: TrackId): void }>();
</script>

<template>
  <div class="flex flex-col" data-testid="download-modal-tracks">
    <label
      v-for="row in rows"
      :key="row.track.id"
      class="flex items-center gap-3 py-2 text-sm transition"
      :class="
        row.status === 'ready'
          ? 'cursor-pointer hover:bg-hover-bg/60'
          : 'cursor-not-allowed opacity-45'
      "
      :data-testid="`download-modal-track-${row.track.id}`"
    >
      <input
        type="checkbox"
        class="h-4 w-4 shrink-0 cursor-pointer accent-active disabled:cursor-not-allowed"
        :checked="row.checked"
        :disabled="row.status !== 'ready'"
        :data-testid="`download-modal-check-${row.track.id}`"
        @change="emit('toggle', row.track.id)"
      />

      <div class="min-w-0 flex-1">
        <span
          class="line-clamp-2 break-words text-sm"
          :title="row.track.artist + ' — ' + row.track.title"
        >
          {{ row.track.artist }} - {{ row.track.title }}
        </span>

        <span
          v-if="row.status === 'unavailable'"
          class="mt-0.5 block text-xs text-fg-muted"
          data-testid="download-modal-status-unavailable"
        >
          Недоступно: источник трека не поддерживает сохранение
        </span>

        <span
          v-if="row.status === 'in-target'"
          class="mt-0.5 flex items-center gap-1 text-xs text-fg-muted"
          data-testid="download-modal-status-in-target"
        >
          <Icon name="check" w="w-3.5" h="h-3.5" class="text-green-400" />
          {{ inTargetLabel }}
        </span>
      </div>
    </label>

    <p v-if="rows.length === 0" class="py-4 text-center text-sm text-fg-muted">Нет треков</p>
  </div>
</template>
