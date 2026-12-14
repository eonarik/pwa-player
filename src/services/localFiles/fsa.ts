// src/services/localFiles/fsa.ts

import { get, set, del } from 'idb-keyval';
import type { LocalDirRef, LocalFileRef, LocalPermissionState } from '@/types/localRef';
import type { LocalDirApi, LocalEntry, LocalFileApi, LocalFileWriter } from './types';
import { logger } from '@/utils/logger';

const HANDLES_KEY = 'player:directoryHandles';

/** FSA-хендл как токен: переживает structuredClone, поэтому годится в IDB. */
function dirToken(ref: LocalDirRef): FileSystemDirectoryHandle {
  return ref.token as FileSystemDirectoryHandle;
}

function fileToken(ref: LocalFileRef): FileSystemFileHandle {
  return ref.token as FileSystemFileHandle;
}

/** Режим доступа следует за тем, как папка была выбрана. */
function modeOf(dir: LocalDirRef): 'read' | 'readwrite' {
  return dir.writable ? 'readwrite' : 'read';
}

/** Обёртка над FSA-хендлом папки как `LocalDirRef`. */
export function toDirRef(handle: FileSystemDirectoryHandle, writable = true): LocalDirRef {
  return { name: handle.name, token: handle, writable };
}

/** Обёртка над FSA-хендлом файла как `LocalFileRef`. */
export function toFileRef(handle: FileSystemFileHandle): LocalFileRef {
  return { name: handle.name, token: handle };
}

/**
 * Приводит сохранённое значение к `LocalDirRef[]`.
 *
 * В старом формате в IDB лежали голые FSA-хендлы: оборачиваем их обратно,
 * чтобы ссылка на уже выбранные пользователем папки не потерялась.
 */
function normalizeSaved(value: unknown): LocalDirRef[] {
  if (!Array.isArray(value)) return [];

  const refs: LocalDirRef[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<LocalDirRef>;
    if (typeof candidate.name !== 'string') continue;

    if (candidate.token !== undefined) {
      refs.push({ name: candidate.name, token: candidate.token, writable: candidate.writable !== false });
      continue;
    }
    refs.push(toDirRef(item as FileSystemDirectoryHandle, false));
  }
  return refs;
}

export class FsaDirApi implements LocalDirApi {
  readonly id = 'fsa' as const;

  get supported(): boolean {
    return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  }

  canHandleDir(dir: LocalDirRef): boolean {
    const ctor = (globalThis as {
      FileSystemDirectoryHandle?: abstract new (...args: unknown[]) => unknown;
    }).FileSystemDirectoryHandle;
    return typeof ctor === 'function' && dir.token instanceof ctor;
  }

  /**
   * Вызов системного диалога выбора папки. Возвращает null при отмене.
   */
  async pick(mode: 'read' | 'readwrite' = 'read'): Promise<LocalDirRef | null> {
    if (!this.supported) {
      throw new Error('File System Access API не поддерживается. Используйте Chrome/Edge на десктопе.');
    }

    try {
      const handle = await window.showDirectoryPicker({ mode });
      return toDirRef(handle, mode === 'readwrite');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      throw err;
    }
  }

  async list(dir: LocalDirRef): Promise<LocalEntry[]> {
    const entries: LocalEntry[] = [];
    for await (const entry of dirToken(dir).values()) {
      if (entry.kind === 'file') {
        const file = await entry.getFile();
        entries.push({ name: entry.name, isDirectory: false, ref: toFileRef(entry), size: file.size });
      } else {
        entries.push({ name: entry.name, isDirectory: true, dir: toDirRef(entry) });
      }
    }
    return entries;
  }

  async ensureDir(dir: LocalDirRef, relativePath: string): Promise<LocalDirRef> {
    let current = dirToken(dir);
    for (const segment of relativePath.split('/').filter(Boolean)) {
      current = await current.getDirectoryHandle(segment, { create: true });
    }
    return toDirRef(current);
  }

  async getDir(dir: LocalDirRef, relativePath: string): Promise<LocalDirRef | null> {
    let current = dirToken(dir);
    for (const segment of relativePath.split('/').filter(Boolean)) {
      try {
        current = await current.getDirectoryHandle(segment);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotFoundError') return null;
        throw err;
      }
    }
    return toDirRef(current);
  }

  async createWriter(dir: LocalDirRef, relativePath: string): Promise<LocalFileWriter> {
    const segments = relativePath.split('/').filter(Boolean);
    const fileName = segments.pop();
    if (!fileName) throw new Error(`Invalid relativePath: "${relativePath}"`);

    const parent = await this.ensureDir(dir, segments.join('/'));
    const fileHandle = await dirToken(parent).getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();

    return {
      // TS описывает Uint8Array как ArrayBufferLike, а write ждёт представление ArrayBuffer.
      write: (chunk) => writable.write(chunk as unknown as FileSystemWriteChunkType),
      close: async () => {
        await writable.close();
        return toFileRef(fileHandle);
      },
      abort: async () => {
        await writable.abort().catch(() => {});
      },
    };
  }

  async removeFile(dir: LocalDirRef, relativePath: string): Promise<void> {
    const segments = relativePath.split('/').filter(Boolean);
    const fileName = segments.pop();
    if (!fileName) throw new Error(`Invalid relativePath: "${relativePath}"`);

    const parent = await this.getDir(dir, segments.join('/'));
    if (!parent) return;
    await dirToken(parent).removeEntry(fileName);
  }

  async permissionState(dir: LocalDirRef): Promise<LocalPermissionState> {
    return dirToken(dir).queryPermission({ mode: modeOf(dir) });
  }

  async requestPermission(dir: LocalDirRef): Promise<LocalPermissionState> {
    try {
      return await dirToken(dir).requestPermission({ mode: modeOf(dir) });
    } catch (err) {
      logger.warn('[local-files] permission request needs user gesture', err);
      return 'denied';
    }
  }

  // --- Хранение выбранных папок --------------------------------------

  async savedDirs(): Promise<LocalDirRef[]> {
    try {
      const saved = await get<unknown>(HANDLES_KEY);
      return normalizeSaved(saved);
    } catch (err) {
      logger.error('[local-files] failed to get saved dirs', err);
      return [];
    }
  }

  async saveDir(dir: LocalDirRef): Promise<boolean> {
    const dirs = await this.savedDirs();
    if (dirs.some((saved) => saved.name === dir.name)) return false;

    try {
      await set(HANDLES_KEY, [...dirs, dir]);
      return true;
    } catch (err) {
      logger.error('[local-files] failed to save dir', err);
      return false;
    }
  }

  async forgetDir(name: string): Promise<void> {
    const dirs = (await this.savedDirs()).filter((saved) => saved.name !== name);
    try {
      await set(HANDLES_KEY, dirs);
    } catch (err) {
      logger.error('[local-files] failed to forget dir', err);
    }
  }

  async clearSavedDirs(): Promise<void> {
    await del(HANDLES_KEY);
  }
}

export class FsaFileApi implements LocalFileApi {
  readonly id = 'fsa' as const;

  canHandle(ref: LocalFileRef): boolean {
    const ctor = (globalThis as {
      FileSystemFileHandle?: abstract new (...args: unknown[]) => unknown;
    }).FileSystemFileHandle;
    return typeof ctor === 'function' && ref.token instanceof ctor;
  }

  read(ref: LocalFileRef): Promise<File> {
    return fileToken(ref).getFile();
  }
}

export const fsaDirApi = new FsaDirApi();
export const fsaFileApi = new FsaFileApi();
