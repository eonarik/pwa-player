// src/stores/uiSettings.downloadTarget.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useUiSettingsStore } from './uiSettings';

vi.mock('@/plugins/registry', () => ({ getPlugins: () => [] }));

const UI_SETTINGS_KEY = 'player:uiSettings';

describe('uiSettings: downloadTarget', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  it('default — локальная папка', () => {
    const ui = useUiSettingsStore();
    ui.load();

    expect(ui.downloadTarget).toEqual({ pluginId: null, folderId: null });
  });

  it('persist/restore облачного назначения', () => {
    const ui1 = useUiSettingsStore();
    ui1.load();
    ui1.setDownloadTarget({ pluginId: 'yandex-disk', folderId: 'folder-1' });
    ui1.flush();

    setActivePinia(createPinia());
    const ui2 = useUiSettingsStore();
    ui2.load();

    expect(ui2.downloadTarget).toEqual({ pluginId: 'yandex-disk', folderId: 'folder-1' });
  });

  it('неполное назначение схлопывается в локальное', () => {
    const ui = useUiSettingsStore();
    ui.load();

    ui.setDownloadTarget({ pluginId: 'yandex-disk', folderId: null });
    expect(ui.downloadTarget).toEqual({ pluginId: null, folderId: null });
  });

  it('битые данные в localStorage не ломают загрузку', () => {
    localStorage.setItem(UI_SETTINGS_KEY, JSON.stringify({ downloadTarget: 'bad' }));

    const ui = useUiSettingsStore();
    ui.load();

    expect(ui.downloadTarget).toEqual({ pluginId: null, folderId: null });
  });
});
