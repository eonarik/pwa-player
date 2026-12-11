<!-- src/components/streamSearch/StreamSearchModal.vue -->
<!--
  Универсальный поиск треков в стримингах: для одного трека или пакета.
  Ядро не знает конкретных плагинов: список — getStreamingPlugins(), поиск —
  searchStreams(), сравнение — fuzzyMatch по порогу из uiSettings.
  Ищутся только треки без источника выбранных стримингов. После поиска
  ненайденные треки остаются в пуле: можно поправить порог и повторить.
-->

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, toRef } from 'vue';
import { applyMatches, type ApplyMatchesResult } from '@/services/streamSearch/apply';
import { useUiSettingsStore } from '@/stores/uiSettings';
import StreamingPluginPicker from '@/components/ui/StreamingPluginPicker.vue';
import StreamMatchList from './StreamMatchList.vue';
import StreamSearchOptions from './StreamSearchOptions.vue';
import { useStreamSearch } from './useStreamSearch';
import ModalLayout from '@/components/molecules/ModalLayout.vue';
import Button from '@/components/atoms/Button.vue';
import Input from '@/components/atoms/Input.vue';
import Spinner from '@/components/atoms/Spinner.vue';
import Icon from '@/components/atoms/Icon.vue';
import { toastService } from '@/services/ui/ToastService';
import type { Track } from '@/types/track';
import { logger } from '@/utils/logger';

const props = defineProps<{
  tracks: Track[];
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const uiSettings = useUiSettingsStore();
const isApplying = ref(false);

const search = useStreamSearch(toRef(props, 'tracks'), isApplying);
const {
  phase,
  groups,
  selectedIds,
  activeCandidate,
  pending,
  progress,
  searchPool,
  skippedCount,
  streamingPlugins,
  selectedPlugins,
  hasStreamingPlugins,
  singlePluginName,
  canSearch,
  chosenMatches,
  persist,
  discard,
} = search;

const thresholdPercent = computed(() => Math.round(uiSettings.searchThreshold * 100));

function onThresholdInput(raw: string): void {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100) return;
  uiSettings.setSearchThreshold(value / 100);
}

let abort: AbortController | null = null;

onBeforeUnmount(() => {
  abort?.abort();
});

async function doSearch(): Promise<void> {
  if (!canSearch.value) return;
  abort = new AbortController();
  const signal = abort.signal;

  try {
    await search.run(signal);
  } catch (err) {
    logger.error('[stream-search] failed', err);
    toastService.error('Поиск не удался');
  } finally {
    abort = null;
  }
}

const applyMetadata = ref(true);
const useAsSource = ref(true);

const canApply = computed(
  () => chosenMatches.value.length > 0 && !isApplying.value && (applyMetadata.value || useAsSource.value),
);

function onClose(): void {
  persist();
  emit('close');
}

async function doApply(): Promise<void> {
  if (!canApply.value) return;
  isApplying.value = true;
  abort = new AbortController();

  try {
    const result = await applyMatches(chosenMatches.value, {
      applyMetadata: applyMetadata.value,
      useAsSource: useAsSource.value,
      signal: abort.signal,
      onProgress: (done, total) => {
        progress.value = { done, total, current: '' };
      },
    });
    reportResult(result);
    discard();
    emit('close');
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    logger.error('[stream-search] apply failed', err);
    toastService.error(err instanceof Error ? err.message : 'Не удалось применить');
  } finally {
    isApplying.value = false;
    progress.value = null;
    abort = null;
  }
}

function reportResult(result: ApplyMatchesResult): void {
  const parts: string[] = [];
  if (result.applied > 0) parts.push(`метаданные: ${result.applied}`);
  if (result.sources > 0) parts.push(`источники: ${result.sources}`);
  if (result.skipped > 0) parts.push(`пропущено: ${result.skipped}`);
  if (result.errors.length > 0) parts.push(`ошибок: ${result.errors.length}`);

  const text = `Готово. ${parts.join(', ')}`;
  if (result.errors.length > 0) toastService.error(text);
  else toastService.success(text);
}
</script>

