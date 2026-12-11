<!-- src/views/settings/SourcePriorityList.vue -->

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { VueDraggable } from 'vue-draggable-plus';
import { storeToRefs } from 'pinia';
import { useUiSettingsStore } from '@/stores/uiSettings';
import { getPlugins } from '@/plugins/registry';
import { getPluginName } from '@/plugins/lookup';
import Icon from '@/components/atoms/Icon.vue';
import IconButton from '@/components/atoms/IconButton.vue';
import Checkbox from '@/components/atoms/Checkbox.vue';

interface SourceRow {
  id: string;
  label: string;
  enabled: boolean;
}

const uiSettings = useUiSettingsStore();
const { sourcePriorityOrder, sourcePriorityEnabled, autoSkipOnError } = storeToRefs(uiSettings);

const allSources = computed<{ id: string; label: string }[]>(() => {
  const plugins = getPlugins()
    .filter((m) => m.sourcePriority !== undefined)
    .sort((a, b) => (a.sourcePriority ?? 0) - (b.sourcePriority ?? 0))
    .map((m) => ({
      id: m.id,
      label: getPluginName(m.id, m.name),
    }));
  return plugins;
});

/** Локальная модель для drag-and-drop: полный порядок всех id. */
const orderedIds = ref<string[]>([]);
let syncingFromStore = false;

// Стор → orderedIds
watch(
  sourcePriorityOrder,
  (order) => {
    syncingFromStore = true;
    const seen = new Set(order);
    const next = [...order];
    for (const p of allSources.value) {
      if (!seen.has(p.id)) {
        next.push(p.id);
        seen.add(p.id);
      }
    }
    orderedIds.value = next;
    void Promise.resolve().then(() => {
      syncingFromStore = false;
    });
  },
  { immediate: true },
);

// orderedIds → стор
watch(
  orderedIds,
  (next) => {
    if (syncingFromStore) return;
    uiSettings.setSourcePriorityOrder(next);
  },
  { deep: true },
);

const rows = computed<SourceRow[]>(() => {
  const available = new Map(allSources.value.map((p) => [p.id, p]));
  const result: SourceRow[] = [];
  for (const id of orderedIds.value) {
    const p = available.get(id);
    if (!p) continue;
    result.push({
      ...p,
      enabled: sourcePriorityEnabled.value[id] !== false,
    });
  }
  return result;
});

function onToggle(id: string, enabled: boolean): void {
  uiSettings.toggleSourcePriority(id, enabled);
}

function moveUp(index: number): void {
  const arr = [...orderedIds.value];
  if (index <= 0 || index >= arr.length) return;
  const [item] = arr.splice(index, 1);
  arr.splice(index - 1, 0, item!);
  orderedIds.value = arr;
}

function moveDown(index: number): void {
  const arr = [...orderedIds.value];
  if (index < 0 || index >= arr.length - 1) return;
  const [item] = arr.splice(index, 1);
  arr.splice(index + 1, 0, item!);
  orderedIds.value = arr;
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <p class="text-xs text-fg-muted px-1">
      Порядок воспроизведения источников. Выключенные источники пропускаются.
    </p>

    <VueDraggable
      v-if="rows.length > 0"
      v-model="orderedIds"
      :animation="150"
      handle=".drag-handle"
      class="flex flex-col gap-1"
    >
      <div
        v-for="(row, index) in rows"
        :key="row.id"
        class="flex items-center gap-2 bg-card-bg px-3 py-2 rounded-btn transition"
        :class="!row.enabled ? 'opacity-60' : ''"
      >
        <button
          type="button"
          class="drag-handle cursor-grab active:cursor-grabbing text-fg-subtle hover:text-fg p-1 touch-none"
          aria-label="Перетащить"
        >
          <Icon name="menu" w="w-4" h="h-4" />
        </button>

        <Checkbox
          :model-value="row.enabled"
          :label="row.label"
          @update:model-value="(v: boolean) => onToggle(row.id, v)"
        />

        <div class="ml-auto flex items-center gap-0.5">
          <IconButton
            icon="arrow-up"
            variant="ghost"
            size="sm"
            label="Вверх"
            :disabled="index === 0"
            @click="moveUp(index)"
          />
          <IconButton
            icon="arrow-down"
            variant="ghost"
            size="sm"
            label="Вниз"
            :disabled="index === rows.length - 1"
            @click="moveDown(index)"
          />
        </div>
      </div>
    </VueDraggable>

    <div v-if="rows.length === 0" class="bg-card-bg px-3 py-3 rounded-btn text-xs text-fg-muted text-center">
      Нет доступных источников воспроизведения.
    </div>

    <div class="bg-card-bg px-4 py-3 mt-2">
      <Checkbox
        v-model="autoSkipOnError"
        label="Автоматически переходить к следующему треку при ошибке"
        description="Если все источники трека недоступны, пропустить его и играть дальше"
      />
    </div>
  </div>
</template>
