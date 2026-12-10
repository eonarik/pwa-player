// src/services/download/target.spec.ts

import { describe, expect, it, vi } from 'vitest';
import { newFolderId } from '@/types/ids';
import type { FolderRef } from '@/types/folder';
import { resolveDownloadTarget } from './target';

const h = vi.hoisted(() => ({
  downloadTarget: { pluginId: null as string | null, folderId: null as string | null },
  getFolder: vi.fn((_id: string) => null as FolderRef | null),
  loadPlugin: vi.fn(async (_id: string): Promise<unknown> => ({})),
}));

vi.mock('@/stores/uiSettings', () => ({
  useUiSettingsStore: () => ({ downloadTarget: h.downloadTarget }),
}));
vi.mock('@/stores/library', () => ({
  useLibraryStore: () => ({ getFolder: h.getFolder }),
}));
vi.mock('@/plugins/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/plugins/registry')>();
  return { ...actual, loadPlugin: h.loadPlugin };
});

describe('resolveDownloadTarget', () => {
  it('при pluginId=null возвращает local', async () => {
    h.downloadTarget = { pluginId: null, folderId: null };
    const result = await resolveDownloadTarget();
    expect(result).toEqual({ target: { kind: 'local' } });
  });

  it('при folderId=null возвращает local', async () => {
    h.downloadTarget = { pluginId: 'yandex-disk', folderId: null };
    const result = await resolveDownloadTarget();
    expect(result).toEqual({ target: { kind: 'local' } });
  });

  it('при folderId=invalid (не-uuid) откатывает на local', async () => {
    h.downloadTarget = { pluginId: 'yandex-disk', folderId: 'bad' };
    const result = await resolveDownloadTarget();
    expect(result).toEqual({ target: { kind: 'local' }, fallbackReason: 'no-folder' });
  });

  it('при отсутствии папки откатывает на local', async () => {
    const folderId = newFolderId();
    h.downloadTarget = { pluginId: 'yandex-disk', folderId };
    h.getFolder.mockReturnValue(null);

    const result = await resolveDownloadTarget();
    expect(result).toEqual({ target: { kind: 'local' }, fallbackReason: 'no-folder' });
  });

  it('при папке от другого плагина откатывает на local', async () => {
    const folderId = newFolderId();
    h.downloadTarget = { pluginId: 'yandex-disk', folderId };
    h.getFolder.mockReturnValue({ id: folderId, pluginId: 'zvuk', name: 'Folder', urlPath: '/f' } as FolderRef);

    const result = await resolveDownloadTarget();
    expect(result).toEqual({ target: { kind: 'local' }, fallbackReason: 'no-folder' });
  });

  it('при плагине без uploadFile откатывает на local', async () => {
    const folderId = newFolderId();
    h.downloadTarget = { pluginId: 'zvuk', folderId };
    h.getFolder.mockReturnValue({ id: folderId, pluginId: 'zvuk', name: 'F', urlPath: '/f' } as FolderRef);

    const result = await resolveDownloadTarget();
    expect(result).toEqual({ target: { kind: 'local' }, fallbackReason: 'no-upload' });
  });

  it('возвращает cloud при наличии папки и uploadFile', async () => {
    const folderId = newFolderId();
    h.downloadTarget = { pluginId: 'yandex-disk', folderId };
    h.getFolder.mockReturnValue({ id: folderId, pluginId: 'yandex-disk', name: 'Music', urlPath: '/music' } as FolderRef);
    h.loadPlugin.mockResolvedValue({ uploadFile: vi.fn() });

    const result = await resolveDownloadTarget();
    expect(result).toMatchObject({
      target: { kind: 'cloud', pluginId: 'yandex-disk', folderId, folderName: 'Music' },
    });
    expect(result.fallbackReason).toBeUndefined();
  });
});
