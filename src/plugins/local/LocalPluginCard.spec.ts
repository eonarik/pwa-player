// src/plugins/local/LocalPluginCard.spec.ts

// oxlint-disable vitest/require-mock-type-parameters

import { describe, it, expect, vi } from 'vitest';
import { ref } from 'vue';
import { mount } from '@vue/test-utils';
import LocalPluginCard from './LocalPluginCard.vue';
import type { DisplayPlugin } from '@/composables/usePluginsList';

const isMobile = ref(false);

vi.mock('@/composables/useMediaQuery', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/composables/useMediaQuery')>();
  return { ...actual, useMediaQuery: () => isMobile };
});

function makePlugin(overrides: Partial<DisplayPlugin> = {}): DisplayPlugin {
  return {
    manifest: { id: 'local', name: 'Локальные', icon: '', version: '1', enabled: true, canDownload: false, entry: vi.fn() },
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
  return mount(LocalPluginCard, {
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

describe('LocalPluginCard', () => {
  it('подключен: показывает кнопки connect и open, переход последним', () => {
    const wrapper = mountCard(makePlugin());

    expect(wrapper.find('[data-testid="plugin-open"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="plugin-connect"]').exists()).toBe(true);

    const order = wrapper
      .findAll('[data-testid^="plugin-"]')
      .map((node) => node.attributes('data-testid'));
    expect(order).toEqual(['plugin-connect', 'plugin-open']);
  });

  it('подключен: connect эмитит open-settings (не connect)', async () => {
    const wrapper = mountCard(makePlugin());

    await wrapper.find('[data-testid="plugin-connect"]').trigger('click');

    expect(wrapper.emitted('open-settings')).toHaveLength(1);
    expect(wrapper.emitted('connect')).toBeUndefined();
  });

  it('подключен: open эмитит open', async () => {
    const wrapper = mountCard(makePlugin());

    await wrapper.find('[data-testid="plugin-open"]').trigger('click');

    expect(wrapper.emitted('open')).toHaveLength(1);
  });

  it('подключен: на мобиле иконки add/open эмитят open-settings и open', async () => {
    isMobile.value = true;
    try {
      const wrapper = mountCard(makePlugin());

      const connect = wrapper.find('[data-testid="plugin-connect"]');
      expect(connect.attributes('aria-label')).toBe('Добавить ещё папку');
      expect(connect.text()).toBe('');

      await connect.trigger('click');

      expect(wrapper.emitted('open-settings')).toHaveLength(1);

      const open = wrapper.find('[data-testid="plugin-open"]');
      expect(open.attributes('aria-label')).toBe('Открыть');

      await open.trigger('click');
      expect(wrapper.emitted('open')).toHaveLength(1);
    } finally {
      isMobile.value = false;
    }
  });

  it('отключен: одна кнопка connect, нет open', async () => {
    const wrapper = mountCard(makePlugin({ isDisconnected: true }));

    expect(wrapper.find('[data-testid="plugin-open"]').exists()).toBe(false);

    const btn = wrapper.find('[data-testid="plugin-connect"]');
    expect(btn.exists()).toBe(true);

    await btn.trigger('click');
    expect(wrapper.emitted('connect')).toHaveLength(1);
  });

  it('недоступен: кнопка connect заблокирована', () => {
    const wrapper = mountCard(makePlugin({ available: false }));

    const btn = wrapper.find('[data-testid="plugin-connect"]');
    expect(btn.exists()).toBe(true);
    expect((btn.element as HTMLButtonElement).disabled).toBe(true);
  });
});
