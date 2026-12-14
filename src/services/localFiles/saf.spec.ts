// src/services/localFiles/saf.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  pick,
  list,
  openWrite,
  writeChunk,
  closeWrite,
  abortWrite,
  openRead,
  readChunk,
  closeRead,
  savedDirs,
  permissionState,
} = vi.hoisted(() => ({
  pick: vi.fn(),
  list: vi.fn(),
  openWrite: vi.fn(),
  writeChunk: vi.fn(),
  closeWrite: vi.fn(),
  abortWrite: vi.fn(),
  openRead: vi.fn(),
  readChunk: vi.fn(),
  closeRead: vi.fn(),
  savedDirs: vi.fn(),
  permissionState: vi.fn(),
}));

vi.mock('./safPlugin', () => ({
  LocalFs: {
    pick,
    list,
    openWrite,
    writeChunk,
    closeWrite,
    abortWrite,
    openRead,
    readChunk,
    closeRead,
    savedDirs,
    permissionState,
  },
}));

import { safDirApi, safFileApi, toDirRef, toFileRef } from './saf';
import type { LocalDirRef, LocalFileRef } from '@/types/localRef';

const TREE = 'content://com.android.externalstorage.documents/tree/primary%3AMusic';
const dir = (): LocalDirRef => ({
  name: 'Music',
  token: { uri: TREE, documentId: 'primary:Music' },
  writable: true,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ссылки SAF', () => {
  it('токен это строки, а не нативные объекты', () => {
    const ref = toDirRef({ uri: TREE, documentId: 'primary:Music', name: 'Music' });
    expect(JSON.parse(JSON.stringify(ref))).toEqual(ref);
  });

  it('файловый адаптер опознаёт только свои ссылки', () => {
    const file: LocalFileRef = toFileRef({ uri: TREE, documentId: 'primary:Music/a.flac', name: 'a.flac' });
    expect(safFileApi.canHandle(file)).toBe(true);
    expect(safFileApi.canHandle({ name: 'a.flac', token: {} })).toBe(false);
  });
});

describe('SafDirApi', () => {
  it('pick отдаёт null при отмене выбора', async () => {
    pick.mockResolvedValue({ ref: null });
    await expect(safDirApi.pick('readwrite')).resolves.toBeNull();
    expect(pick).toHaveBeenCalledWith({ writable: true });
  });

  it('list превращает записи моста в LocalEntry', async () => {
    list.mockResolvedValue({
      entries: [
        { name: 'sub', isDirectory: true, documentId: 'primary:Music/sub' },
        { name: 'a.flac', isDirectory: false, documentId: 'primary:Music/a.flac' },
      ],
    });

    const entries = await safDirApi.list(dir());
    expect(entries.map((entry) => entry.isDirectory)).toEqual([true, false]);
  });

  it('createWriter кодирует чанки в base64 и не удаляет файл после close', async () => {
    openWrite.mockResolvedValue({ handle: 'h1', uri: TREE, documentId: 'primary:Music/a.flac', name: 'a.flac' });
    closeWrite.mockResolvedValue({ closed: true });

    const writer = await safDirApi.createWriter(dir(), 'sub/a.flac');
    await writer.write(new Uint8Array([1, 2, 3]));
    await writer.close();

    expect(writeChunk).toHaveBeenCalledWith({ handle: 'h1', data: 'AQID' });
    expect(abortWrite).not.toHaveBeenCalled();
  });

  it('abort закрывает поток и удаляет недописанный файл', async () => {
    openWrite.mockResolvedValue({ handle: 'h1', uri: TREE, documentId: 'primary:Music/a.flac', name: 'a.flac' });
    abortWrite.mockResolvedValue(undefined);

    const writer = await safDirApi.createWriter(dir(), 'a.flac');
    await writer.abort();

    expect(abortWrite).toHaveBeenCalledWith({ handle: 'h1', uri: TREE, documentId: 'primary:Music/a.flac' });
  });

  it('permissionState опирается на persistable-разрешение', async () => {
    permissionState.mockResolvedValue({ state: 'granted' });
    await expect(safDirApi.permissionState(dir())).resolves.toBe('granted');
    expect(permissionState).toHaveBeenCalledWith({ uri: TREE });
  });

  it('savedDirs отдаёт папки нативного хранилища', async () => {
    savedDirs.mockResolvedValue({ dirs: [{ uri: TREE, documentId: 'primary:Music', name: 'Music' }] });
    const dirs = await safDirApi.savedDirs();
    expect(dirs[0]?.name).toBe('Music');
  });

  /**
   * Проверка нужна DownloadSpaceService: ссылка приходит из IndexedDB как есть,
   * и чужую надо отбросить до обращения к нативу.
   */
  it('canHandleDir отличает SAF-токен от чужого', () => {
    expect(safDirApi.canHandleDir(dir())).toBe(true);
    expect(safDirApi.canHandleDir({ name: 'Music', token: {}, writable: true })).toBe(false);
    expect(safDirApi.canHandleDir({ name: 'Music', token: { uri: TREE }, writable: true })).toBe(false);
  });
});

describe('SafFileApi.read', () => {
  it('собирает файл из чанков и закрывает читатель', async () => {
    openRead.mockResolvedValue({ handle: 'r1' });
    readChunk.mockResolvedValueOnce({ data: 'aGVsbG8=' }).mockResolvedValueOnce({ data: '' });
    closeRead.mockResolvedValue(undefined);

    const file: LocalFileRef = toFileRef({ uri: TREE, documentId: 'primary:Music/a.txt', name: 'a.txt' });
    const result = await safFileApi.read(file);

    expect(result.name).toBe('a.txt');
    expect(await result.text()).toBe('hello');
    expect(closeRead).toHaveBeenCalledWith({ handle: 'r1' });
  });

  it('освобождает читатель даже при ошибке чтения', async () => {
    openRead.mockResolvedValue({ handle: 'r1' });
    readChunk.mockRejectedValue(new Error('boom'));
    closeRead.mockResolvedValue(undefined);

    const file: LocalFileRef = toFileRef({ uri: TREE, documentId: 'primary:Music/a.txt', name: 'a.txt' });
    await expect(safFileApi.read(file)).rejects.toThrow('boom');
    expect(closeRead).toHaveBeenCalled();
  });
});
