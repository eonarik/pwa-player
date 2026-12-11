<!-- src/components/streamSearch/StreamMatchList.vue -->
<!--
  Список совпадений: чекбокс «выбрать все», строки «было -> стало» с обложкой,
  процентом сходства и плагинами-пилюлями (при мультивыборе стримингов).
-->

<script setup lang="ts">
import { computed } from 'vue';
import Checkbox from '@/components/atoms/Checkbox.vue';
import Icon from '@/components/atoms/Icon.vue';
import { getPluginName } from '@/plugins/lookup';
import type { TrackMatch, TrackMatchGroup } from '@/services/streamSearch/match';

const props = defineProps<{
  groups: TrackMatchGroup[];
  selectedIds: string[];
  activeCandidate: Record<string, number>;
}>();

const emit = defineEmits<{
  (e: 'update:selectedIds', value: string[]): void;
  (e: 'update:activeCandidate', value: Record<string, number>): void;
}>();

const selected = computed(() => new Set(props.selectedIds));

const allSelected = computed(
  () => props.groups.length > 0 && props.groups.every((g) => selected.value.has(g.track.id)),
);

function toggleAll(enabled: boolean): void {
  emit('update:selectedIds', enabled ? props.groups.map((g) => g.track.id) : []);
}

function toggleOne(trackId: string, enabled: boolean): void {
  const next = new Set(props.selectedIds);
  if (enabled) next.add(trackId);
  else next.delete(trackId);
  emit('update:selectedIds', props.groups.filter((g) => next.has(g.track.id)).map((g) => g.track.id));
}

function setActive(trackId: string, index: number): void {
  emit('update:activeCandidate', { ...props.activeCandidate, [trackId]: index });
}

function activeMatch(group: TrackMatchGroup): TrackMatch {
  return group.candidates[props.activeCandidate[group.track.id] ?? 0] ?? group.candidates[0]!;
}

function formatSimilarity(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function pluginShortName(pluginId: string): string {
  const name = getPluginName(pluginId, pluginId);
  return name.length > 12 ? name.slice(0, 11) + '...' : name;
}
</script>

<template>
  <div class="flex flex-col gap-1" data-testid="stream-search-matches">
    <div class="border-b border-hover-bg px-2 pb-2">
      <Checkbox
        :model-value="allSelected"
        label="Выбрать все"
        data-testid="stream-match-select-all"
        @update:model-value="toggleAll"
      />
    </div>

    <div
      v-for="(g, idx) in groups"
      :key="g.track.id"
      class="flex items-start gap-3 rounded-btn px-2 py-1.5 transition hover:bg-hover-bg"
      :data-testid="`stream-match-${idx}`"
    >
      <Checkbox
        :model-value="selected.has(g.track.id)"
        class="mt-1.5 shrink-0"
        :data-testid="`stream-match-check-${idx}`"
        @update:model-value="(v: boolean) => toggleOne(g.track.id, v)"
      />

      <img
        v-if="activeMatch(g).candidate.coverUrl"
        :src="activeMatch(g).candidate.coverUrl ?? undefined"
        alt=""
        class="h-10 w-10 shrink-0 rounded object-cover"
        loading="lazy"
      />
      <div v-else class="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-card-bg">
        <Icon name="album" w="w-4" h="h-4" class="text-fg-subtle" />
      </div>

      <div class="min-w-0 flex-1 text-xs">
        <p class="line-clamp-2 break-words text-sm text-fg">{{ g.track.artist }} — {{ g.track.title }}</p>
        <p class="line-clamp-2 break-words text-fg-muted">
          <Icon name="arrow-down" w="w-3" h="w-3" class="inline align-text-bottom text-fg-subtle" />
          {{ activeMatch(g).candidate.artist }} — {{ activeMatch(g).candidate.title }}
        </p>
        <!-- Pills when multiple streaming services have candidates -->
        <div v-if="g.candidates.length > 1" class="mt-1 flex flex-wrap gap-1">
          <button
            v-for="(c, ci) in g.candidates"
            :key="c.candidate.pluginId"
            class="rounded-full px-2 py-0.5 text-[10px] font-medium transition"
            :class="
              (props.activeCandidate[g.track.id] ?? 0) === ci
                ? 'bg-accent text-bg'
                : 'bg-card-bg text-fg-muted hover:bg-hover-bg'
            "
            :data-testid="`stream-match-pill-${idx}-${ci}`"
            @click="setActive(g.track.id, ci)"
          >
            {{ pluginShortName(c.candidate.pluginId) }} {{ formatSimilarity(c.similarity) }}
          </button>
        </div>
      </div>

      <span
        class="shrink-0 pt-1 text-xs tabular-nums text-fg-subtle"
        :data-testid="`stream-match-similarity-${idx}`"
      >
        {{ formatSimilarity(activeMatch(g).similarity) }}
      </span>
    </div>
  </div>
</template>
