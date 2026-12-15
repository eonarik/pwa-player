// src/services/download/uploadWithConflict.ts

import { UploadConflictError } from '@/shared/upload';
import { uploadConflictService } from './uploadConflict';

/** Максимум повторов: дальше подбор свободного имени считаем провалившимся. */
const MAX_ATTEMPTS = 50;

/** "song.mp3" + 2 -> "song-2.mp3". */
export function withSuffix(fileName: string, index: number): string {
  if (index <= 1) return fileName;
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return `${fileName}-${index}`;
  return `${fileName.slice(0, dot)}-${index}${fileName.slice(dot)}`;
}

export interface UploadWithConflictOptions {
  /**
   * Загружает файл под именем `fileName`.
   * Конфликт имени транспорт сообщает как `UploadConflictError`.
   */
  uploadFile: (fileName: string, options?: { overwrite?: boolean }) => Promise<{ path: string }>;
  /** Исходное имя: база для суффиксов и текст вопроса пользователю. */
  baseName: string;
  /** Имя папки назначения для вопроса пользователю. */
  folderName: string;
  signal?: AbortSignal;
}

export interface UploadWithConflictResult {
  path: string;
  /** Имя, под которым файл реально лёг (меняется при «Переименовать»). */
  fileName: string;
}

/**
 * Загружает файл, разрешая конфликты имён через `uploadConflictService`.
 *
 * Возвращает null, если пользователь отменил конфликт: вызывающая сторона
 * сама решает, продолжать ли батч.
 */
export async function uploadWithConflict(
  options: UploadWithConflictOptions,
): Promise<UploadWithConflictResult | null> {
  let fileName = options.baseName;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    options.signal?.throwIfAborted();

    try {
      const uploaded = await options.uploadFile(fileName);
      return { path: uploaded.path, fileName };
    } catch (err) {
      if (!(err instanceof UploadConflictError)) throw err;

      const choice = await uploadConflictService.resolve(fileName, options.folderName);
      if (choice === 'cancel') return null;

      if (choice === 'overwrite') {
        const uploaded = await options.uploadFile(fileName, { overwrite: true });
        return { path: uploaded.path, fileName };
      }

      fileName = withSuffix(options.baseName, attempt + 2);
    }
  }

  throw new Error('Не удалось подобрать свободное имя файла');
}
