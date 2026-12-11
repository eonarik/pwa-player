// src/stores/plugins.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises } from '@vue/test-utils';
import { nextTick } from 'vue';
import { setPluginDisconnected } from '@/plugins/registry';
import { usePluginsStore } from './plugins';

const { registryMock } = vi.hoisted(() => ({
  registryMock: { plugins: [] as Array<{ id: string; name: string }> },
}));

vi.mock('@/plugins/registry', async (importOriginal) => {
  const original = (await importOriginal()) as object;
  return {
    ...original,
    getUploadCapablePlugins: vi.fn(async () => registryMock.plugins),
  };
});

describe('usePluginsStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    registryMock.plugins = [];
  });

  it('пустой список до загрузки', () => {
    const store = usePluginsStore();
    expect(store.uploadCapablePlugins).toEqual([]);
    expect(store.loaded).toBe(false);
  });

  it('refreshUploadPlugins заполняет список, ids и флаг loaded', async () => {
    registryMock.plugins = [
      { id: 'cloud-a', name: 'Cloud A' },
      { id: 'cloud-b', name: 'Cloud B' },
    ];
    const store = usePluginsStore();

    await store.refreshUploadPlugins();

    expect(store.uploadCapablePlugins.map((p) => p.id)).toEqual(['cloud-a', 'cloud-b']);
    expect(store.uploadCapableIds.has('cloud-b')).toBe(true);
    expect(store.loaded).toBe(true);
  });

  it('перезагружает список по bump registryVersion', async () => {
    registryMock.plugins = [{ id: 'cloud-a', name: 'Cloud A' }];
    const store = usePluginsStore();
    await store.refreshUploadPlugins();
    expect(store.uploadCapablePlugins.map((p) => p.id)).toEqual(['cloud-a']);

    registryMock.plugins = [
      { id: 'cloud-a', name: 'Cloud A' },
      { id: 'cloud-b', name: 'Cloud B' },
    ];
    setPluginDisconnected('probe-plugin', true);
    await nextTick();
    await flushPromises();

    expect(store.uploadCapablePlugins.map((p) => p.id)).toContain('cloud-b');
  });
});
