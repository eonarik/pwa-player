// src/services/localFiles/index.ts

import { fsaDirApi, fsaFileApi, toDirRef, toFileRef } from './fsa';
import { isNativePlatform } from '@/services/platform';
import type { LocalDirApi, LocalFileApi } from './types';

/**
 * Реестр адаптеров локального хранилища.
 *
 * Инициализируется один раз в main.ts (composition root). На веб-платформе
 * работает FSA, в APK - SAF: нативный модуль подгружается лениво, чтобы
 * `@capacitor/core` не попадал в браузерный бандл.
 *
 * Проверка «своя ли ссылка» (`canHandleDir`) здесь не нужна: каждый адаптер
 * нормализует токен в собственном `savedDirs()`, поэтому его результат всегда
 * принадлежит ему. Ссылка из чужого персистенса приходит мимо реестра - так
 * происходит в DownloadSpaceService, и проверка там своя.
 */

let dirApi: LocalDirApi | null = null;
let fileApi: LocalFileApi | null = null;

export async function initLocalFiles(): Promise<void> {
  if (isNativePlatform()) {
    const { safDirApi, safFileApi } = await import('./saf');
    dirApi = safDirApi;
    fileApi = safFileApi;
  } else {
    dirApi = fsaDirApi;
    fileApi = fsaFileApi;
  }
}

export function localDirs(): LocalDirApi {
  if (!dirApi) {
    throw new Error(
      '[localFiles] адаптер не инициализирован. Вызовите initLocalFiles() из composition root (main.ts).',
    );
  }
  return dirApi;
}

export function localFiles(): LocalFileApi {
  if (!fileApi) {
    throw new Error(
      '[localFiles] адаптер не инициализирован. Вызовите initLocalFiles() из composition root (main.ts).',
    );
  }
  return fileApi;
}

/** Ссылка на файл по FSA-хендлу. */
export function fsaFileFromHandle(handle: FileSystemFileHandle) {
  return toFileRef(handle);
}

/** Ссылка на папку по FSA-хендлу. */
export function fsaDirFromHandle(handle: FileSystemDirectoryHandle) {
  return toDirRef(handle);
}

export type { LocalDirApi, LocalFileApi, LocalEntry, LocalFileWriter, LocalFsProvider } from './types';
