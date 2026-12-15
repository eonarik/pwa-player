<!-- src/plugins/local/LocalPluginCard.vue -->

<script setup lang="ts">
import PluginCardActions from '@/components/molecules/PluginCardActions.vue';
import PluginCardIcon from '@/components/molecules/PluginCardIcon.vue';
import type { PluginCardAction } from '@/components/molecules/pluginCardAction';
import type { DisplayPlugin, SessionStatus } from '@/composables/usePluginsList';
import { computed } from 'vue';

const props = defineProps<{
  plugin: DisplayPlugin;
  isOffline: boolean;
  isOpening: boolean;
  isChecking: boolean;
  sessionStatus: SessionStatus | undefined;
  isBusy: boolean;
}>();

const emit = defineEmits<{
  (e: 'open'): void;
  (e: 'connect'): void;
  (e: 'open-settings'): void;
}>();

const isConnected = computed(() => props.plugin.available && !props.plugin.isDisconnected);

const statusText = computed(() => {
  if (!props.plugin.available) return 'Недоступно в этом браузере';
  if (props.isOpening) return 'Открытие…';
  if (props.isChecking) return 'Проверка доступности…';
  if (!props.plugin.isDisconnected) return 'Подключено';
  return 'Отключено';
});

const actions = computed<PluginCardAction[]>(() => {
  if (isConnected.value) {
    return [
      {
        testid: 'plugin-connect',
        label: 'Добавить ещё папку',
        icon: 'plus',
        disabled: props.isChecking || props.isOpening,
        run: () => emit('open-settings'),
      },
      {
        testid: 'plugin-open',
        label: 'Открыть',
        icon: 'arrow-right',
        primary: true,
        disabled: props.isChecking || props.isOpening,
        run: () => emit('open'),
      },
    ];
  }

  return [
    {
      testid: 'plugin-connect',
      label: props.isBusy ? 'Подключение…' : 'Добавить папку',
      icon: props.isBusy ? 'spinner' : 'plus',
      iconClass: props.isBusy ? 'animate-spin' : undefined,
      disabled: !props.plugin.available || props.isBusy || props.isChecking,
      run: () => emit('connect'),
    },
  ];
});
</script>

<template>
  <div class="flex items-center gap-4">
    <PluginCardIcon :icon="plugin.manifest.icon" :name="plugin.manifest.name" :is-opening="isOpening" />

    <div class="min-w-0 flex-1">
      <p class="truncate text-sm font-medium text-fg">
        {{ plugin.manifest.name }}
      </p>
      <p class="truncate text-xs text-fg-muted">
        {{ statusText }}
      </p>
    </div>

    <PluginCardActions :actions="actions" />
  </div>
</template>
