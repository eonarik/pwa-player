// src/plugins/local/settings.spec.ts

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginSettingsSchema } from '@/plugins/settingsTypes';

const h = vi.hoisted(() => ({
  pickAndAddFolder: vi.fn(),
  getDirs: vi.fn(async () => [] as { name: string }[]),
  forgetDir: vi.fn(async (_name: string) => undefined),
  permissionState: vi.fn(async () => 'granted'),
  pluginLoad: vi.fn(async () => ({ folders: [], tracks: [] })),
  loadPlugin: vi.fn(),
  setPluginDisconnected: vi.fn(),
  removeBySource: vi.fn(async () => undefined),
  setLibrary: vi.fn(async () => undefined),
  toastSuccess: vi.fn(),
  toastInfo: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('./FileSystemService', () => ({
  fileSystemService: {
    pickAndAddFolder: h.pickAndAddFolder,
    getDirs: h.getDirs,
    forgetDir: h.forgetDir,
  },
}));

vi.mock('@/services/localFiles', () => ({
  localDirs: () => ({ permissionState: h.permissionState }),
}));

vi.mock('@/stores/library', () => ({
  createLibraryWriter: () => ({ removeBySource: h.removeBySource, setLibrary: h.setLibrary }),
}));

vi.mock('@/services/ui/ToastService', () => ({
  toastService: { success: h.toastSuccess, info: h.toastInfo, error: h.toastError },
}));

vi.mock('@/plugins/registry', () => ({
  loadPlugin: h.loadPlugin,
  setPluginDisconnected: h.setPluginDisconnected,
}));

vi.mock('@/plugins/context', () => ({ createPluginContext: () => ({}) }));

import { isLocalConnected, setLocalConnected } from './connection';
import { getLocalSettingsSchema, runLocalSettingsAction } from './settings';

function fieldIds(schema: PluginSettingsSchema): string[] {
  return schema.sections.flatMap((section) => section.fields.map((field) => field.id));
}

describe('local settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    h.getDirs.mockResolvedValue([]);
    h.pickAndAddFolder.mockResolvedValue({ status: 'added', name: 'Music' });
    h.loadPlugin.mockResolvedValue({
      load: h.pluginLoad,
      isDisconnected: () => !isLocalConnected(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('добавление папки помечает источник подключённым и сообщает реестру', async () => {
    await runLocalSettingsAction('add-folder');

    expect(isLocalConnected()).toBe(true);
    expect(h.setPluginDisconnected).toHaveBeenCalledWith('local', false);
  });

  it('отмена выбора папки не меняет флаг подключения', async () => {
    h.pickAndAddFolder.mockResolvedValue({ status: 'cancelled' });

    await runLocalSettingsAction('add-folder');

    expect(isLocalConnected()).toBe(false);
    expect(h.setPluginDisconnected).not.toHaveBeenCalled();
  });

  it('удаление последней папки отключает источник', async () => {
    setLocalConnected(true);
    h.getDirs.mockResolvedValue([]);

    await runLocalSettingsAction('remove-folder', { name: 'Music' });

    expect(isLocalConnected()).toBe(false);
    expect(h.setPluginDisconnected).toHaveBeenCalledWith('local', true);
  });

  it('удаление одной из нескольких папок оставляет источник подключённым', async () => {
    setLocalConnected(true);
    h.getDirs.mockResolvedValue([{ name: 'Films' }]);

    await runLocalSettingsAction('remove-folder', { name: 'Music' });

    expect(isLocalConnected()).toBe(true);
    expect(h.setPluginDisconnected).toHaveBeenCalledWith('local', false);
  });

  it('действие отключения доступно только у подключённого источника', async () => {
    const disconnected = fieldIds(await getLocalSettingsSchema());
    expect(disconnected).not.toContain('disconnect');

    setLocalConnected(true);
    const connected = fieldIds(await getLocalSettingsSchema());
    expect(connected).toContain('disconnect');
  });
});
