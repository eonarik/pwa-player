// src/plugins/yandexDisk/folderUpload.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FolderRef } from '@/types/folder';
import { newFolderId } from '@/types/ids';
import { UploadConflictError } from '@/shared/upload';

type Choice = 'overwrite' | 'rename' | 'cancel';

const h = vi.hoisted(() => ({
  uploadFile: vi.fn(
    async (_parent: string, name: string, _file: Blob, _options?: { overwrite?: boolean }) => ({
      path: `disk:/Music/${name}`,
    }),
  ),
  resolve: vi.fn(async (_fileName: string, _folderName: string) => 'cancel' as Choice),
  beginBatch: vi.fn(),
  endBatch: vi.fn(),
  show: vi.fn(async (_options: unknown): Promise<unknown> => null),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  scan: vi.fn(async (_folderId: string) => undefined),
}));

vi.mock('./YandexDiskService', () => ({
  yandexDiskService: { uploadFile: h.uploadFile },
}));
vi.mock('@/services/download/uploadConflict', () => ({
  uploadConflictService: {
    resolve: h.resolve,
    beginBatch: h.beginBatch,
    endBatch: h.endBatch,
  },
}));
vi.mock('@/services/ui/ModalService', () => ({ modalService: { show: h.show } }));
vi.mock('@/services/ui/ToastService', () => ({
  toastService: { success: h.success, error: h.error, info: h.info },
}));
vi.mock('@/utils/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('../shared/UploadFilesModal.vue', () => ({ default: { template: '<div />' } }));

import { createUploadFilesAction, MAX_UPLOAD_BYTES } from './folderUpload';

const folder = (overrides: Partial<FolderRef> = {}): FolderRef =>
  ({
    id: newFolderId(),
    pluginId: 'yandex',
    name: 'Music',
    parentId: null,
    urlPath: 'Music',
    trackIds: [],
    files: [],
    scanState: 'scanned' as const,
    scanStateUpdatedAt: 0,
    ...overrides,
  }) as FolderRef;

const file = (name: string, size = 1024): File => ({ name, size }) as unknown as File;

function makeAction(editMode = true) {
  return createUploadFilesAction({ isEditMode: () => editMode, scanFolder: h.scan });
}

async function run(action: ReturnType<typeof makeAction>, own: FolderRef) {
  return action.run({ folder: own, showToast: vi.fn(), isEditMode: true });
}

describe('createUploadFilesAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.resolve.mockResolvedValue('cancel');
    h.show.mockResolvedValue(null);
  });

  it('показывается только для Диска и только в edit-mode', () => {
    const action = makeAction();
    expect(action.shouldShow(folder())).toBe(true);
    expect(action.shouldShow(folder({ pluginId: 'radio' }))).toBe(false);
    expect(makeAction(false).shouldShow(folder())).toBe(false);
  });

  it('без выбранных файлов ничего не загружает', async () => {
    const action = makeAction();

    await run(action, folder());

    expect(h.uploadFile).not.toHaveBeenCalled();
    expect(h.scan).not.toHaveBeenCalled();
    expect(h.beginBatch).not.toHaveBeenCalled();
  });

  it('загружает все файлы и пересканирует папку один раз', async () => {
    h.show.mockResolvedValue([file('a.mp3'), file('b.mp3')]);
    const own = folder();

    await run(makeAction(), own);

    expect(h.uploadFile.mock.calls.map((call) => call[1])).toEqual(['a.mp3', 'b.mp3']);
    expect(h.scan).toHaveBeenCalledTimes(1);
    expect(h.scan).toHaveBeenCalledWith(own.id);
    expect(h.beginBatch).toHaveBeenCalledTimes(1);
    expect(h.endBatch).toHaveBeenCalledTimes(1);
    expect(h.success).toHaveBeenCalledTimes(1);
  });

  it('ошибка одного файла не мешает следующему', async () => {
    h.show.mockResolvedValue([file('a.mp3'), file('b.mp3')]);
    h.uploadFile.mockRejectedValueOnce(new Error('boom'));

    await run(makeAction(), folder());

    expect(h.uploadFile).toHaveBeenCalledTimes(2);
    expect(h.error).toHaveBeenCalledTimes(1);
    expect(h.scan).toHaveBeenCalledTimes(1);
  });

  it('«отмена» в конфликте останавливает батч', async () => {
    h.show.mockResolvedValue([file('a.mp3'), file('b.mp3'), file('c.mp3')]);
    h.uploadFile
      .mockResolvedValueOnce({ path: 'disk:/Music/a.mp3' })
      .mockRejectedValueOnce(new UploadConflictError('b.mp3'));
    h.resolve.mockResolvedValue('cancel');

    await run(makeAction(), folder());

    expect(h.uploadFile).toHaveBeenCalledTimes(2);
    expect(h.scan).toHaveBeenCalledTimes(1);
    expect(h.info).toHaveBeenCalledTimes(1);
    expect(h.endBatch).toHaveBeenCalledTimes(1);
  });

  it('файл больше лимита не отправляется в транспорт', async () => {
    h.show.mockResolvedValue([file('big.mp3', MAX_UPLOAD_BYTES + 1)]);

    await run(makeAction(), folder());

    expect(h.uploadFile).not.toHaveBeenCalled();
    expect(h.error).toHaveBeenCalledTimes(1);
    expect(h.scan).not.toHaveBeenCalled();
  });
});
