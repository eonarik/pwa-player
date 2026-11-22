// src/services/persistence/createDebouncedPersistence.spec.ts

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { get, set, del } from 'idb-keyval';
import { createDebouncedPersistence } from './createDebouncedPersistence';

vi.mock('idb-keyval', () => ({
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
}));

describe('createDebouncedPersistence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(get).mockResolvedValue(null);
    vi.mocked(set).mockResolvedValue(undefined);
    vi.mocked(del).mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('сохраняет сразу через saveNow', async () => {
    const { saveNow } = createDebouncedPersistence<{ id: string }>('test-key', 500);
    await saveNow([{ id: 'a' }]);
    expect(vi.mocked(set)).toHaveBeenCalledWith('test-key', { entries: [{ id: 'a' }], savedAt: expect.any(Number) });
  });

  it('откладывает сохранение через save', async () => {
    const { save, flush: _flush } = createDebouncedPersistence<{ id: string }>('test-key', 500);
    save([{ id: 'a' }]);

    // До таймера — set не вызван
    expect(vi.mocked(set)).not.toHaveBeenCalled();

    // По таймеру — записывает
    await vi.advanceTimersByTimeAsync(500);
    expect(vi.mocked(set)).toHaveBeenCalledWith('test-key', { entries: [{ id: 'a' }], savedAt: expect.any(Number) });
  });

  it('переопределяет pending при повторном save', async () => {
    const { save, flush: _flush } = createDebouncedPersistence<string>('test-key', 500);
    save(['a']);
    save(['b']);

    await vi.advanceTimersByTimeAsync(500);
    expect(vi.mocked(set)).toHaveBeenCalledWith('test-key', { entries: ['b'], savedAt: expect.any(Number) });
  });

  it('flush сбрасывает pending', async () => {
    const { save, flush } = createDebouncedPersistence<{ id: string }>('test-key', 500);
    save([{ id: 'a' }]);

    await flush();
    expect(vi.mocked(set)).toHaveBeenCalledWith('test-key', { entries: [{ id: 'a' }], savedAt: expect.any(Number) });
  });

  it('загружает данные через load', async () => {
    vi.mocked(get).mockResolvedValueOnce({ entries: [{ id: 'x' }], savedAt: 123 });
    const { load } = createDebouncedPersistence<{ id: string }>('test-key');
    const result = await load();
    expect(result).toEqual([{ id: 'x' }]);
  });

  it('возвращает null при отсутствии данных', async () => {
    vi.mocked(get).mockResolvedValueOnce(null);
    const { load } = createDebouncedPersistence<{ id: string }>('test-key');
    const result = await load();
    expect(result).toBeNull();
  });

  it('clear удаляет из IDB', async () => {
    const { clear } = createDebouncedPersistence<{ id: string }>('test-key');
    await clear();
    expect(vi.mocked(del)).toHaveBeenCalledWith('test-key');
  });

  it('поддерживает кастомное имя поля', async () => {
    const { saveNow, load } = createDebouncedPersistence<{ id: string }>('test-key', 500, 'playlists');
    await saveNow([{ id: 'a' }]);
    expect(vi.mocked(set)).toHaveBeenCalledWith('test-key', { playlists: [{ id: 'a' }], savedAt: expect.any(Number) });

    vi.mocked(get).mockResolvedValueOnce({ playlists: [{ id: 'b' }], savedAt: 456 });
    const result = await load();
    expect(result).toEqual([{ id: 'b' }]);
  });
});
