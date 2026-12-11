<!-- src/plugins/shared/MovePickerNode.vue -->

<script setup lang="ts">
import { computed } from 'vue';
import Icon from '@/components/atoms/Icon.vue';
import type { FolderId } from '@/types/ids';
import type { MovePickerNode } from './movePicker.model';

const props = defineProps<{
  node: MovePickerNode;
  depth: number;
  expanded: Set<FolderId>;
  disabledReason: Map<FolderId, string>;
  selectedId: FolderId | null;
}>();

const emit = defineEmits<{
  (e: 'toggle', id: FolderId): void;
  (e: 'select', id: FolderId): void;
}>();

const hasChildren = computed(() => props.node.children.length > 0);
const isExpanded = computed(() => props.expanded.has(props.node.folder.id));
const reason = computed(() => props.disabledReason.get(props.node.folder.id) ?? null);
const isDisabled = computed(() => reason.value !== null);
const isSelected = computed(() => props.selectedId === props.node.folder.id);

function onToggle(e: MouseEvent): void {
  e.stopPropagation();
  emit('toggle', props.node.folder.id);
}

function onSelect(): void {
  if (isDisabled.value) return;
  emit('select', props.node.folder.id);
}
</script>

<template>
  <div>
    <div
      class="flex w-full items-center gap-2 rounded-btn py-2 pr-3 text-left text-sm transition"
      :class="[
        isSelected ? 'bg-active/10 text-active' : 'hover:bg-hover-bg/50',
        isDisabled ? 'cursor-not-allowed text-fg-subtle' : 'cursor-pointer',
      ]"
      :style="{ paddingLeft: `${depth * 20 + 8}px` }"
      :data-testid="`move-picker-folder-${node.folder.id}`"
      :aria-disabled="isDisabled ? 'true' : undefined"
      @click="onSelect"
    >
      <button
        v-if="hasChildren"
        type="button"
        class="flex h-4 w-4 shrink-0 items-center justify-center rounded text-fg-muted transition hover:bg-hover-bg"
        :data-testid="`move-picker-toggle-${node.folder.id}`"
        :aria-label="isExpanded ? 'Свернуть' : 'Развернуть'"
        :aria-expanded="isExpanded"
        :aria-disabled="false"
        @click="onToggle"
      >
        <Icon :name="isExpanded ? 'chevron-down' : 'chevron-right'" w="w-3.5" h="h-3.5" />
      </button>
      <span v-else class="h-4 w-4 shrink-0" aria-hidden="true" />

      <Icon name="folder" w="w-4" h="h-4" class="shrink-0 text-fg-muted" />
      <span class="truncate">{{ node.folder.name }}</span>
      <span v-if="reason" class="ml-auto shrink-0 pl-2 text-[11px] text-fg-subtle">{{ reason }}</span>
    </div>

    <template v-if="hasChildren && isExpanded">
      <MovePickerNode
        v-for="child in node.children"
        :key="child.folder.id"
        :node="child"
        :depth="depth + 1"
        :expanded="expanded"
        :disabled-reason="disabledReason"
        :selected-id="selectedId"
        @toggle="emit('toggle', $event)"
        @select="emit('select', $event)"
      />
    </template>
  </div>
</template>
