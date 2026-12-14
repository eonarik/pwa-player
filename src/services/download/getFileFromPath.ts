// src/services/download/getFileFromPath.ts

import { localDirs } from '@/services/localFiles';
import type { LocalEntry } from '@/services/localFiles';
import type { LocalDirRef, LocalFileRef } from '@/types/localRef';

/**
 * Достаёт ссылку на файл из папки по относительному пути.
 * Возвращает null, если файла нет.
 */
export async function getFileRefFromPath(
  targetDir: LocalDirRef,
  relativePath: string,
): Promise<LocalFileRef | null> {
  const segments = relativePath.split('/').filter(Boolean);
  const fileName = segments.pop();
  if (!fileName) return null;

  try {
    const dir = await localDirs().getDir(targetDir, segments.join('/'));
    if (!dir) return null;

    const entries = await localDirs().list(dir);
    const entry = entries.find(
      (e): e is Extract<LocalEntry, { isDirectory: false }> => !e.isDirectory && e.name === fileName,
    );
    return entry?.ref ?? null;
  } catch {
    return null;
  }
}
