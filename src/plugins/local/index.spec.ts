// src/plugins/local/index.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PluginContext, PluginFolderPayload } from '@/plugins/types';
import type { FolderId } from '@/types/ids';
import type { LocalEntry } from '@/services/localFiles';
import type { LocalDirRef } from '@/types/localRef';

const savePersistence = vi.fn();
const loadPersistence = vi.fn(async () => null as unknown);
const dirApi = vi.hoisted(() => ({
  getDirs: vi.fn(async (): Promise<LocalDirRef[]> => []),
  verifyPermission: vi.fn(async (_dir: LocalDirRef) => true),
  collectLibrary: vi.fn(
    async (
      root: LocalDirRef,
      rootFolderId: FolderId,
      folderMap: Record<string, string>,
      _onProgress?: unknown,
      rootPath = '',
      parentFolderId: FolderId | null = null,
      opts?: { includeRoot?: boolean },
    ): Promise<{
      snapshot: { folders: PluginFolderPayload[]; tracks: [] };
      newFolderMap: Record<string, string>;
    }> => {
      const newFolderMap = { ...folderMap, [rootPath]: rootFolderId };
      const folders: PluginFolderPayload[] =
        opts?.includeRoot === false
          ? []
          : [{ id: rootFolderId, parentId: parentFolderId, name: root.name, urlPath: rootPath, scanState: 'scanned' }];
      return { snapshot: { folders, tracks: [] }, newFolderMap };
    },
  ),
}));

vi.mock('./FileSystemService', () => ({ fileSystemService: dirApi }));

vi.mock('@/services/localFiles', () => ({
  localDirs: () => ({ list: vi.fn(async (): Promise<LocalEntry[]> => []) }),
  localFiles: () => ({ read: vi.fn() }),
}));

vi.mock('@/services/covers/findCoverInDirectory', () => ({
  findCoverInDirectory: vi.fn(async () => null),
}));

vi.mock('./persistence', () => ({
  localPersistenceService: {
    load: () => loadPersistence(),
    save: (state: unknown) => savePersistence(state),
    clear: vi.fn(async () => undefined),
  },
}));

import localPlugin from './index';

const FOLDER_MAP_KEY = 'local:folderMap';
const ROOT_FOLDER_ID_KEY = 'local:rootFolderId';
const LAYOUT_VERSION_KEY = 'local:layoutVersion';

function fakeDir(name: string): LocalDirRef {
  return { name, token: {}, writable: true };
}

function fakeContext(initial: Record<string, unknown> = {}): PluginContext {
  const data = new Map<string, unknown>(Object.entries(initial));
  return {
    writer: {},
    showModal: vi.fn(),
    showToast: vi.fn(),
    getDownloadDir: vi.fn(async () => null),
    storage: {
      get: vi.fn(async (key: string) => data.get(key)),
      set: vi.fn(async (key: string, value: unknown) => {
        data.set(key, value);
      }),
      del: vi.fn(async (key: string) => {
        data.delete(key);
      }),
      clear: vi.fn(async () => {
        data.clear();
      }),
    },
  } as unknown as PluginContext;
}

function byUrlPath(folders: PluginFolderPayload[]): Map<string, PluginFolderPayload> {
  return new Map(folders.map((f) => [f.urlPath, f]));
}

function stubDirs(dirs: LocalDirRef[]): void {
  dirApi.getDirs.mockResolvedValue(dirs);
}

beforeEach(() => {
  savePersistence.mockReset();
  loadPersistence.mockReset();
  loadPersistence.mockResolvedValue(null);
  dirApi.getDirs.mockReset();
  dirApi.verifyPermission.mockReset();
  stubDirs([]);
  dirApi.verifyPermission.mockResolvedValue(true);
});

describe('local plugin load: виртуальный корень', () => {
  it('несколько папок становятся дочерними под одним виртуальным корнем', async () => {
    stubDirs([fakeDir('Music'), fakeDir('Videos')]);

    const snapshot = await localPlugin.load(fakeContext());
    const byPath = byUrlPath(snapshot.folders);

    const virtualRoot = byPath.get('');
    expect(virtualRoot).toBeDefined();
    expect(virtualRoot?.parentId).toBeNull();
    expect(virtualRoot?.name).toBe('Локальная папка');
    expect(virtualRoot?.scanState).toBe('scanned');

    // Каждая папка - дочерний под виртуальным корнем, urlPath = имя папки
    expect(byPath.get('Music')?.parentId).toBe(virtualRoot?.id);
    expect(byPath.get('Videos')?.parentId).toBe(virtualRoot?.id);

    // Ровно один корень с parentId === null
    expect(snapshot.folders.filter((f) => f.parentId === null)).toHaveLength(1);
  });

  it('виртуальный корень переиспользует сохранённый rootFolderId', async () => {
    stubDirs([fakeDir('Music')]);

    const snapshot = await localPlugin.load(fakeContext({ [ROOT_FOLDER_ID_KEY]: 'saved-root' }));
    const byPath = byUrlPath(snapshot.folders);

    expect(byPath.get('')?.id).toBe('saved-root');
    expect(byPath.get('Music')?.parentId).toBe('saved-root');

    const saved = savePersistence.mock.calls[0]?.[0] as { rootFolderId: string };
    expect(saved.rootFolderId).toBe('saved-root');
  });

  it('folderMap содержит корень по "" и каждую папку по имени', async () => {
    stubDirs([fakeDir('Music')]);
    const context = fakeContext({ [ROOT_FOLDER_ID_KEY]: 'saved-root' });

    await localPlugin.load(context);

    const saved = savePersistence.mock.calls[0]?.[0] as { folderMap: Record<string, string> };
    expect(saved.folderMap['']).toBe('saved-root');
    expect(saved.folderMap['Music']).toBeTruthy();
    expect(await context.storage.get<Record<string, string>>(FOLDER_MAP_KEY)).toEqual(saved.folderMap);
  });

  it('без папок возвращает пустой снапшот и ничего не сохраняет', async () => {
    const snapshot = await localPlugin.load(fakeContext());

    expect(snapshot).toEqual({ folders: [], tracks: [] });
    expect(savePersistence).not.toHaveBeenCalled();
  });

  it('папка без разрешения не попадает в библиотеку, корень остаётся', async () => {
    stubDirs([fakeDir('Music'), fakeDir('Secret')]);
    dirApi.verifyPermission.mockImplementation(async (dir) => dir.name !== 'Secret');

    const snapshot = await localPlugin.load(fakeContext());
    const byPath = byUrlPath(snapshot.folders);

    expect(byPath.has('Secret')).toBe(false);
    expect(byPath.has('Music')).toBe(true);
    expect(byPath.get('')).toBeDefined();
  });

  it('безымянная папка раскрывает содержимое в виртуальный корень без дубля', async () => {
    // OPFS root: name === '', папки Music и Artist A лежат прямо в нём.
    stubDirs([fakeDir('')]);

    const snapshot = await localPlugin.load(fakeContext());
    const byPath = byUrlPath(snapshot.folders);

    const virtualRoot = byPath.get('');
    expect(virtualRoot?.name).toBe('Локальная папка');
    // Корень не ссылается сам на себя и не перезаписан дублем папки.
    expect(virtualRoot?.parentId).toBeNull();
    expect(snapshot.folders.filter((f) => f.parentId === null)).toHaveLength(1);
    expect(snapshot.folders.filter((f) => f.id === virtualRoot?.id)).toHaveLength(1);
  });
});

