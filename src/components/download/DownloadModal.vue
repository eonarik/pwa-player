<!-- src/components/download/DownloadModal.vue -->

<script setup lang="ts">
/**
 * Модалка пакетного скачивания треков плейлиста/папки.
 *
 * Показывает список треков с чекбоксами выбора и статусом относительно
 * выбранного назначения (уже в папке / нечего качать / готов), выбор
 * назначения через `DownloadDestinationPicker` и прогресс загрузки.
 *
 * Перед запуском назначение пишется в `uiSettings.downloadTarget`, затем
 * скачиваются только отмеченные треки. Статусы считаются тем же критерием,
 * что и фильтр батча (`selectDownloadable`), поэтому список не расходится
 * с реальным поведением. Ядро не знает конкретных плагинов.
 */
import { computed, onBeforeUnmount, ref } from 'vue';
import ModalLayout from '@/components/molecules/ModalLayout.vue';
import DownloadDestinationPicker from '@/components/download/DownloadDestinationPicker.vue';
import DownloadTrackList from '@/components/download/DownloadTrackList.vue';
import Button from '@/components/atoms/Button.vue';
import { downloadOrchestrator } from '@/services/download/DownloadOrchestrator';
import { downloadSpaceService } from '@/services/download/DownloadSpaceService';
import { resolveDownloadTarget, toDownloadTarget } from '@/services/download/target';
import { downloadRowStatus } from '@/services/download/row-status';
import { useLibraryStore } from '@/stores/library';
import { useUiSettingsStore } from '@/stores/uiSettings';
import { toastService } from '@/services/ui/ToastService';
import { logger } from '@/utils/logger';
import { toFolderId, type TrackId } from '@/types/ids';
import type { Track } from '@/types/track';
import type { DownloadTargetSetting } from '@/stores/uiSettings/schema';
import type { DownloadRow } from '@/services/download/types';

const props = defineProps<{ tracks: Track[] }>();
const emit = defineEmits<{ (e: 'close'): void }>();

const library = useLibraryStore();
const ui = useUiSettingsStore();

// Локальный выбор назначения, инициализирован текущим глобальным значением.
const target = ref<DownloadTargetSetting>({ ...ui.downloadTarget });

/** Снятые пользователем отметки: по умолчанию выбран каждый доступный трек. */
const excluded = ref<Set<TrackId>>(new Set());

const hasSelectable = computed(() =>
  props.tracks.some((track) => downloadRowStatus(track, resolvedTarget.value) === 'ready'),
);

const isDownloading = computed(() => downloadOrchestrator.isBatchDownloading.value);
const progress = computed(() => downloadOrchestrator.batchProgress.value);

const resolvedTarget = computed(() => {
  const id = toFolderId(target.value.folderId);
  const folder = id ? library.getFolder(id) : undefined;
  return toDownloadTarget(target.value, folder ?? null);
});

const rows = computed<DownloadRow[]>(() =>
  props.tracks.map((track) => {
    const status = downloadRowStatus(track, resolvedTarget.value);
    return { track, status, checked: status === 'ready' && !excluded.value.has(track.id) };
  }),
);

const selectedTracks = computed(() => rows.value.filter((r) => r.checked).map((r) => r.track));
const readyCount = computed(() => rows.value.filter((r) => r.status === 'ready').length);
const allInTarget = computed(() => props.tracks.length > 0 && readyCount.value === 0);

const inTargetLabel = computed(() => (resolvedTarget.value.kind === 'cloud' ? 'Уже в папке' : 'Уже скачано'));

const progressPercent = computed(() => {
  const p = progress.value;
  if (!p || p.total === 0) return 0;
  return Math.round((p.done / p.total) * 100);
});

function toggleTrack(trackId: TrackId): void {
  const next = new Set(excluded.value);
  if (next.has(trackId)) next.delete(trackId);
  else next.add(trackId);
  excluded.value = next;
}

function toggleAll(): void {
  if (!hasSelectable.value) return;

  const next = new Set<TrackId>();

  // Если уже все доступные выбраны, снимаем выбор со всех; иначе выбираем все.
  const allSelected =
    rows.value.filter((r) => r.status === 'ready').every((r) => r.checked) &&
    rows.value.some((r) => r.status === 'ready');

  if (!allSelected) {
    // Для частично выбранных: excluded остаётся только для готовых треков
    for (const row of rows.value) {
      if (row.status === 'ready') continue;
      if (!row.checked) next.add(row.track.id);
    }
  }

  excluded.value = next;
}

