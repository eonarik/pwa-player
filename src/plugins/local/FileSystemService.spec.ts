// src/plugins/local/FileSystemService.spec.ts

import { afterEach, describe, expect, it, vi } from 'vitest';

import { fileSystemService } from './FileSystemService';
import { asFolderId, type FolderId } from '@/types/ids';

vi.mock('@/services/covers/findCoverInDirectory', () => ({
  findCoverInDirectory: vi.fn(async () => null),
}));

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

afterEach(() => {
  vi.restoreAllMocks();
});

describe('FileSystemService.pickAndAddFolder', () => {
  it('cancelled: пользователь закрыл диалог (handle === null)', async () => {
    vi.spyOn(fileSystemService, 'pickDirectory').mockResolvedValue(null);
    const addSpy = vi.spyOn(fileSystemService, 'addHandle');

    const outcome = await fileSystemService.pickAndAddFolder();

    expect(outcome).toEqual({ status: 'cancelled', name: null });
    expect(addSpy).not.toHaveBeenCalled();
  });

  it('added: новая папка сохранена, имя возвращено', async () => {
    const handle = fakeHandle('Music');
    vi.spyOn(fileSystemService, 'pickDirectory').mockResolvedValue(handle);
    const addSpy = vi.spyOn(fileSystemService, 'addHandle').mockResolvedValue(true);

    const outcome = await fileSystemService.pickAndAddFolder();

    expect(addSpy).toHaveBeenCalledWith(handle);
    expect(outcome).toEqual({ status: 'added', name: 'Music' });
  });

  it('duplicate: папка с таким именем уже есть, имя возвращено', async () => {
    const handle = fakeHandle('Music');
    vi.spyOn(fileSystemService, 'pickDirectory').mockResolvedValue(handle);
    vi.spyOn(fileSystemService, 'addHandle').mockResolvedValue(false);

    const outcome = await fileSystemService.pickAndAddFolder();

    expect(outcome).toEqual({ status: 'duplicate', name: 'Music' });
  });

  it('ошибка выбора пробрасывается наружу (API не поддерживается)', async () => {
    vi.spyOn(fileSystemService, 'pickDirectory').mockRejectedValue(new Error('not supported'));

    await expect(fileSystemService.pickAndAddFolder()).rejects.toThrow('not supported');
  });
});

describe('FileSystemService.collectLibrary', () => {
  it('корни с разными urlPath получают отдельные ключи в newFolderMap', async () => {
    const root1 = fakeHandle('Root1');
    const root2 = fakeHandle('Root2');

    const res1 = await fileSystemService.collectLibrary(root1, asFolderId('id-1'), {}, undefined, '');
    const res2 = await fileSystemService.collectLibrary(root2, asFolderId('id-2'), {}, undefined, 'Root2');

    expect(res1.newFolderMap).toHaveProperty('', 'id-1');
    expect(res2.newFolderMap).toHaveProperty('Root2', 'id-2');
  });

  it('folderIdMap позволяет переиспользовать id между вызовами', async () => {
    const root = fakeHandle('Root');
    const existingMap: Record<string, FolderId> = { '': asFolderId('existing-id') };

    const result = await fileSystemService.collectLibrary(root, asFolderId('new-id'), existingMap, undefined, '');

    expect(result.snapshot.folders).toHaveLength(1);
    expect(result.snapshot.folders[0]?.id).toBe('existing-id');
    expect(result.newFolderMap).toEqual({ '': 'existing-id' });
  });

  it('includeRoot: false не создаёт папку корня, дети получают переданного родителя', async () => {
    // Корень без имени (OPFS root) с child'ом Music.
    const root = fakeDir('', [fakeDir('Music')]);

    const result = await fileSystemService.collectLibrary(
      root,
      asFolderId('virtual-root'),
      { '': 'virtual-root' },
      undefined,
      '',
      asFolderId('virtual-root'),
      { includeRoot: false },
    );

    const paths = result.snapshot.folders.map((f) => f.urlPath);
    expect(paths).not.toContain('');
    expect(paths).toContain('Music');
    const music = result.snapshot.folders.find((f) => f.urlPath === 'Music');
    expect(music?.parentId).toBe('virtual-root');
    expect(result.newFolderMap['']).toBe('virtual-root');
    expect(result.newFolderMap['Music']).toBeTruthy();
  });

  it('includeRoot по умолчанию сохраняет корневую папку (обратная совместимость)', async () => {
    const root = fakeDir('Music');

    const result = await fileSystemService.collectLibrary(
      root,
      asFolderId('music-id'),
      {},
      undefined,
      'Music',
      asFolderId('virtual-root'),
    );

    expect(result.snapshot.folders.map((f) => f.urlPath)).toEqual(['Music']);
    expect(result.snapshot.folders[0]?.parentId).toBe('virtual-root');
  });
});