<template>
  <ModalLayout title="Поиск в стримингах" max-width="lg" @close="onClose">
    <div class="flex flex-col gap-4">
      <!-- Параметры поиска -->
      <div class="flex flex-col gap-2 text-sm text-fg-muted">
        <div class="flex flex-wrap items-center gap-2">
          <span data-testid="stream-search-pool">Треков к поиску: {{ searchPool.length }}</span>
          <span v-if="skippedCount > 0" class="text-xs" data-testid="stream-search-skipped">
            ({{ skippedCount }} уже имеют выбранные стриминги)
          </span>
          <span class="ml-auto flex items-center gap-1.5">
            <span>Порог</span>
            <Icon
              name="info"
              w="w-3.5"
              h="h-3.5"
              class="text-fg-subtle"
              v-tooltip="'Минимальное сходство для совпадения. Ниже порог — больше неточных находок.'"
            />
            <div class="w-20">
              <Input
                :model-value="String(thresholdPercent)"
                type="number"
                class="text-center"
                data-testid="stream-search-threshold"
                @update:model-value="onThresholdInput"
              />
            </div>
            <span class="text-xs text-fg-subtle">%</span>
          </span>
        </div>

        <div v-if="singlePluginName" class="flex items-center gap-2">
          <span>Где искать:</span>
          <span class="text-fg">{{ singlePluginName }}</span>
        </div>
        <div v-else-if="hasStreamingPlugins" class="flex items-center gap-2">
          <span>Где искать:</span>
          <StreamingPluginPicker v-model="selectedPlugins" :plugins="streamingPlugins" />
        </div>
        <p v-else class="text-amber-400">Нет доступных стриминговых сервисов.</p>
      </div>

      <!-- Во время поиска — прогресс -->
      <div v-if="phase === 'searching' && progress" class="flex items-center gap-2 py-4 text-sm text-fg-muted">
        <Spinner size="sm" />
        <span data-testid="stream-search-progress"
          >{{ progress.done }}/{{ progress.total }} ({{ progress.current }})</span
        >
      </div>

      <!-- Финал поиска: список совпадений -->
      <template v-else-if="phase === 'done'">
        <p v-if="groups.length === 0" class="py-4 text-center text-sm text-fg-muted" data-testid="stream-search-empty">
          Совпадений не найдено. Понизьте порог и повторите поиск.
        </p>
        <template v-else>
          <div class="max-h-[50vh] overflow-y-auto">
            <StreamMatchList
              v-model:selected-ids="selectedIds"
              v-model:active-candidate="activeCandidate"
              :groups="groups"
            />
          </div>
        </template>
      </template>
    </div>

    <template #footer>
      <div class="flex flex-col gap-3">
        <p v-if="pending.length > 0" class="text-xs text-fg-muted" data-testid="stream-search-pending">
          Без совпадения: {{ pending.length }}. Понизьте порог и нажмите «Найти ещё (ненайденное)» — поиск пройдётся
          только по ненайденным трекам.
        </p>
        <StreamSearchOptions
          v-if="phase === 'done'"
          v-model:apply-metadata="applyMetadata"
          v-model:use-as-source="useAsSource"
        />
        <div class="flex items-center justify-between gap-2">
          <Button
            v-if="phase !== 'searching'"
            variant="primary"
            size="sm"
            :disabled="!canSearch"
            data-testid="stream-search-run"
            @click="doSearch"
          >
            {{ phase === 'done' ? 'Найти ещё (ненайденное)' : 'Найти совпадения' }}
          </Button>
          <span v-else class="text-xs text-fg-muted">Ищем…</span>

          <div class="flex items-center gap-2">
            <span v-if="progress && isApplying" class="text-xs text-fg-muted">
              {{ progress.done }}/{{ progress.total }}
            </span>
            <Button variant="ghost" :disabled="isApplying" data-testid="stream-search-cancel" @click="onClose">
              Закрыть
            </Button>
            <Button variant="primary" :disabled="!canApply" data-testid="stream-search-apply" @click="doApply">
              {{ isApplying ? 'Применяем…' : 'Применить' }}
            </Button>
          </div>
        </div>
      </div>
    </template>
  </ModalLayout>
</template>