async function ensureLocalSpace(): Promise<boolean> {
  if (downloadSpaceService.needsPermission.value) {
    const state = await downloadSpaceService.requestAccess();
    if (state !== 'granted') {
      toastService.error('Нет доступа к папке скачивания');
      return false;
    }
    return true;
  }
  if (downloadSpaceService.hasSpace.value) return true;

  const handle = await downloadSpaceService.pickSpace();
  if (!handle) {
    toastService.info('Папка для скачивания не выбрана');
    return false;
  }
  return true;
}

async function startDownload(): Promise<void> {
  if (isDownloading.value || selectedTracks.value.length === 0) return;

  // Назначение фиксируем в настройках: оркестратор резолвит его оттуда.
  ui.setDownloadTarget(target.value);
  const { target: finalTarget } = await resolveDownloadTarget();

  if (finalTarget.kind === 'local' && !(await ensureLocalSpace())) return;

  try {
    const result = await downloadOrchestrator.downloadMany(selectedTracks.value);

    if (result.aborted) {
      toastService.info(`Отменено. Скачано: ${result.succeeded}, пропущено: ${result.skipped}`);
      return;
    }

    if (result.failed > 0) {
      toastService.error(`Скачано: ${result.succeeded}, ошибок: ${result.failed}`);
    } else if (result.succeeded > 0) {
      toastService.success(`Скачано: ${result.succeeded}`);
    } else if (result.skipped > 0) {
      toastService.info(`Все ${result.skipped} треков уже в назначении`);
    }
  } catch (err) {
    logger.error('[DownloadModal] batch failed', err);
    toastService.error(err instanceof Error ? err.message : 'Не удалось скачать');
  }
}

function cancelDownload(): void {
  downloadOrchestrator.cancelBatch();
}

function closeModal(): void {
  if (isDownloading.value) cancelDownload();
  emit('close');
}

onBeforeUnmount(() => {
  if (isDownloading.value) cancelDownload();
});
</script>

<template>
  <ModalLayout title="Скачать треки" max-width="lg" :disable-backdrop-close="isDownloading" @close="closeModal">
    <div class="flex flex-col gap-4">
      <div class="rounded-btn bg-card-bg px-4 py-3">
        <div class="max-w-[50%]">
          <DownloadDestinationPicker v-model="target" class="w-full max-w-sm shrink-0" />
        </div>
      </div>

      <!-- Прогресс -->
      <div v-if="isDownloading" class="flex flex-col gap-2">
        <div class="h-1.5 w-full overflow-hidden rounded-full bg-card-bg">
          <div
            class="h-full rounded-full bg-accent transition-all"
            :style="{ width: `${progressPercent}%` }"
            data-testid="download-modal-progress-bar"
          />
        </div>
        <p class="truncate text-xs text-fg-muted" data-testid="download-modal-progress-text">
          {{ progress ? `${progress.done}/${progress.total}` : 'Подготовка…' }}
          <span v-if="progress?.currentName"> · {{ progress.currentName }}</span>
        </p>
      </div>

      <div class="flex items-center gap-2 text-xs text-fg-muted">
        <input
          type="checkbox"
          class="h-4 w-4 shrink-0 cursor-pointer accent-active disabled:cursor-not-allowed"
          :checked="
            hasSelectable && rows.length > 0 && rows.filter((r) => r.status === 'ready').every((r) => r.checked)
          "
          :disabled="!hasSelectable"
          data-testid="download-modal-check-all"
          @change="toggleAll"
        />
        <span>Выбрать все доступные</span>
      </div>

      <div class="max-h-80 overflow-y-auto">
        <DownloadTrackList :rows="rows" :in-target-label="inTargetLabel" @toggle="toggleTrack" />
      </div>

      <p v-if="allInTarget" class="text-xs text-fg-muted" data-testid="download-modal-all-done">
        Все треки уже в выбранной папке.
      </p>
    </div>

    <template #footer>
      <div class="flex items-center justify-between gap-3">
        <p class="text-xs text-fg-muted" data-testid="download-modal-selected-count">
          Выбрано: {{ selectedTracks.length }}
        </p>
        <div class="flex items-center gap-2">
          <Button variant="ghost" size="sm" data-testid="download-modal-close" @click="closeModal">Закрыть</Button>
          <Button
            v-if="isDownloading"
            variant="danger"
            size="sm"
            data-testid="download-modal-cancel"
            @click="cancelDownload"
          >
            Отменить
          </Button>
          <Button
            v-else
            variant="primary"
            size="sm"
            :disabled="selectedTracks.length === 0"
            data-testid="download-modal-start"
            @click="startDownload"
          >
            Скачать
          </Button>
        </div>
      </div>
    </template>
  </ModalLayout>
</template>
