<!-- src/views/home/PluginCard.vue -->

<script setup lang="ts">
import PluginCardIcon from '@/components/molecules/PluginCardIcon.vue';
import { findHomeCard } from '@/plugins/extensions';
import type { DisplayPlugin, SessionStatus } from '@/composables/usePluginsList';
import { computed, defineAsyncComponent, type Component } from 'vue';
import PluginCardActions from '@/components/molecules/PluginCardActions.vue';
import type { PluginCardAction } from '@/components/molecules/pluginCardAction';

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

const pluginDisabled = computed(() => !props.plugin.available || props.sessionStatus === 'unavailable');

const connectAction = computed<PluginCardAction>(() => ({
  testid: 'plugin-connect',
  label: props.isBusy ? 'Подключение…' : 'Подключить',
  icon: props.isBusy ? 'spinner' : 'link',
  iconClass: props.isBusy ? 'animate-spin' : undefined,
  primary: true,
  disabled: props.isBusy || props.isChecking || pluginDisabled.value,
  run: () => emit('connect'),
}));

const actions = computed<PluginCardAction[]>(() => {
  const blocked = props.isChecking || pluginDisabled.value;
  const blockedOpen = blocked || props.isOpening;

  // Переход в плагин всегда последняя кнопка карточки.
  if (props.plugin.isStateless) {
    const list: PluginCardAction[] = [];

    if (props.plugin.hasCustomData) {
      list.push({
        testid: 'plugin-clear',
        label: 'Очистить',
        icon: 'trash',
        disabled: blocked,
        run: () => emit('disconnect'),
      });
    }

    list.push({
      testid: 'plugin-open',
      label: 'Открыть',
      icon: 'arrow-right',
      primary: true,
      disabled: blockedOpen,
      run: () => emit('open'),
    });

    return list;
  }

  if (!props.plugin.isDisconnected) {
    return [
      {
        testid: 'plugin-disconnect',
        label: 'Отключить',
        icon: 'logout',
        disabled: props.isBusy || blocked,
        run: () => emit('disconnect'),
      },
      {
        testid: 'plugin-open',
        label: 'Открыть',
        icon: 'arrow-right',
        primary: true,
        disabled: blockedOpen,
        run: () => emit('open'),
      },
    ];
  }

  if (props.plugin.spaceAvailable && props.plugin.hasLocalFiles) {
    return [
      {
        testid: 'plugin-open-local',
        label: 'Открыть локально',
        icon: 'folder',
        disabled: blockedOpen,
        run: () => emit('open-local'),
      },
      connectAction.value,
    ];
  }

  return [{ ...connectAction.value, disabled: !props.plugin.available || connectAction.value.disabled }];
});
</script>

<template>
  <div :data-plugin-id="plugin.manifest.id" class="rounded-card bg-card-bg p-4 transition hover:bg-hover-bg">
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
  </div>
</template>
