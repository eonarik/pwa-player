// src/services/download/downloadUrlToFile.ts

import { localDirs } from '@/services/localFiles';
import type { LocalDirRef, LocalFileRef } from '@/types/localRef';
import { DownloadError } from './types';

export interface DownloadUrlOptions {
  targetDir: LocalDirRef;
  relativePath: string;
  onProgress?: (written: number, total: number) => void;
  signal?: AbortSignal;
  /** Кастомный fetcher (например, для авторизации с рефрешем) */
  fetcher?: (url: string, options: RequestInit) => Promise<Response>;
}

export interface DownloadUrlResult {
  size: number;
  /** Ссылка на скачанный файл. */
  ref: LocalFileRef;
}

export async function downloadUrlToFile(url: string, options: DownloadUrlOptions): Promise<DownloadUrlResult> {
  const { targetDir, relativePath, onProgress, signal, fetcher } = options;

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const doFetch = fetcher || fetch;
  const response = await doFetch(url, { signal, credentials: 'include' });

  if (!response.ok || !response.body) {
    throw new DownloadError(response.status, `Download failed: HTTP ${response.status}`);
  }

  const totalFromHeader = Number(response.headers.get('Content-Length')) || 0;

  const writer = await localDirs().createWriter(targetDir, relativePath);

  let written = 0;
  try {
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      await writer.write(value);
      written += value.byteLength;
      onProgress?.(written, totalFromHeader);
    }
    const ref = await writer.close();
    return { size: written, ref };
  } catch (err) {
    await writer.abort();
    throw err;
  }
}
