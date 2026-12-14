// src/plugins/local/FileSystemService.spec.ts

import { afterEach, describe, expect, it, vi } from 'vitest';

import { fileSystemService } from './FileSystemService';
import type { LocalDirApi, LocalEntry, LocalFileApi } from '@/services/localFiles';
import type { LocalDirRef } from '@/types/localRef';
import { asFolderId } from '@/types/ids';

const h = vi.hoisted(() => ({
  dirApi: {} as Partial<LocalDirApi>,
  fileApi: {} as Partial<LocalFileApi>,
}));

vi.mock('@/services/localFiles', () => ({
  localDirs: () => h.dirApi as LocalDirApi,
  localFiles: () => h.fileApi as LocalFileApi,
}));

vi.mock('@/services/covers/findCoverInDirectory', () => ({
  findCoverInDirectory: vi.fn(async () => null),
}));

const DIR: LocalDirRef = { name: 'Music', token: {}, writable: true };

function fileEntry(name: string): LocalEntry {
  return { name, isDirectory: false, ref: { name, token: {} } };
}

function dirEntry(name: string): LocalEntry {
  return { name, isDirectory: true, dir: { name, token: {}, writable: true } };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('FileSystemService.pickAndAddFolder', () => {
  it('cancelled: пользователь закрыл диалог (dir === null)', async () => {
    const pick = vi.fn(async () => null);
    const saveDir = vi.fn(async () => true);
    Object.assign(h.dirApi, { pick, saveDir });

    const outcome = await fileSystemService.pickAndAddFolder();

    expect(outcome.status).toBe('cancelled');
    expect(outcome.name).toBeNull();
    expect(saveDir).not.toHaveBeenCalled();
  });

  it('added: новая папка сохранена, имя возвращено', async () => {
    const pick = vi.fn(async () => DIR);
    const saveDir = vi.fn(async () => true);
    Object.assign(h.dirApi, { pick, saveDir });

    const outcome = await fileSystemService.pickAndAddFolder();

    expect(saveDir).toHaveBeenCalledWith(DIR);
    expect(outcome).toEqual({ status: 'added', name: 'Music' });
  });

  it('duplicate: папка с таким именем уже есть, имя возвращено', async () => {
    const pick = vi.fn(async () => DIR);
    const saveDir = vi.fn(async () => false);
    Object.assign(h.dirApi, { pick, saveDir });

    const outcome = await fileSystemService.pickAndAddFolder();

    expect(outcome).toEqual({ status: 'duplicate', name: 'Music' });
  });

  it('ошибка выбора пробрасывается наружу (API не поддерживается)', async () => {
    Object.assign(h.dirApi, { pick: vi.fn(async () => Promise.reject(new Error('not supported'))) });

    await expect(fileSystemService.pickAndAddFolder()).rejects.toThrow('not supported');
  });
});

describe('FileSystemService.collectLibrary', () => {
  it('корни с разными urlPath получают отдельные ключи в newFolderMap', async () => {
    Object.assign(h.dirApi, { list: vi.fn(async () => []) });

    const res1 = await fileSystemService.collectLibrary(
      { name: 'Root1', token: {}, writable: true },
      asFolderId('id-1'),
      {},
      undefined,
      '',
    );
    const res2 = await fileSystemService.collectLibrary(
      { name: 'Root2', token: {}, writable: true },
      asFolderId('id-2'),
      {},
      undefined,
      'Root2',
    );

    expect(res1.newFolderMap).toHaveProperty('', 'id-1');
    expect(res2.newFolderMap).toHaveProperty('Root2', 'id-2');
  });

  it('folderIdMap позволяет переиспользовать id между вызовами', async () => {
    Object.assign(h.dirApi, { list: vi.fn(async () => []) });
    const existingMap: Record<string, string> = { '': 'existing-id' };

    const result = await fileSystemService.collectLibrary(DIR, asFolderId('new-id'), existingMap, undefined, '');

    expect(result.snapshot.folders).toHaveLength(1);
    expect(result.snapshot.folders[0]?.id).toBe('existing-id');
    expect(result.newFolderMap).toEqual({ '': 'existing-id' });
  });

  it('includeRoot: false не создаёт папку корня, дети получают переданного родителя', async () => {
    // Безымянный корень (OPFS root) с child'ом Music.
    const list = vi.fn(async (dir: LocalDirRef): Promise<LocalEntry[]> =>
      dir.name === '' ? [dirEntry('Music')] : [],
    );
    Object.assign(h.dirApi, { list });

    const result = await fileSystemService.collectLibrary(
      { name: '', token: {}, writable: true },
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
    Object.assign(h.dirApi, { list: vi.fn(async () => []) });

    const result = await fileSystemService.collectLibrary(
      DIR,
      asFolderId('music-id'),
      {},
      undefined,
      'Music',
      asFolderId('virtual-root'),
    );

    expect(result.snapshot.folders.map((f) => f.urlPath)).toEqual(['Music']);
    expect(result.snapshot.folders[0]?.parentId).toBe('virtual-root');
  });

  it('аудиофайлы корня попадают в tracks со ссылкой ref', async () => {
    const list = vi.fn(async () => [fileEntry('song.mp3')]);
    Object.assign(h.dirApi, { list });
    Object.assign(h.fileApi, { read: vi.fn(async () => new File(['x'], 'song.mp3')) });

    const result = await fileSystemService.collectLibrary(DIR, asFolderId('root'), {}, undefined, 'Music');

    expect(result.snapshot.tracks).toHaveLength(1);
    expect(result.snapshot.tracks[0]?.source.kind).toBe('local');
    expect(result.snapshot.tracks[0]?.title).toBe('song');
  });

  /**
   * Обход библиотеки упирается в латентность адаптера, поэтому чтение файлов
   * через мост здесь недопустимо: метаданные берутся из имени.
   */
  it('обход не читает содержимое аудиофайлов', async () => {
    const list = vi.fn(async () => [fileEntry('a - b.mp3')]);
    const read = vi.fn(async () => new File(['x'], 'a - b.mp3'));
    Object.assign(h.dirApi, { list });
    Object.assign(h.fileApi, { read });

    await fileSystemService.collectLibrary(DIR, asFolderId('root'), {}, undefined, 'Music');

    expect(read).not.toHaveBeenCalled();
  });

  it('каждый каталог листится один раз', async () => {
    const list = vi.fn(async (dir: LocalDirRef): Promise<LocalEntry[]> =>
      dir.name === 'Music' ? [dirEntry('Album'), fileEntry('song.mp3')] : [],
    );
    Object.assign(h.dirApi, { list });

    await fileSystemService.collectLibrary(DIR, asFolderId('root'), {}, undefined, 'Music');

    const paths = list.mock.calls.map(([dir]) => dir.name);
    expect(paths.filter((name) => name === 'Music')).toHaveLength(1);
  });
});
