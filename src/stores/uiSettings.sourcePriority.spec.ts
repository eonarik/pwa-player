// src/stores/uiSettings.sourcePriority.spec.ts

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { useUiSettingsStore } from './uiSettings';

const mockPlugins: Array<{ id: string; name: string; order?: number; sourcePriority?: number }> = [];

vi.mock('@/plugins/registry', () => ({
  getPlugins: () => mockPlugins,
}));

const UI_SETTINGS_KEY = 'player:uiSettings';

describe('uiSettings: sourcePriorityOrder + sourcePriorityEnabled + autoSkipOnError', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    mockPlugins.length = 0;
  });

  it('default: только плагины с sourcePriority, по возрастанию', () => {
    mockPlugins.push({ id: 'zvuk', name: 'Zvuk', sourcePriority: 30 });
    mockPlugins.push({ id: 'local', name: 'Local', sourcePriority: 10 });
    mockPlugins.push({ id: 'radio', name: 'Radio', order: 5 });

    const ui = useUiSettingsStore();
    ui.load();

    expect(ui.sourcePriorityOrder).toEqual(['local', 'zvuk']);
    expect(ui.sourcePriorityEnabled).toEqual({});
    expect(ui.autoSkipOnError).toBe(true);
  });

  it('toggle выключает и включает источник', () => {
    mockPlugins.push({ id: 'local', name: 'Local', sourcePriority: 10 });

    const ui = useUiSettingsStore();
    ui.load();

    ui.toggleSourcePriority('local', false);
    expect(ui.isSourcePriorityEnabled('local')).toBe(false);

    ui.toggleSourcePriority('local', true);
    expect(ui.isSourcePriorityEnabled('local')).toBe(true);
    expect(ui.sourcePriorityEnabled.local).toBeUndefined();
  });

  it('persist/restore порядка, флагов и autoSkipOnError', () => {
    mockPlugins.push({ id: 'local', name: 'Local', sourcePriority: 10 });
    mockPlugins.push({ id: 'zvuk', name: 'Zvuk', sourcePriority: 30 });

    const ui1 = useUiSettingsStore();
    ui1.load();
    ui1.setSourcePriorityOrder(['zvuk', 'local']);
    ui1.toggleSourcePriority('zvuk', false);
    ui1.setAutoSkipOnError(false);
    ui1.flush();

    setActivePinia(createPinia());
    const ui2 = useUiSettingsStore();
    ui2.load();

    expect(ui2.sourcePriorityOrder).toEqual(['zvuk', 'local']);
    expect(ui2.sourcePriorityEnabled.zvuk).toBe(false);
    expect(ui2.autoSkipOnError).toBe(false);
  });

  it('сохранённый порядок дополняется новыми плагинами в конец', () => {
    mockPlugins.push({ id: 'local', name: 'Local', sourcePriority: 10 });
    mockPlugins.push({ id: 'zvuk', name: 'Zvuk', sourcePriority: 30 });
    localStorage.setItem(UI_SETTINGS_KEY, JSON.stringify({ sourcePriorityOrder: ['zvuk'] }));

    const ui = useUiSettingsStore();
    ui.load();

    expect(ui.sourcePriorityOrder).toEqual(['zvuk', 'local']);
  });
});
