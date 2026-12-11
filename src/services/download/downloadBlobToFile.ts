// src/services/download/downloadBlobToFile.ts

/**
 * Записывает blob в папку downloadSpace как файл по относительному пути.
 * Переиспользуется и для локального переноса треков, и для скачивания стримов.
 */
export interface DownloadBlobOptions {
  targetDir: FileSystemDirectoryHandle;
  relativePath: string;
  onProgress?: (written: number, total: number) => void;
  signal?: AbortSignal;
}

export interface DownloadBlobResult {
  size: number;
  handle: FileSystemFileHandle;
}

export async function downloadBlobToFile(blob: Blob, options: DownloadBlobOptions): Promise<DownloadBlobResult> {
  const { targetDir, relativePath, onProgress, signal } = options;

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const segments = relativePath.split('/').filter(Boolean);
  const fileName = segments.pop();
  if (!fileName) {
    throw new Error(`Invalid relativePath: "${relativePath}"`);
  }

  let dir: FileSystemDirectoryHandle = targetDir;
  for (const seg of segments) {
    dir = await dir.getDirectoryHandle(seg, { create: true });
  }

  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();

  try {
    await writable.write(blob);
    await writable.close();
    onProgress?.(blob.size, blob.size);
    return { size: blob.size, handle: fileHandle };
  } catch (err) {
    await writable.abort().catch(() => {});
    try {
      await dir.removeEntry(fileName);
    } catch {
      // ignore
    }
    throw err;
  }
}
