// src/views/home/PluginCard.spec.ts

// oxlint-disable vitest/require-mock-type-parameters

import { describe, it, expect, vi } from 'vitest';
import { ref } from 'vue';
import { mount } from '@vue/test-utils';
import PluginCard from './PluginCard.vue';
import type { DisplayPlugin } from '@/composables/usePluginsList';

const isMobile = ref(false);

vi.mock('@/composables/useMediaQuery', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/composables/useMediaQuery')>();
  return { ...actual, useMediaQuery: () => isMobile };
});

function makePlugin(overrides: Partial<DisplayPlugin> = {}): DisplayPlugin {
  return {
    manifest: { id: 'disk', name: 'Диск', icon: '', version: '1', enabled: true, canDownload: false, entry: vi.fn() },
    plugin: {} as DisplayPlugin['plugin'],
    available: true,
    isDisconnected: false,
    hasCustomData: false,
    hasLocalFiles: false,
    isStateless: false,
    spaceAvailable: false,
    ...overrides,
  } as DisplayPlugin;
}

function mountCard(plugin: DisplayPlugin, extra: Record<string, unknown> = {}) {
  return mount(PluginCard, {
    props: {
      plugin,
      isOffline: false,
      isOpening: false,
      isChecking: false,
      sessionStatus: undefined,
      isBusy: false,
      ...extra,
    },
  });
}

function actionOrder(wrapper: ReturnType<typeof mountCard>): string[] {
  return wrapper
    .findAll('[data-testid^="plugin-"]')
    .map((node) => node.attributes('data-testid') ?? '');
}

describe('PluginCard', () => {
  it('мобила: stateless показывает иконки clear и open, переход последним', async () => {
    isMobile.value = true;
    try {
      const wrapper = mountCard(makePlugin({ isStateless: true, hasCustomData: true }));

      const clear = wrapper.find('[data-testid="plugin-clear"]');
      expect(clear.attributes('aria-label')).toBe('Очистить');

      const open = wrapper.find('[data-testid="plugin-open"]');
      expect(open.attributes('aria-label')).toBe('Открыть');
      expect(open.text()).toBe('');

      expect(actionOrder(wrapper)).toEqual(['plugin-clear', 'plugin-open']);

      await open.trigger('click');
      await clear.trigger('click');

      expect(wrapper.emitted('open')).toHaveLength(1);
      expect(wrapper.emitted('disconnect')).toHaveLength(1);
    } finally {
      isMobile.value = false;
    }
  });

  it('мобила: подключенный плагин показывает иконки disconnect и open, переход последним', async () => {
    isMobile.value = true;
    try {
      const wrapper = mountCard(makePlugin());

      const disconnect = wrapper.find('[data-testid="plugin-disconnect"]');
      expect(disconnect.attributes('aria-label')).toBe('Отключить');

      expect(actionOrder(wrapper)).toEqual(['plugin-disconnect', 'plugin-open']);

      await disconnect.trigger('click');

      expect(wrapper.emitted('disconnect')).toHaveLength(1);
      expect(wrapper.emitted('open')).toBeUndefined();
    } finally {
      isMobile.value = false;
    }
  });

  it('мобила: во время подключения кнопка блокируется и показывает спиннер', () => {
    isMobile.value = true;
    try {
      const wrapper = mountCard(makePlugin({ isDisconnected: true }), { isBusy: true });

      const connect = wrapper.find('[data-testid="plugin-connect"]');
      expect(connect.attributes('aria-label')).toBe('Подключение…');
      expect((connect.element as HTMLButtonElement).disabled).toBe(true);
      expect(connect.html()).toContain('animate-spin');
    } finally {
      isMobile.value = false;
    }
  });

  it('десктоп: текстовые кнопки, open-local и connect эмитят события', async () => {
    const wrapper = mountCard(makePlugin({ isDisconnected: true, spaceAvailable: true, hasLocalFiles: true }));

    const openLocal = wrapper.find('[data-testid="plugin-open-local"]');
    expect(openLocal.text()).toBe('Открыть локально');

    await openLocal.trigger('click');
    await wrapper.find('[data-testid="plugin-connect"]').trigger('click');

    expect(wrapper.emitted('open-local')).toHaveLength(1);
    expect(wrapper.emitted('connect')).toHaveLength(1);
  });

  it('недоступный плагин: connect заблокирован', () => {
    const wrapper = mountCard(makePlugin({ isDisconnected: true, available: false }));

    const connect = wrapper.find('[data-testid="plugin-connect"]');
    expect((connect.element as HTMLButtonElement).disabled).toBe(true);
  });
});
