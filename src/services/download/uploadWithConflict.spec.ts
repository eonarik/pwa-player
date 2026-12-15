// src/services/download/uploadWithConflict.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UploadConflictError } from '@/shared/upload';
import { uploadWithConflict, withSuffix } from './uploadWithConflict';

type Choice = 'overwrite' | 'rename' | 'cancel';

const h = vi.hoisted(() => ({
  resolve: vi.fn(async (_fileName: string, _folderName: string) => 'cancel' as Choice),
}));

vi.mock('./uploadConflict', () => ({
  uploadConflictService: { resolve: h.resolve },
}));

function uploader(path = '/music/song.mp3') {
  return vi.fn(
    async (_fileName: string, _options?: { overwrite?: boolean }): Promise<{ path: string }> => ({ path }),
  );
}

describe('withSuffix', () => {
  it('добавляет суффикс перед расширением, индекс 1 оставляет имя', () => {
    expect(withSuffix('song.mp3', 1)).toBe('song.mp3');
    expect(withSuffix('song.mp3', 2)).toBe('song-2.mp3');
    expect(withSuffix('no-ext', 3)).toBe('no-ext-3');
  });
});

describe('uploadWithConflict', () => {
  beforeEach(() => {
    h.resolve.mockReset();
    h.resolve.mockResolvedValue('cancel');
  });

  it('без конфликта загружает исходное имя', async () => {
    const uploadFile = uploader();

    const result = await uploadWithConflict({ uploadFile, baseName: 'song.mp3', folderName: 'Music' });

    expect(result).toEqual({ path: '/music/song.mp3', fileName: 'song.mp3' });
    expect(uploadFile).toHaveBeenCalledTimes(1);
    expect(h.resolve).not.toHaveBeenCalled();
  });

  it('после 409 и «переименовать» грузит с суффиксом -2', async () => {
    const uploadFile = uploader()
      .mockRejectedValueOnce(new UploadConflictError('song.mp3'))
      .mockResolvedValueOnce({ path: '/music/song-2.mp3' });
    h.resolve.mockResolvedValue('rename');

    const result = await uploadWithConflict({ uploadFile, baseName: 'song.mp3', folderName: 'Music' });

    expect(uploadFile.mock.calls.map((call) => call[0])).toEqual(['song.mp3', 'song-2.mp3']);
    expect(result).toEqual({ path: '/music/song-2.mp3', fileName: 'song-2.mp3' });
  });

  it('после 409 и «перезаписать» грузит с overwrite', async () => {
    const uploadFile = uploader()
      .mockRejectedValueOnce(new UploadConflictError('song.mp3'))
      .mockResolvedValueOnce({ path: '/music/song.mp3' });
    h.resolve.mockResolvedValue('overwrite');

    const result = await uploadWithConflict({ uploadFile, baseName: 'song.mp3', folderName: 'Music' });

    expect(uploadFile).toHaveBeenCalledTimes(2);
    expect(uploadFile.mock.calls[1]?.[1]).toEqual({ overwrite: true });
    expect(result?.fileName).toBe('song.mp3');
  });

  it('«отмена» в конфликте возвращает null без повторной загрузки', async () => {
    const uploadFile = uploader().mockRejectedValueOnce(new UploadConflictError('song.mp3'));
    h.resolve.mockResolvedValue('cancel');

    const result = await uploadWithConflict({ uploadFile, baseName: 'song.mp3', folderName: 'Music' });

    expect(result).toBeNull();
    expect(uploadFile).toHaveBeenCalledTimes(1);
  });

  it('ошибка транспорта не считается конфликтом', async () => {
    const uploadFile = uploader().mockRejectedValueOnce(new Error('boom'));

    await expect(
      uploadWithConflict({ uploadFile, baseName: 'song.mp3', folderName: 'Music' }),
    ).rejects.toThrow('boom');
    expect(h.resolve).not.toHaveBeenCalled();
  });
});
