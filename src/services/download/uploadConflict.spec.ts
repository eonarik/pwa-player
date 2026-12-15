// src/services/download/uploadConflict.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import type { UploadConflictChoice, UploadConflictResult } from './uploadConflict';

const h = vi.hoisted(() => ({
  show: vi.fn(async (_options: unknown): Promise<unknown> => null),
  confirm: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock('@/services/ui/ModalService', () => ({
  modalService: { show: h.show, confirm: h.confirm, cancel: h.cancel },
}));

const { uploadConflictService } = await import('./uploadConflict');

function answer(choice: UploadConflictChoice, applyToAll = false): void {
  const result: UploadConflictResult = { choice, applyToAll };
  h.show.mockResolvedValueOnce(result);
}

/** Опции, с которыми сервис открыл последнюю модалку. */
function lastModalOptions(): { component?: Component; props?: Record<string, unknown> } {
  const calls = h.show.mock.calls;
  return (calls[calls.length - 1]?.[0] ?? {}) as { component?: Component; props?: Record<string, unknown> };
}

describe('uploadConflictService', () => {
  beforeEach(() => {
    uploadConflictService.endBatch();
    h.show.mockReset();
    h.confirm.mockReset();
    h.cancel.mockReset();
  });

  it('возвращает выбор пользователя', async () => {
    answer('overwrite');

    await expect(uploadConflictService.resolve('song.mp3', 'Music')).resolves.toBe('overwrite');
  });

  it('закрытая модалка считается отменой', async () => {
    h.show.mockRejectedValueOnce(new Error('closed'));

    await expect(uploadConflictService.resolve('song.mp3', 'Music')).resolves.toBe('cancel');
  });

  it('«применить ко всем» запоминается на время батча', async () => {
    uploadConflictService.beginBatch();
    answer('rename', true);

    await expect(uploadConflictService.resolve('a.mp3', 'Music')).resolves.toBe('rename');
    await expect(uploadConflictService.resolve('b.mp3', 'Music')).resolves.toBe('rename');
    expect(h.show).toHaveBeenCalledTimes(1);

    // После батча решение не переиспользуется
    uploadConflictService.endBatch();
    answer('cancel');
    await expect(uploadConflictService.resolve('c.mp3', 'Music')).resolves.toBe('cancel');
    expect(h.show).toHaveBeenCalledTimes(2);
  });

  it('отдаёт в модалку компонент, а не голую функцию-лоадер', async () => {
    answer('rename');
    await uploadConflictService.resolve('song.mp3', 'Music');

    // Регрессия: `ModalHost` рендерит `component` через `<component :is>`,
    // и голая функция `() => import(...)` превращается в текст `[object Promise]`.
    const component = lastModalOptions().component as unknown as {
      __asyncLoader?: () => Promise<Component>;
    };

    expect(typeof component).toBe('object');
    expect(typeof component.__asyncLoader).toBe('function');
    await expect(component.__asyncLoader?.()).resolves.toMatchObject({ __name: 'UploadConflictModal' });
  });
});
