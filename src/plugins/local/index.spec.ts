// src/plugins/local/index.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PluginContext, PluginFolderPayload } from '@/plugins/types';
import type { FolderId } from '@/types/ids';

const savePersistence = vi.fn();
const loadPersistence = vi.fn(async () => null as unknown);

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

import { fileSystemService } from './FileSystemService';
import localPlugin from './index';

const FOLDER_MAP_KEY = 'local:folderMap';
const ROOT_FOLDER_ID_KEY = 'local:rootFolderId';
const LAYOUT_VERSION_KEY = 'local:layoutVersion';

function fakeHandle(name: string): FileSystemDirectoryHandle {
  return {
    name,
    values: () => ({
      async *[Symbol.asyncIterator]() {},
    }),
  } as unknown as FileSystemDirectoryHandle;
}

function fakeDir(
  name: string,
  children: FileSystemDirectoryHandle[] = [],
): FileSystemDirectoryHandle {
  return {
    kind: 'directory',
    name,
    values: () => ({
      async *[Symbol.asyncIterator]() {
        for (const child of children) yield child;
      },
    }),
  } as unknown as FileSystemDirectoryHandle;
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

beforeEach(() => {
  savePersistence.mockReset();
  loadPersistence.mockReset();
  loadPersistence.mockResolvedValue(null);
  vi.spyOn(fileSystemService, 'getHandles').mockResolvedValue([]);
  vi.spyOn(fileSystemService, 'verifyPermission').mockResolvedValue(true);
});

describe('local plugin load: виртуальный корень', () => {
  it('несколько хендлов становятся дочерними под одним виртуальным корнем', async () => {
    vi.mocked(fileSystemService.getHandles).mockResolvedValue([fakeHandle('Music'), fakeHandle('Videos')]);

    const snapshot = await localPlugin.load(fakeContext());
    const byPath = byUrlPath(snapshot.folders);

    const virtualRoot = byPath.get('');
    expect(virtualRoot).toBeDefined();
    expect(virtualRoot?.parentId).toBeNull();
    expect(virtualRoot?.name).toBe('Локальная папка');
    expect(virtualRoot?.scanState).toBe('scanned');

    // Каждый хендл - дочерний под виртуальным корнем, urlPath = имя хендла
    expect(byPath.get('Music')?.parentId).toBe(virtualRoot?.id);
    expect(byPath.get('Videos')?.parentId).toBe(virtualRoot?.id);

    // Ровно один корень с parentId === null
    expect(snapshot.folders.filter((f) => f.parentId === null)).toHaveLength(1);
  });

  it('виртуальный корень переиспользует сохранённый rootFolderId', async () => {
    vi.mocked(fileSystemService.getHandles).mockResolvedValue([fakeHandle('Music')]);

    const snapshot = await localPlugin.load(fakeContext({ [ROOT_FOLDER_ID_KEY]: 'saved-root' }));
    const byPath = byUrlPath(snapshot.folders);

    expect(byPath.get('')?.id).toBe('saved-root');
    expect(byPath.get('Music')?.parentId).toBe('saved-root');

    const saved = savePersistence.mock.calls[0]?.[0] as { rootFolderId: string };
    expect(saved.rootFolderId).toBe('saved-root');
  });

  it('folderMap содержит корень по "" и каждый хендл по имени', async () => {
    vi.mocked(fileSystemService.getHandles).mockResolvedValue([fakeHandle('Music')]);
    const context = fakeContext({ [ROOT_FOLDER_ID_KEY]: 'saved-root' });

    await localPlugin.load(context);

    const saved = savePersistence.mock.calls[0]?.[0] as { folderMap: Record<string, string> };
    expect(saved.folderMap['']).toBe('saved-root');
    expect(saved.folderMap['Music']).toBeTruthy();
    expect(await context.storage.get<Record<string, string>>(FOLDER_MAP_KEY)).toEqual(saved.folderMap);
  });

  it('без хендлов возвращает пустой снапшот и ничего не сохраняет', async () => {
    const snapshot = await localPlugin.load(fakeContext());

    expect(snapshot).toEqual({ folders: [], tracks: [] });
    expect(savePersistence).not.toHaveBeenCalled();
  });

  it('хендл без разрешения не попадает в библиотеку, корень остаётся', async () => {
    vi.mocked(fileSystemService.getHandles).mockResolvedValue([fakeHandle('Music'), fakeHandle('Secret')]);
    vi.mocked(fileSystemService.verifyPermission).mockImplementation(async (handle) => handle.name !== 'Secret');

    const snapshot = await localPlugin.load(fakeContext());
    const byPath = byUrlPath(snapshot.folders);

    expect(byPath.has('Secret')).toBe(false);
    expect(byPath.has('Music')).toBe(true);
    expect(byPath.get('')).toBeDefined();
  });

  it('безымянный хендл раскрывает содержимое в виртуальный корень без дубля', async () => {
    // OPFS root: name === '', папки Music и Artist A лежат прямо в нём.
    vi.mocked(fileSystemService.getHandles).mockResolvedValue([
      fakeDir('', [fakeDir('Music'), fakeDir('Artist A')]),
    ]);

    const snapshot = await localPlugin.load(fakeContext());
    const byPath = byUrlPath(snapshot.folders);

    const virtualRoot = byPath.get('');
    expect(virtualRoot?.name).toBe('Локальная папка');
    // Корень не ссылается сам на себя и не перезаписан дублем хендла.
    expect(virtualRoot?.parentId).toBeNull();
    expect(byPath.get('Music')?.parentId).toBe(virtualRoot?.id);
    expect(byPath.get('Artist A')?.parentId).toBe(virtualRoot?.id);
    expect(snapshot.folders.filter((f) => f.parentId === null)).toHaveLength(1);
    expect(snapshot.folders.filter((f) => f.id === virtualRoot?.id)).toHaveLength(1);
  });
});

describe('local plugin load: миграция раскладки', () => {
  it('старый folderMap мигрирует под виртуальный корень сохраняя id', async () => {
    vi.mocked(fileSystemService.getHandles).mockResolvedValue([
      fakeHandle('Music'),
      fakeHandle('Videos'),
    ]);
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
    vi.mocked(fileSystemService.getHandles).mockResolvedValue([fakeHandle('Music')]);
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
    vi.mocked(fileSystemService.getHandles).mockResolvedValue([fakeHandle('Music')]);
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
