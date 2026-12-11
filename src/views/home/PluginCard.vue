<!-- src/views/home/PluginCard.vue -->

<script setup lang="ts">
import PluginCardIcon from '@/components/molecules/PluginCardIcon.vue';
import { findHomeCard } from '@/plugins/extensions';
import type { DisplayPlugin, SessionStatus } from '@/composables/usePluginsList';
import { computed, defineAsyncComponent, type Component } from 'vue';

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
  (e: 'open-local'): void;
  (e: 'connect'): void;
  (e: 'disconnect'): void;
  (e: 'open-settings'): void;
}>();

// Кастомная карточка плагина (или null → стандартный вид ядра).
const homeCardLoader = findHomeCard(props.plugin.manifest.id);
const customCard: Component | null = homeCardLoader
  ? defineAsyncComponent(() => homeCardLoader().then((m) => m.default))
  : null;

// Контекст для кастомной карточки (совпадает с props ядра).
const cardContext = computed(() => ({
  plugin: props.plugin,
  isOffline: props.isOffline,
  isOpening: props.isOpening,
  isChecking: props.isChecking,
  sessionStatus: props.sessionStatus,
  isBusy: props.isBusy,
}));

const statusText = computed(() => {
  if (!props.plugin.available) return 'Недоступно в этом браузере';
  if (props.isOffline) return 'Офлайн';
  if (props.isOpening) return 'Открытие…';
  if (props.isChecking) return 'Проверка доступности…';
  if (props.sessionStatus === 'expired') return 'Сессия истекла';
  if (props.sessionStatus === 'unavailable') return 'Сервер недоступен';
  if (props.plugin.isStateless) return 'Доступно';
  if (!props.plugin.isDisconnected) return 'Подключено';
  if (props.plugin.hasLocalFiles) return 'Отключено (есть локальные файлы)';
  return 'Отключено';
});
</script>

<template>
  <div
    :data-plugin-id="plugin.manifest.id"
    class="rounded-card bg-card-bg p-4 transition hover:bg-hover-bg"
  >
    <!-- Кастомная карточка плагина (расширение homeCard) -->
    <component
      v-if="customCard"
      :is="customCard"
      v-bind="cardContext"
      @open="emit('open')"
      @open-local="emit('open-local')"
      @connect="emit('connect')"
      @disconnect="emit('disconnect')"
      @open-settings="emit('open-settings')"
    />

    <!-- Стандартная карточка ядра -->
    <div v-else class="flex items-center gap-4">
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
      </div>

      <div class="flex shrink-0 items-center gap-2">
        <template v-if="plugin.isStateless">
          <button
            type="button"
            class="rounded-btn bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="isChecking || isOpening"
            data-testid="plugin-open"
            @click="emit('open')"
          >
            Открыть
          </button>
          <button
            v-if="plugin.hasCustomData"
            type="button"
            class="rounded-btn bg-card-bg px-3 py-2 text-xs text-fg-muted transition hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="isChecking"
            data-testid="plugin-clear"
            @click="emit('disconnect')"
          >
            Очистить
          </button>
        </template>

        <template v-else-if="!plugin.isDisconnected">
          <button
            type="button"
            class="rounded-btn bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="isChecking || isOpening"
            data-testid="plugin-open"
            @click="emit('open')"
          >
            Открыть
          </button>
          <button
            type="button"
            class="rounded-btn bg-card-bg px-3 py-2 text-xs text-fg-muted transition hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="isBusy || isChecking"
            data-testid="plugin-disconnect"
            @click="emit('disconnect')"
          >
            Отключить
          </button>
        </template>

        <template v-else-if="plugin.spaceAvailable && plugin.hasLocalFiles">
          <button
            type="button"
            class="rounded-btn bg-card-bg px-3 py-2 text-xs text-fg-muted transition hover:bg-hover-bg hover:text-fg disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="isChecking || isOpening"
            data-testid="plugin-open-local"
            @click="emit('open-local')"
          >
            Открыть локально
          </button>
          <button
            type="button"
            class="rounded-btn bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="isBusy || isChecking"
            data-testid="plugin-connect"
            @click="emit('connect')"
          >
            {{ isBusy ? 'Подключение…' : 'Подключить' }}
          </button>
        </template>

        <button
          v-else
          type="button"
          class="rounded-btn bg-card-bg px-4 py-2 text-sm text-fg transition hover:bg-hover-bg disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="!plugin.available || isBusy || isChecking"
          data-testid="plugin-connect"
          @click="emit('connect')"
        >
          {{ isBusy ? 'Подключение…' : 'Подключить' }}
        </button>
      </div>
    </div>
  </div>
</template>

