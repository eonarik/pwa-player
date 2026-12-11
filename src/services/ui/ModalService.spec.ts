// src/services/ui/ModalService.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { modalService } from './ModalService';

const options = { title: 'Тест', type: 'confirm' as const };

describe('ModalService', () => {
  beforeEach(() => {
    modalService.stack.value = [];
  });

  it('кладёт модалку в стек и делает её активной', () => {
    void modalService.show(options);

    expect(modalService.stack.value).toHaveLength(1);
    expect(modalService.active.value?.options).toBe(options);
  });

  it('позволяет открыть модалку поверх открытой (регрессия выбора папки из DownloadModal)', async () => {
    const first = modalService.show<string>(options);
    const nested = modalService.show<string>({ title: 'Вложенная', type: 'confirm' });

    expect(modalService.stack.value).toHaveLength(2);

    modalService.confirm('nested');
    await expect(nested).resolves.toBe('nested');

    expect(modalService.active.value?.options).toBe(options);
    modalService.confirm('first');
    await expect(first).resolves.toBe('first');
  });

  it('cancel разрешает верхнюю модалку null и возвращает предыдущую', async () => {
    const bottom = modalService.show<string>(options);
    const top = modalService.show<string>(options);

    modalService.cancel();
    await expect(top).resolves.toBeNull();

    expect(modalService.stack.value).toHaveLength(1);
    modalService.cancel();
    await expect(bottom).resolves.toBeNull();
    expect(modalService.active.value).toBeNull();
  });

  it('error отклоняет только верхнюю модалку', async () => {
    const bottom = modalService.show<string>(options);
    const top = modalService.show<string>(options);
    const bottomSettled = vi.fn();
    void bottom.then(bottomSettled, bottomSettled);

    modalService.error(new Error('boom'));
    await expect(top).rejects.toThrow('boom');

    await Promise.resolve();
    expect(bottomSettled).not.toHaveBeenCalled();
    modalService.cancel();
  });

  it('confirm и cancel на пустом стеке ничего не делают', () => {
    expect(() => {
      modalService.confirm('x');
      modalService.cancel();
    }).not.toThrow();
    expect(modalService.active.value).toBeNull();
  });
});
