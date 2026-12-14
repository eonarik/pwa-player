// src/services/download/scanDirectory.ts
import { localDirs } from '@/services/localFiles';
import type { LocalDirRef, LocalFileRef } from '@/types/localRef';

export interface ScannedFile {
  ref: LocalFileRef;
  size: number;
}

/**
 * Рекурсивно обходит папку и возвращает плоскую карту файлов.
 * Ключ — относительный путь от корня (например, 'Music/Album/01.mp3').
 *
 * Содержимое файлов не читается: размер берётся из листинга.
 */
export async function scanDirectory(dir: LocalDirRef, prefix = ''): Promise<Map<string, ScannedFile>> {
  const result = new Map<string, ScannedFile>();

  for (const entry of await localDirs().list(dir)) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;

    if (entry.isDirectory) {
      const childDir = await localDirs().getDir(dir, path);
      if (!childDir) continue;
      const childResult = await scanDirectory(childDir, path);
      for (const [k, v] of childResult) {
        result.set(k, v);
      }
      continue;
    }

    if (!entry.ref) continue;
    // Размер берётся из листинга: чтение файла ради одного числа было бы
    // самым дорогим звеном обхода.
    result.set(path, { ref: entry.ref, size: entry.size ?? 0 });
  }

  return result;
}