describe('local plugin load: миграция раскладки', () => {
  it('старый folderMap мигрирует под виртуальный корень сохраняя id', async () => {
    stubDirs([fakeDir('Music'), fakeDir('Videos')]);
    loadPersistence.mockResolvedValue({
      folders: [
        { id: 'root1', parentId: null, name: 'Music', urlPath: '', pluginId: 'local', trackIds: [] },
        { id: 'rock1', parentId: 'root1', name: 'Rock', urlPath: 'Rock', pluginId: 'local', trackIds: [] },
      ],
      tracks: [],
    });
    const context = fakeContext({
      [FOLDER_MAP_KEY]: { '': 'root1', Rock: 'rock1', Videos: 'vid1' },
      [ROOT_FOLDER_ID_KEY]: 'root1',
    });

    const snapshot = await localPlugin.load(context);
    const byPath = byUrlPath(snapshot.folders);

    expect(byPath.get('')?.id).not.toBe('root1');
    expect(byPath.get('Music')?.id).toBe('root1');
    expect(byPath.get('Videos')?.id).toBe('vid1');
    expect(snapshot.folders.filter((f) => f.parentId === null)).toHaveLength(1);
    expect(await context.storage.get(LAYOUT_VERSION_KEY)).toBe(2);

    const saved = savePersistence.mock.calls[0]?.[0] as { folderMap: Record<string, string> };
    expect(saved.folderMap['Music/Rock']).toBe('rock1');
  });

  it('не создаёт новый корень если раскладка уже с виртуальным корнем', async () => {
    stubDirs([fakeDir('Music')]);
    loadPersistence.mockResolvedValue({
      folders: [
        {
          id: 'virtual-1',
          parentId: null,
          name: 'Локальная папка',
          urlPath: '',
          pluginId: 'local',
          trackIds: [],
        },
      ],
      tracks: [],
    });
    const context = fakeContext({
      [FOLDER_MAP_KEY]: { '': 'virtual-1', Music: 'music-1' },
      [ROOT_FOLDER_ID_KEY]: 'virtual-1',
    });

    const snapshot = await localPlugin.load(context);
    const byPath = byUrlPath(snapshot.folders);

    expect(byPath.get('')?.id).toBe('virtual-1');
    expect(byPath.get('Music')?.id).toBe('music-1');
  });

  it('повторная загрузка не меняет id виртуального корня', async () => {
    stubDirs([fakeDir('Music')]);
    const context = fakeContext();

    const first = byUrlPath((await localPlugin.load(context)).folders);
    const second = byUrlPath((await localPlugin.load(context)).folders);

    expect(second.get('')?.id).toBe(first.get('')?.id);
    expect(second.get('Music')?.id).toBe(first.get('Music')?.id);
  });
});

describe('local plugin restoreFromCache: связи виртуального корня', () => {
  it('восстанавливает parentId/urlPath из персистентных папок', async () => {
    loadPersistence.mockResolvedValue({
      folders: [
        {
          id: 'root' as FolderId,
          parentId: null,
          name: 'Локальная папка',
          urlPath: '',
          pluginId: 'local',
          trackIds: [],
        },
        {
          id: 'music' as FolderId,
          parentId: 'root' as FolderId,
          name: 'Music',
          urlPath: 'Music',
          pluginId: 'local',
          trackIds: [],
        },
      ],
      tracks: [],
      folderMap: { '': 'root', Music: 'music' },
      rootFolderId: 'root',
      rootFolderName: 'Локальная папка',
      savedAt: Date.now(),
    });

    const snapshot = await localPlugin.restoreFromCache(fakeContext());
    const byPath = byUrlPath(snapshot?.folders ?? []);

    expect(byPath.get('')?.parentId).toBeNull();
    expect(byPath.get('Music')?.parentId).toBe('root');
  });
});
