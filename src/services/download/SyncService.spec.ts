// src/services/download/SyncService.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/types/track';
import type { LocalDirRef } from '@/types/localRef';
import { newFolderId, newTrackId, newTrackSourceId } from '@/types/ids';

const h = vi.hoisted(() => ({
  getPlugins: vi.fn((): { id: string }[] => []),
  loadPlugin: vi.fn(async (_id: string): Promise<Record<string, unknown>> => ({})),
  scan: vi.fn(async (_id: string): Promise<null> => null),
  hasSpace: true,
  getPluginDir: vi.fn(async (_id: string): Promise<LocalDirRef> => ({ name: 'downloads', token: {}, writable: true })),
  getAllTracks: vi.fn((): Track[] => []),
  getTrack: vi.fn(),
  updateTrackSources: vi.fn(),
  addTracks: vi.fn(),
  getFileHandle: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  busOn: vi.fn(),
  logWarn: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('@/plugins/registry', () => ({
  getPlugins: h.getPlugins,
  loadPlugin: h.loadPlugin,
  pluginIdFromSource: (sourceId: string) => sourceId,
}));
vi.mock('@/plugins/context', () => ({ createPluginContext: () => ({}) }));
vi.mock('@/stores/library', () => ({
  createLibraryWriter: () => ({
    getAllTracks: h.getAllTracks,
    getTrack: h.getTrack,
    updateTrackSources: h.updateTrackSources,
    addTracks: h.addTracks,
  }),
}));
vi.mock('./DownloadOrchestrator', () => ({ downloadOrchestrator: { scan: h.scan } }));
vi.mock('./DownloadSpaceService', () => ({
  downloadSpaceService: {
    get hasSpace() {
      return { value: h.hasSpace };
    },
    getPluginDir: h.getPluginDir,
  },
}));
vi.mock('./getFileFromPath', () => ({ getFileHandleFromPath: h.getFileHandle }));
vi.mock('@/services/ui/ToastService', () => ({
  toastService: { info: h.info, error: h.error, success: h.success },
}));
vi.mock('@/services/events/bus', () => ({ eventBus: { on: h.busOn } }));
vi.mock('@/utils/logger', () => ({ logger: { warn: h.logWarn, error: h.logError, info: vi.fn() } }));

import { syncService } from './SyncService';

function trackStub(pluginId: string): Track {
  return {
    id: newTrackId(),
    pluginId,
    artist: 'Artist',
    title: pluginId,
    albumId: null,
    coverUrl: null,
    sources: [
      {
        id: newTrackSourceId(),
        pluginId,
        priority: 0,
        kind: 'cloud',
        remotePath: `/music/${pluginId}.mp3`,
        folderId: newFolderId(),
      },
    ],
    metadataCandidates: [],
    duplicateTrackIds: [],
    raw: null,
    hasId3Tags: false,
  };
}

describe('SyncService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.hasSpace = true;
    h.getPlugins.mockReturnValue([]);
    h.getAllTracks.mockReturnValue([]);
    h.scan.mockResolvedValue(null);
    h.getPluginDir.mockResolvedValue({ name: 'downloads', token: {}, writable: true });
    h.loadPlugin.mockResolvedValue({});
  });

  describe('scanPlugin', () => {
    it('отключённый источник не сканируется', async () => {
      h.loadPlugin.mockResolvedValue({
        canDownload: true,
        scanDownloadDir: async () => null,
        isDisconnected: () => true,
      });

      await syncService.scanPlugin('disk');

      expect(h.getPluginDir).not.toHaveBeenCalled();
      expect(h.scan).not.toHaveBeenCalled();
    });

    it('подключённый источник сканируется', async () => {
      h.loadPlugin.mockResolvedValue({
        canDownload: true,
        scanDownloadDir: async () => null,
        isDisconnected: () => false,
      });

      await syncService.scanPlugin('disk');

      expect(h.getPluginDir).toHaveBeenCalledWith('disk');
      expect(h.scan).toHaveBeenCalledWith('disk');
    });

    it('без выбранной папки скачивания — тихий выход', async () => {
      h.hasSpace = false;

      await syncService.scanPlugin('disk');

      expect(h.loadPlugin).not.toHaveBeenCalled();
      expect(h.scan).not.toHaveBeenCalled();
    });
  });

  describe('syncAll', () => {
    it('пропускает отключённые источники и синхронизирует подключённые', async () => {
      h.getPlugins.mockReturnValue([{ id: 'off' }, { id: 'on' }]);
      h.getAllTracks.mockReturnValue([trackStub('off'), trackStub('on')]);
      h.loadPlugin.mockImplementation(async (id: string) =>
        id === 'off'
          ? { canDownload: true, scanDownloadDir: async () => null, isDisconnected: () => true }
          : { canDownload: true, scanDownloadDir: async () => null, isDisconnected: () => false },
      );

      await syncService.syncAll();

      expect(h.scan).toHaveBeenCalledTimes(1);
      expect(h.scan).toHaveBeenCalledWith('on');
      expect(h.getPluginDir).toHaveBeenCalledTimes(1);
      expect(h.getPluginDir).toHaveBeenCalledWith('on');
    });

    it('без папки скачивания — тост и без сканирования', async () => {
      h.hasSpace = false;

      const reports = await syncService.syncAll();

      expect(reports).toEqual([]);
      expect(h.info).toHaveBeenCalledTimes(1);
      expect(h.scan).not.toHaveBeenCalled();
    });
  });
});
