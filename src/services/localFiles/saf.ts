// src/services/localFiles/saf.ts

import type { LocalDirRef, LocalFileRef, LocalPermissionState } from '@/types/localRef';
import type { LocalDirApi, LocalEntry, LocalFileApi, LocalFileWriter } from './types';
import { LocalFs, type SafEntryDto, type SafRef } from './safPlugin';
import { logger } from '@/utils/logger';

/**
 * SAF-адаптер (Android).
 *
 * Токен ссылки - `{ uri, documentId }`: uri дерева, выбранного пользователем,
 * и идентификатор документа внутри дерева. Это обычные строки, поэтому ссылка
 * переживает structuredClone и лежит в IndexedDB.
 */

interface SafToken {
  uri: string;
  documentId: string;
}

function isSafToken(value: unknown): value is SafToken {
  if (!value || typeof value !== 'object') return false;
  const token = value as Partial<SafToken>;
  return typeof token.uri === 'string' && typeof token.documentId === 'string';
}

function dirToken(ref: LocalDirRef): SafToken {
  if (!isSafToken(ref.token)) {
    throw new Error('[local-files] ссылка не принадлежит SAF-адаптеру');
  }
  return ref.token;
}

function fileToken(ref: LocalFileRef): SafToken {
  if (!isSafToken(ref.token)) {
    throw new Error('[local-files] ссылка не принадлежит SAF-адаптеру');
  }
  return ref.token;
}

export function toDirRef(ref: SafRef): LocalDirRef {
  return {
    name: ref.name,
    token: { uri: ref.uri, documentId: ref.documentId } satisfies SafToken,
    writable: ref.writable !== false,
  };
}

export function toFileRef(ref: SafRef): LocalFileRef {
  return {
    name: ref.name,
    token: { uri: ref.uri, documentId: ref.documentId } satisfies SafToken,
  };
}

function entryFromDto(dto: SafEntryDto, uri: string): LocalEntry {
  const ref: SafRef = { uri, documentId: dto.documentId, name: dto.name };
  return dto.isDirectory
    ? { name: dto.name, isDirectory: true, dir: toDirRef(ref) }
    : { name: dto.name, isDirectory: false, ref: toFileRef(ref), size: dto.size };
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += step) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + step));
  }
  return btoa(binary);
}

function decodeBase64(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export class SafDirApi implements LocalDirApi {
  readonly id = 'saf' as const;

  get supported(): boolean {
    return true;
  }

  canHandleDir(dir: LocalDirRef): boolean {
    return isSafToken(dir.token);
  }

  async pick(mode: 'read' | 'readwrite'): Promise<LocalDirRef | null> {
    const { ref } = await LocalFs.pick({ writable: mode === 'readwrite' });
    return ref ? toDirRef(ref) : null;
  }

  async list(dir: LocalDirRef): Promise<LocalEntry[]> {
    const token = dirToken(dir);
    const { entries } = await LocalFs.list(token);
    return entries.map((dto) => entryFromDto(dto, token.uri));
  }

  async ensureDir(dir: LocalDirRef, relativePath: string): Promise<LocalDirRef> {
    const token = dirToken(dir);
    const { ref } = await LocalFs.ensureDir({ ...token, path: relativePath });
    return toDirRef({ ...ref, writable: dir.writable });
  }

  async getDir(dir: LocalDirRef, relativePath: string): Promise<LocalDirRef | null> {
    const token = dirToken(dir);
    const { ref } = await LocalFs.getDir({ ...token, path: relativePath });
    return ref ? toDirRef({ ...ref, writable: dir.writable }) : null;
  }

  async createWriter(dir: LocalDirRef, relativePath: string): Promise<LocalFileWriter> {
    const token = dirToken(dir);
    const opened = await LocalFs.openWrite({ ...token, path: relativePath });
    let finished = false;

    return {
      write: (chunk) => LocalFs.writeChunk({ handle: opened.handle, data: encodeBase64(chunk) }),
      close: async () => {
        finished = true;
        await LocalFs.closeWrite({ handle: opened.handle });
        return toFileRef(opened);
      },
      abort: async () => {
        if (finished) return;
        finished = true;
        await LocalFs.abortWrite({
          handle: opened.handle,
          uri: opened.uri,
          documentId: opened.documentId,
        });
      },
    };
  }

  async removeFile(dir: LocalDirRef, relativePath: string): Promise<void> {
    const token = dirToken(dir);
    await LocalFs.removeFile({ ...token, path: relativePath });
  }

  async permissionState(dir: LocalDirRef): Promise<LocalPermissionState> {
    const token = dirToken(dir);
    const { state } = await LocalFs.permissionState({ uri: token.uri });
    return state === 'granted' ? 'granted' : 'denied';
  }

  /**
   * SAF выдаёт persistable-разрешение на этапе выбора папки, повторного
   * диалога нет. Отозванный доступ возвращается как `denied`: папку нужно
   * выбрать заново.
   */
  async requestPermission(dir: LocalDirRef): Promise<LocalPermissionState> {
    const state = await this.permissionState(dir);
    if (state !== 'granted') {
      logger.warn('[local-files] SAF permission was revoked, pick the folder again');
    }
    return state;
  }

  // --- Хранение выбранных папок --------------------------------------

  async savedDirs(): Promise<LocalDirRef[]> {
    const { dirs } = await LocalFs.savedDirs();
    return dirs.map(toDirRef);
  }

  async saveDir(dir: LocalDirRef): Promise<boolean> {
    const token = dirToken(dir);
    const { saved } = await LocalFs.saveDir({
      name: dir.name,
      uri: token.uri,
      writable: dir.writable,
    });
    return saved;
  }

  async forgetDir(name: string): Promise<void> {
    await LocalFs.forgetDir({ name });
  }

  async clearSavedDirs(): Promise<void> {
    await LocalFs.clearSavedDirs();
  }
}

export class SafFileApi implements LocalFileApi {
  readonly id = 'saf' as const;

  canHandle(ref: LocalFileRef): boolean {
    return isSafToken(ref.token);
  }

  async read(ref: LocalFileRef): Promise<File> {
    const token = fileToken(ref);
    const { handle } = await LocalFs.openRead(token);
    const parts: BlobPart[] = [];

    try {
      for (;;) {
        const { data } = await LocalFs.readChunk({ handle });
        if (!data) break;
        parts.push(decodeBase64(data));
      }
    } finally {
      await LocalFs.closeRead({ handle });
    }

    return new File(parts, ref.name);
  }
}

export const safDirApi = new SafDirApi();
export const safFileApi = new SafFileApi();
