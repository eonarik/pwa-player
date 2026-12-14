// src/services/covers/findCoverInDirectory.ts
import { localDirs, localFiles } from '@/services/localFiles';
import type { LocalDirRef, LocalFileRef } from '@/types/localRef';
import type { LocalEntry } from '@/services/localFiles';
import { logger } from '@/utils/logger';

const PRIORITY = ['folder.jpg', 'folder.png', 'cover.jpg', 'cover.png'];

/**
 * Ищет файл обложки в директории по приоритету имён.
 * Возвращает File или null.
 *
 * `entries` - уже полученный листинг папки: повторный `list` был бы лишним
 * вызовом адаптера на каждый каталог при обходе библиотеки.
 */
export async function findCoverInDirectory(
  dir: LocalDirRef,
  entries: LocalEntry[] = [],
): Promise<File | null> {
  const priorityIndex = new Map(PRIORITY.map((name, i) => [name, i]));
  let best: { ref: LocalFileRef; rank: number } | null = null;

  const listing = entries.length > 0 ? entries : await localDirs().list(dir);

  for (const entry of listing) {
    if (entry.isDirectory) continue;
    const rank = priorityIndex.get(entry.name.toLowerCase());
    if (rank === undefined) continue;
    if (!best || rank < best.rank) {
      best = { ref: entry.ref, rank };
    }
    if (rank === 0) break;
  }

  if (!best) return null;
  try {
    return await localFiles().read(best.ref);
  } catch (err) {
    logger.warn(`[covers] failed to read cover ${best.ref.name}`, err);
    return null;
  }
}
