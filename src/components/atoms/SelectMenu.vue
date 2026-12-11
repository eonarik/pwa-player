<!-- src/components/atoms/SelectMenu.vue -->
<!--
  Выпадающий выбор одного значения: кнопка-триггер + список.
  Нативный select не используется - оформление и поведение наши.
-->

<script setup lang="ts">
import { computed } from 'vue';
import { useMenu } from '@/composables/useMenu';
import Icon from './Icon.vue';
import type { IconName } from '@/components/icons';

interface SelectOption {
  value: string;
  label: string;
}

const props = withDefaults(
  defineProps<{
    modelValue: string;
    options: SelectOption[];
    disabled?: boolean;
    /** Подпись, когда значение не выбрано. */
    placeholder?: string;
    /** Иконка внутри триггера слева от текста. */
    icon?: IconName | '';
    /** Ширина списка в px; 0 - равна ширине триггера. */
    width?: number;
  }>(),
  { disabled: false, placeholder: '', icon: '', width: 0 },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
}>();

const { isOpen, setTriggerRef, dropdownStyle, toggle, close } = useMenu({
  width: props.width || 224,
  fullWidth: props.width === 0,
  align: 'left',
});

const selectedLabel = computed(
  () => props.options.find((opt) => opt.value === props.modelValue)?.label ?? props.placeholder,
);

function pick(value: string): void {
  close();
  if (value !== props.modelValue) emit('update:modelValue', value);
}
</script>

<template>
  <div class="relative min-w-0">
    <button
      :ref="setTriggerRef"
      type="button"
      :disabled="disabled"
      :aria-expanded="isOpen"
      class="flex min-w-0 w-full items-center gap-2 rounded-btn bg-bg-elevated px-2 py-1 text-left text-sm text-fg transition hover:bg-hover-bg disabled:cursor-not-allowed disabled:opacity-50"
      data-testid="select-menu-trigger"
      @click="toggle()"
    >
      <Icon v-if="icon" :name="icon" w="w-4" h="h-4" class="shrink-0 text-active" />
      <span class="min-w-0 flex-1 truncate">{{ selectedLabel }}</span>
      <Icon name="chevron-down" w="w-3" h="h-3" class="shrink-0 text-fg-muted" />
    </button>

    <Teleport to="body">
      <div
        v-if="isOpen"
        class="fixed z-[200] overflow-y-auto rounded-md border border-hover-bg/70 bg-bg-elevated shadow-lg"
        :style="dropdownStyle"
        @click.stop
      >
        <button
          v-for="opt in options"
          :key="opt.value"
          type="button"
          class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-fg transition hover:bg-hover-bg"
          :class="opt.value === modelValue ? 'text-active' : ''"
          :data-testid="`select-menu-option-${opt.value}`"
          @click="pick(opt.value)"
        >
          <span class="truncate">{{ opt.label }}</span>
          <Icon v-if="opt.value === modelValue" name="check" w="w-3.5" h="h-3.5" class="ml-auto shrink-0" />
        </button>
      </div>
    </Teleport>
  </div>
</template>
