// src/composables/usePluginActions.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginManifest, LibrarySource } from '@/plugins/types';
import type { PluginSnapshot } from '@/types/plugin';
import type { FolderRef } from '@/types/folder';
import { newFolderId } from '@/types/ids';

const h = vi.hoisted(() => ({
  loadPlugin: vi.fn(),
  setPluginDisconnected: vi.fn(),
  routerPush: vi.fn(),
  setLibrary: vi.fn(),
  folders: {} as Record<string, FolderRef>,
  disconnect: vi.fn(async () => undefined),
  /** Фактическое состояние флага у плагина: disconnect его снимает. */
  disconnected: false,
  connect: vi.fn(async () => undefined),
  load: vi.fn(),
  releaseCurrent: vi.fn(),
  removeTracksByPlugin: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
}));

vi.mock('vue-router', () => ({ useRouter: () => ({ push: h.routerPush }) }));
vi.mock('@/stores/library', () => ({
  useLibraryStore: () => ({ folders: h.folders }),
  createLibraryWriter: () => ({ setLibrary: h.setLibrary }),
}));
vi.mock('@/stores/player', () => ({
  usePlayerStore: () => ({
    currentTrack: null,
    queue: [],
    removeTracksByPlugin: h.removeTracksByPlugin,
  }),
}));
vi.mock('@/plugins/registry', () => ({
  loadPlugin: h.loadPlugin,
  pluginIdFromSource: (id: string) => id,
  setPluginDisconnected: h.setPluginDisconnected,
}));
vi.mock('@/plugins/context', () => ({ createPluginContext: () => ({}) }));
vi.mock('@/services/ui/ToastService', () => ({
  toastService: { error: h.toastError, success: h.toastSuccess },
}));
vi.mock('@/services/audio/AudioService', () => ({ audioService: { releaseCurrent: h.releaseCurrent } }));
vi.mock('@/utils/logger', () => ({ logger: { error: h.logError, warn: h.logWarn, info: vi.fn() } }));

import { usePluginActions, disconnectPluginById } from './usePluginActions';

function manifestStub(id = 'disk'): PluginManifest {
  return {
    id,
    name: 'Диск',
    icon: 'cloud',
    version: '1.0.0',
    enabled: true,
    canDownload: true,
    entry: async () => ({ default: {} as LibrarySource }),
  };
}

function folderStub(pluginId = 'disk'): FolderRef {
  return {
    id: newFolderId(),
    pluginId,
    name: 'Корень',
    parentId: null,
    urlPath: '',
    trackIds: [],
    scanState: 'scanned',
    scanStateUpdatedAt: 0,
  };
}

function snapshotStub(): PluginSnapshot {
  return { folders: [], tracks: [], alreadyApplied: true };
}

describe('usePluginActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.folders = {};
    h.disconnected = false;
    h.disconnect.mockImplementation(async () => {
      h.disconnected = true;
    });
    h.load.mockResolvedValue(snapshotStub());
    h.loadPlugin.mockResolvedValue({
      isDisconnected: () => h.disconnected,
      load: h.load,
      connect: h.connect,
      disconnect: h.disconnect,
    });
  });

  it('disconnectPluginById отключает плагин и помечает его в реестре', async () => {
    await disconnectPluginById('disk');

    expect(h.disconnect).toHaveBeenCalled();
    expect(h.setPluginDisconnected).toHaveBeenCalledWith('disk', true);
    expect(h.releaseCurrent).toHaveBeenCalled();
  });

  it('ошибка очистки при отключении не оставляет плагин подключённым', async () => {
    h.disconnect.mockImplementation(async () => {
      h.disconnected = true;
      throw new Error('cleanup failed');
    });

    await expect(disconnectPluginById('disk')).rejects.toThrow('cleanup failed');
    expect(h.setPluginDisconnected).toHaveBeenCalledWith('disk', true);
  });

  it('ошибка отключения без снятия флага не помечает плагин отключённым', async () => {
    h.disconnect.mockRejectedValue(new Error('boom'));

    await expect(disconnectPluginById('disk')).rejects.toThrow('boom');
    expect(h.setPluginDisconnected).not.toHaveBeenCalledWith('disk', true);
    expect(h.releaseCurrent).not.toHaveBeenCalled();
  });

  it('отключённый источник не грузится из облака при открытии', async () => {
    h.loadPlugin.mockResolvedValue({ isDisconnected: () => true });

    const { openPlugin } = usePluginActions({ onReload: async () => undefined });
    await openPlugin({ manifest: manifestStub() });

    expect(h.load).not.toHaveBeenCalled();
    expect(h.toastError).toHaveBeenCalledTimes(1);
    expect(h.routerPush).not.toHaveBeenCalled();
  });

  it('подключённый источник открывается и ведёт в корневую папку', async () => {
    h.folders = { root: folderStub() };

    const { openPlugin } = usePluginActions({ onReload: async () => undefined });
    await openPlugin({ manifest: manifestStub() });

    expect(h.load).toHaveBeenCalledTimes(1);
    expect(h.routerPush).toHaveBeenCalledWith({ name: 'folder', params: { pluginId: 'disk', path: [] } });
  });

  it('connectPlugin снимает отметку «отключён» после успешного подключения', async () => {
    h.folders = { root: folderStub() };

    const { connectPlugin } = usePluginActions({ onReload: async () => undefined });
    await connectPlugin({ manifest: manifestStub() });

    expect(h.connect).toHaveBeenCalledTimes(1);
    expect(h.setPluginDisconnected).toHaveBeenCalledWith('disk', false);
  });

  it('ошибка загрузки не роняет открытие источника и показывает тост', async () => {
    h.loadPlugin.mockRejectedValue(new Error('boom'));

    const { openPlugin, isLoading } = usePluginActions({ onReload: async () => undefined });
    await openPlugin({ manifest: manifestStub() });

    expect(h.toastError).toHaveBeenCalledWith('boom');
    expect(isLoading.value).toBeNull();
  });
});
