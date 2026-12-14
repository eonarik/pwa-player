// src/services/download/DownloadSpaceService.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { get, del, canHandleDir, permissionState } = vi.hoisted(() => ({
  get: vi.fn(),
  del: vi.fn(),
  canHandleDir: vi.fn(),
  permissionState: vi.fn(async () => 'granted'),
}));

vi.mock('idb-keyval', () => ({ get, set: vi.fn(), del }));
vi.mock('@/services/localFiles', () => ({
  localDirs: () => ({ canHandleDir, permissionState }),
}));
vi.mock('@/services/events/bus', () => ({ eventBus: { emit: vi.fn(), on: vi.fn() } }));

import { downloadSpaceService } from './DownloadSpaceService';

const safDir = { name: 'Music', token: { uri: 'tree', documentId: 'primary:Music' }, writable: true };
const fsaDir = { name: 'Old', token: {}, writable: true };

beforeEach(() => {
  vi.clearAllMocks();
  canHandleDir.mockReturnValue(true);
  permissionState.mockResolvedValue('granted');
});

describe('DownloadSpaceService.load', () => {
  it('принимает ссылку активного адаптера', async () => {
    get.mockResolvedValue(safDir);

    await downloadSpaceService.load();

    expect(downloadSpaceService.hasSpace.value).toBe(true);
    expect(downloadSpaceService.spaceName.value).toBe('Music');
    expect(del).not.toHaveBeenCalled();
  });

  it('отбрасывает ссылку чужого адаптера и чистит персистенс', async () => {
    canHandleDir.mockReturnValue(false);
    get.mockResolvedValue(fsaDir);

    await downloadSpaceService.load();

    expect(downloadSpaceService.hasSpace.value).toBe(false);
    expect(downloadSpaceService.getSpace()).toBeNull();
    expect(del).toHaveBeenCalled();
  });

  it('не помечает пространство при отсутствии ссылки', async () => {
    get.mockResolvedValue(undefined);

    await downloadSpaceService.load();

    expect(downloadSpaceService.hasSpace.value).toBe(false);
  });

  it('нуждается в правах, если доступ не granted', async () => {
    permissionState.mockResolvedValue('denied');
    get.mockResolvedValue(safDir);

    await downloadSpaceService.load();

    expect(downloadSpaceService.needsPermission.value).toBe(true);
  });
});