// src/plugins/shared/useWriteOperations.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/ui/ToastService', () => ({
  toastService: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const scanFolder = vi.fn().mockResolvedValue(undefined);

const foldersMap: Record<string, { id: string; pluginId: string; urlPath: string }> = {
  f1: { id: 'f1', pluginId: 'yandex', urlPath: 'music' },
};

vi.mock('@/stores/library', () => ({
  useLibraryStore: () => ({ folders: foldersMap }),
}));

import { toastService } from '@/services/ui/ToastService';
import { useWriteOperations, type WriteOperationsService } from './useWriteOperations';

function makeService(): WriteOperationsService {
  return {
    createFolder: vi.fn().mockResolvedValue({ ok: true, path: 'music/new' }),
    removeResource: vi.fn().mockResolvedValue({ ok: true }),
    moveResource: vi.fn().mockResolvedValue({ ok: true }),
  };
}

describe('useWriteOperations', () => {
  let service: WriteOperationsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = makeService();
  });

  function setup() {
    return useWriteOperations({ pluginId: 'yandex', service, scanFolder });
  }

  it('createFolder calls service and force-scans parent', async () => {
    const ops = setup();
    const path = await ops.createFolder('music', 'new');
    expect(service.createFolder).toHaveBeenCalledWith('music', 'new');
    expect(scanFolder).toHaveBeenCalledWith('f1');
    expect(toastService.success).toHaveBeenCalled();
    expect(path).toBe('music/new');
  });

  it('createFolder returns null on error and toasts error', async () => {
    (service.createFolder as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('boom'));
    const ops = setup();
    const path = await ops.createFolder('music', 'dup');
    expect(path).toBeNull();
    expect(toastService.error).toHaveBeenCalled();
  });

  it('renameFolder uses moveResource under the hood', async () => {
    const ops = setup();
    const ok = await ops.renameFolder('music/a', 'music/b');
    expect(service.moveResource).toHaveBeenCalledWith('music/a', 'music/b');
    expect(ok).toBe(true);
  });

  it('removeResource calls service and resets isWriting', async () => {
    const ops = setup();
    const ok = await ops.removeResource('music/x');
    expect(service.removeResource).toHaveBeenCalledWith('music/x');
    expect(ok).toBe(true);
    expect(ops.isWriting.value).toBe(false);
  });

  it('guards concurrent writes via isWriting flag', async () => {
    // Первый вызов зависает, второй должен вернуть false сразу
    let releaseFirst: () => void = () => {};
    (service.removeResource as ReturnType<typeof vi.fn>).mockImplementationOnce(
      () => new Promise((resolve) => {
        releaseFirst = () => resolve({ ok: true });
      }),
    );
    const ops = setup();
    const p1 = ops.removeResource('music/y');
    const p2 = await ops.removeResource('music/z');
    expect(p2).toBe(false); // отклонён из-за блокировки
    releaseFirst();
    expect(await p1).toBe(true);
  });
});
