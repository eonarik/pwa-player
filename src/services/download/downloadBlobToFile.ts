// src/services/download/downloadBlobToFile.ts

import { localDirs } from '@/services/localFiles';
import type { LocalDirRef, LocalFileRef } from '@/types/localRef';

/**
 * Записывает blob в папку downloadSpace как файл по относительному пути.
 * Переиспользуется и для локального переноса треков, и для скачивания стримов.
 */
export interface DownloadBlobOptions {
  targetDir: LocalDirRef;
  relativePath: string;
  onProgress?: (written: number, total: number) => void;
  signal?: AbortSignal;
}

export interface DownloadBlobResult {
  size: number;
  ref: LocalFileRef;
}

export async function downloadBlobToFile(blob: Blob, options: DownloadBlobOptions): Promise<DownloadBlobResult> {
  const { targetDir, relativePath, onProgress, signal } = options;

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const writer = await localDirs().createWriter(targetDir, relativePath);

  try {
    await writer.write(new Uint8Array(await blob.arrayBuffer()));
    const ref = await writer.close();
    onProgress?.(blob.size, blob.size);
    return { size: blob.size, ref };
  } catch (err) {
    await writer.abort();
    throw err;
  }
}
