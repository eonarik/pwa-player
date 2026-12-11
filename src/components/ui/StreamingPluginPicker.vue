<!-- src/components/ui/StreamingPluginPicker.vue -->
<!--
  Мультивыбор стриминговых сервисов: выпадающий список с чекбоксами.
  Ядро не знает конкретных плагинов — список приходит из getStreamingPlugins().
-->

<script setup lang="ts">
import { computed } from 'vue';
import DropdownMenu from '@/components/molecules/DropdownMenu.vue';
import Checkbox from '@/components/atoms/Checkbox.vue';
import Icon from '@/components/atoms/Icon.vue';
import type { StreamingPluginInfo } from '@/plugins/searchStreams';

const props = defineProps<{
  plugins: StreamingPluginInfo[];
  /** Выбранные id плагинов. */
  modelValue: string[];
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: string[]): void;
}>();

const selected = computed(() => new Set(props.modelValue));

const summary = computed(() => {
  if (props.modelValue.length === 0) return 'Ничего не выбрано';
  if (props.modelValue.length === props.plugins.length) {
    return `Все сервисы (${props.plugins.length})`;
  }
  return props.plugins
    .filter((p) => selected.value.has(p.id))
    .map((p) => p.name)
    .join(', ');
});

function toggle(id: string, enabled: boolean): void {
  const next = new Set(props.modelValue);
  if (enabled) next.add(id);
  else next.delete(id);
  emit('update:modelValue', props.plugins.filter((p) => next.has(p.id)).map((p) => p.id));
}
</script>

<template>
  <DropdownMenu :width="240" align="left">
    <template #trigger="{ toggle: toggleMenu, setTriggerRef }">
      <button
        :ref="setTriggerRef"
        type="button"
        class="flex max-w-64 items-center gap-2 rounded-btn bg-card-bg px-3 py-1.5 text-xs text-fg transition hover:bg-hover-bg"
        data-testid="streaming-plugin-picker"
        @click="toggleMenu"
      >
        <span class="truncate">{{ summary }}</span>
        <Icon name="chevron-down" w="w-3" h="w-3" class="shrink-0 text-fg-muted" />
      </button>
    </template>

    <template #default>
      <div class="flex flex-col gap-0.5 p-2">
        <div v-for="plugin in plugins" :key="plugin.id" :data-testid="`streaming-plugin-${plugin.id}`">
          <Checkbox
            :model-value="selected.has(plugin.id)"
            :label="plugin.name"
            @update:model-value="(v: boolean) => toggle(plugin.id, v)"
          />
        </div>
      </div>
    </template>
  </DropdownMenu>
</template>
