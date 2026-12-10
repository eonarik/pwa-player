<!-- src/plugins/local/LocalPluginCard.vue -->

<script setup lang="ts">
import PluginCardIcon from '@/components/molecules/PluginCardIcon.vue';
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
</script>

<template>
  <div class="flex items-center gap-4">
    <PluginCardIcon
      :icon="plugin.manifest.icon"
      :name="plugin.manifest.name"
      :is-opening="isOpening"
    />

    <div class="min-w-0 flex-1">
      <p class="truncate text-sm font-medium text-fg">
        {{ plugin.manifest.name }}
      </p>
      <p class="truncate text-xs text-fg-muted">
        {{ statusText }}
      </p>
      <!-- Управление и отключение вынесены в настройки плагина -->
      <button
        v-if="isConnected"
        type="button"
        class="truncate text-xs text-fg-muted underline-offset-2 transition hover:text-fg hover:underline"
        data-testid="plugin-open-settings"
        @click="emit('open-settings')"
      >
        Управление папками и отключение
      </button>
    </div>

    <div class="flex shrink-0 items-center gap-2">
      <!-- Подключен: добавить ещё папку + открыть -->
      <template v-if="isConnected">
        <button
          type="button"
          class="rounded-btn bg-card-bg px-3 py-2 text-xs text-fg-muted transition hover:bg-hover-bg hover:text-fg disabled:opacity-50 disabled:cursor-not-allowed"
          :disabled="isChecking || isOpening"
          data-testid="plugin-connect"
          @click="emit('open-settings')"
        >
          Добавить ещё папку
        </button>
        <button
          type="button"
          class="rounded-btn bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed"
          :disabled="isChecking || isOpening"
          data-testid="plugin-open"
          @click="emit('open')"
        >
          Открыть
        </button>
      </template>

      <!-- Отключен: одна кнопка добавить папку -->
      <button
        v-else
        type="button"
        class="rounded-btn bg-card-bg px-4 py-2 text-sm text-fg transition hover:bg-hover-bg disabled:cursor-not-allowed disabled:opacity-50"
        :disabled="!plugin.available || isBusy || isChecking"
        data-testid="plugin-connect"
        @click="emit('connect')"
      >
        {{ isBusy ? 'Подключение…' : 'Добавить папку' }}
      </button>
    </div>
  </div>
</template>
