// src/plugins/yandexDisk/extension.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FolderRef } from '@/types/folder';
import { newFolderId } from '@/types/ids';
import type { Track } from '@/types/track';

// --- mocks -------------------------------------------------------------------

const foldersMap: Record<string, FolderRef> = {};
const storeStub = { folders: foldersMap };

vi.mock('@/stores/library', () => ({
  useLibraryStore: () => storeStub,
}));

vi.mock('@/services/ui/ToastService', () => ({
  toastService: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('@/services/ui/ModalService', () => ({
  modalService: {
    show: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('./YandexDiskService', () => ({
  yandexDiskService: {
    createFolder: vi.fn().mockResolvedValue({ ok: true, path: 'music/sub' }),
    moveResource: vi.fn().mockResolvedValue({ ok: true }),
    removeResource: vi.fn().mockResolvedValue({ ok: true }),
    uploadFile: vi.fn().mockResolvedValue({ path: 'disk:/music/song.mp3' }),
  },
}));

vi.mock('@/plugins/registry', () => ({
  loadPlugin: vi.fn().mockResolvedValue({ scanFolder: vi.fn() }),
}));

vi.mock('@/plugins/context', () => ({
  createPluginContext: vi.fn(),
}));

vi.mock('@/utils/logger', () => ({
  logger: {
    error: vi.fn(),
  },
}));

vi.mock('../shared/CreateFolderModal.vue', () => ({
  default: { template: '<div />' },
}));

vi.mock('../shared/FolderMovePicker.vue', () => ({
  default: { template: '<div />' },
}));

const diskFolder = (overrides: Partial<FolderRef> = {}): FolderRef => ({
  id: newFolderId(),
  pluginId: 'yandex',
  name: 'Music',
  parentId: null,
  urlPath: 'music',
  trackIds: [],
  files: [],
  scanState: 'scanned' as const,
  scanStateUpdatedAt: 0,
  ...overrides,
});

const trackStub = (): Track => {
  return {
    id: 't1',
    pluginId: 'yandex',
    sources: [{
      id: 's1',
      kind: 'cloud',
      pluginId: 'yandex',
      remotePath: 'music/song.mp3',
      folderId: '',
      priority: 0,
    }],
  } as unknown as Track;
};

const showToastMock = vi.fn();

async function loadExt(editMode: boolean) {
  vi.resetModules();
  const ext = (await import('./extension')).default;
  if (editMode) {
    const toggle = ext.folderActions?.find((a) => a.id === 'disk-edit-mode');
    toggle?.onToggle?.(true);
  }
  return ext;
}

describe('yandexDisk extension', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(foldersMap).forEach((k) => delete foldersMap[k]);
    foldersMap['f1'] = diskFolder();
  });

  it('edit-mode toggle shows for disk folders only', async () => {
    const ext = await loadExt(false);
    const toggle = ext.folderActions?.find((a) => a.id === 'disk-edit-mode');
    expect(toggle).toBeDefined();
    expect(toggle!.shouldShow({ pluginId: 'yandex' } as any)).toBe(true);
    expect(toggle!.shouldShow({ pluginId: 'radio' } as any)).toBe(false);
  });

  it('create/rename/delete/move hidden when editMode off', async () => {
    const ext = await loadExt(false);
    const folder = foldersMap['f1']!;
    expect(ext.folderActions?.find((a) => a.id === 'disk-create-folder')!.shouldShow(folder)).toBe(false);
    expect(ext.folderActions?.find((a) => a.id === 'disk-rename-folder')!.shouldShow(folder)).toBe(false);
  });

  it('create action visible when editMode on', async () => {
    const ext = await loadExt(true);
    const folder = foldersMap['f1']!;
    expect(ext.folderActions?.find((a) => a.id === 'disk-create-folder')!.shouldShow(folder)).toBe(true);
  });

  it('createSubfolderAction runs without throwing on modal cancel', async () => {
    const ext = await loadExt(true);
    const create = ext.folderActions?.find((a) => a.id === 'disk-create-folder');
    expect(create).toBeDefined();
    await create!.run({ folder: foldersMap['f1']!, showToast: showToastMock, isEditMode: true });
  });

  it('upload action registered and gated by editMode', async () => {
    localStorage.removeItem('yandex:editMode');
    const off = await loadExt(false);
    expect(off.folderActions?.find((a) => a.id === 'disk-upload-files')!.shouldShow(foldersMap['f1']!)).toBe(false);

    const on = await loadExt(true);
    const upload = on.folderActions?.find((a) => a.id === 'disk-upload-files');
    expect(upload).toBeDefined();
    expect(upload!.shouldShow(foldersMap['f1']!)).toBe(true);
    expect(upload!.shouldShow({ ...foldersMap['f1']!, pluginId: 'radio' })).toBe(false);
  });

  it('deleteTrackAction runs for cloud track', async () => {
    const ext = await loadExt(true);
    const del = ext.trackActions?.find((a) => a.id === 'disk-delete-file');
    expect(del).toBeDefined();
    expect(del!.shouldShow(trackStub())).toBe(true);
    await del!.run({ track: trackStub(), showToast: showToastMock });
  });

  it('deleteTrackAction hidden for track without cloud source', async () => {
    const ext = await loadExt(true);
    const del = ext.trackActions?.find((a) => a.id === 'disk-delete-file');
    const localTrack = { ...trackStub(), sources: [] } as unknown as Track;
    expect(del!.shouldShow(localTrack)).toBe(false);
  });

  it('moveTrackAction runs for cloud track', async () => {
    const ext = await loadExt(true);
    const mv = ext.trackActions?.find((a) => a.id === 'disk-move-file');
    expect(mv).toBeDefined();
    expect(mv!.shouldShow(trackStub())).toBe(true);
    await mv!.run({ track: trackStub(), showToast: showToastMock });
  });

  describe('moveFolderAction.shouldShow (блокировка, если некуда перемещать)', () => {
    async function getMoveAction() {
      const ext = await loadExt(true);
      const move = ext.folderActions?.find((a) => a.id === 'disk-move-folder');
      if (!move) throw new Error('disk-move-folder action not found');
      return move;
    }

    it('скрыта для папки в корне (нет parentId)', async () => {
      const move = await getMoveAction();
      expect(move.shouldShow(foldersMap['f1']!)).toBe(false);
    });

    it('показана, когда есть доступная цель', async () => {
      const parent = diskFolder({ name: 'Music', parentId: null, urlPath: 'music' });
      const target = diskFolder({ name: 'Other', parentId: null, urlPath: 'other' });
      const child = diskFolder({ name: 'Album', parentId: parent.id, urlPath: 'music/album' });
      foldersMap[parent.id] = parent;
      foldersMap[target.id] = target;
      foldersMap[child.id] = child;

      const move = await getMoveAction();
      expect(move.shouldShow(child)).toBe(true);
    });

    it('скрыта, когда единственный кандидат — текущий родитель', async () => {
      Object.keys(foldersMap).forEach((k) => delete foldersMap[k]);
      const parent = diskFolder({ name: 'Music', parentId: null, urlPath: 'music' });
      const child = diskFolder({ name: 'Album', parentId: parent.id, urlPath: 'music/album' });
      foldersMap[parent.id] = parent;
      foldersMap[child.id] = child;

      const move = await getMoveAction();
      expect(move.shouldShow(child)).toBe(false);
    });

    it('скрыта, когда все кандидаты — потомки перемещаемой папки', async () => {
      Object.keys(foldersMap).forEach((k) => delete foldersMap[k]);
      const parent = diskFolder({ name: 'Music', parentId: null, urlPath: 'music' });
      const target = diskFolder({ name: 'Move', parentId: parent.id, urlPath: 'music/move' });
      const inner = diskFolder({ name: 'Inner', parentId: target.id, urlPath: 'music/move/inner' });
      foldersMap[parent.id] = parent;
      foldersMap[target.id] = target;
      foldersMap[inner.id] = inner;

      const move = await getMoveAction();
      expect(move.shouldShow(target)).toBe(false);
    });
  });
});
