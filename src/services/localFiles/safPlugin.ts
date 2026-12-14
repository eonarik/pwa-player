// src/services/localFiles/safPlugin.ts

import { registerPlugin } from '@capacitor/core';

/**
 * Контракт нативного плагина `LocalFs` (Android, SAF).
 *
 * Мост переносит только JSON, поэтому ссылки - это `uri` дерева SAF плюс
 * `documentId` внутри него, а байты идут чанками в base64.
 */

/** Ссылка нативного слоя на каталог или файл. */
export interface SafRef {
  uri: string;
  documentId: string;
  name: string;
  writable?: boolean;
}

/** Запись листинга каталога. */
export interface SafEntryDto {
  name: string;
  isDirectory: boolean;
  documentId: string;
  size: number;
}

/** Открытый писатель файла. */
export interface SafWriterDto extends SafRef {
  handle: string;
}

export interface LocalFsPluginApi {
  pick(options: { writable: boolean }): Promise<{ ref: SafRef | null }>;
  savedDirs(): Promise<{ dirs: SafRef[] }>;
  saveDir(options: { name: string; uri: string; writable: boolean }): Promise<{ saved: boolean }>;
  forgetDir(options: { name: string }): Promise<void>;
  clearSavedDirs(): Promise<void>;

  list(options: { uri: string; documentId: string }): Promise<{ entries: SafEntryDto[] }>;
  ensureDir(options: {
    uri: string;
    documentId: string;
    path: string;
  }): Promise<{ ref: SafRef }>;
  getDir(options: {
    uri: string;
    documentId: string;
    path: string;
  }): Promise<{ ref: SafRef | null }>;

  openWrite(options: { uri: string; documentId: string; path: string }): Promise<SafWriterDto>;
  writeChunk(options: { handle: string; data: string }): Promise<void>;
  closeWrite(options: { handle: string }): Promise<{ closed: boolean }>;
  abortWrite(options: { handle: string; uri?: string; documentId?: string }): Promise<void>;
  removeFile(options: { uri: string; documentId: string; path: string }): Promise<void>;

  openRead(options: { uri: string; documentId: string }): Promise<{ handle: string }>;
  readChunk(options: { handle: string }): Promise<{ data: string }>;
  closeRead(options: { handle: string }): Promise<void>;

  permissionState(options: { uri: string }): Promise<{ state: 'granted' | 'denied' }>;
}

export const LocalFs = registerPlugin<LocalFsPluginApi>('LocalFs');
