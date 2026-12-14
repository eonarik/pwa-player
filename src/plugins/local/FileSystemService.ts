// src/plugins/local/FileSystemService.ts

import { localDirs } from '@/services/localFiles';
import type { LocalDirRef } from '@/types/localRef';
import type { LocalEntry } from '@/services/localFiles';
import type { PluginSnapshot, PluginTrackPayload, PluginFolderPayload, TextFileRef } from '../types';
import { newFolderId } from '@/types/ids';
import type { FolderId } from '@/types/ids';
import { guessMetadataFromFilename } from '@/utils/parseFilename';
import { compareStrings } from '@/utils/sort';
import { findCoverInDirectory } from '@/services/covers/findCoverInDirectory';
import { isAudioFile } from '@/shared/audioExtensions';
import { logger } from '@/utils/logger';

export type PermissionMode = 'read' | 'readwrite';

/** Результат единой операции "выбрать и добавить папку". */
export type AddFolderStatus = 'added' | 'duplicate' | 'cancelled';

/** Исход операции pickAndAddFolder: статус + имя выбранной папки (null при отмене). */
export interface PickAndAddFolderOutcome {
  status: AddFolderStatus;
  name: string | null;
}

/**
 * Папки локального плагина.
 *
 * Тонкая обёртка над реестром адаптеров: плагин не знает, FSA это или SAF,
 * и не хранит ссылки сам - хранением владеет адаптер.
 */
export class FileSystemService {
  private static instance: FileSystemService | null = null;

  static getInstance(): FileSystemService {
    if (!FileSystemService.instance) {
      FileSystemService.instance = new FileSystemService();
    }
    return FileSystemService.instance;
  }

  get supported(): boolean {
    return localDirs().supported;
  }

  async getDirs(): Promise<LocalDirRef[]> {
    try {
      return await localDirs().savedDirs();
    } catch (err) {
      logger.error('[local-plugin] failed to get saved dirs', err);
      return [];
    }
  }

  async pickDir(): Promise<LocalDirRef | null> {
    return localDirs().pick('read');
  }

  async addDir(dir: LocalDirRef): Promise<boolean> {
    return localDirs().saveDir(dir);
  }

  /**
   * Единая точка добавления папки локального плагина: выбор через системный
   * диалог и сохранение ссылки. Используется и при подключении с главной,
   * и при добавлении папки из настроек, чтобы оба входа вели себя одинаково.
   */
  async pickAndAddFolder(): Promise<PickAndAddFolderOutcome> {
    const dir = await this.pickDir();
    if (!dir) return { status: 'cancelled', name: null };
    const added = await this.addDir(dir);
    return added ? { status: 'added', name: dir.name } : { status: 'duplicate', name: dir.name };
  }

  async forgetDir(name: string): Promise<void> {
    await localDirs().forgetDir(name);
  }

  async clearSavedDirs(): Promise<void> {
    await localDirs().clearSavedDirs();
  }

  async verifyPermission(dir: LocalDirRef): Promise<boolean> {
    const state = await localDirs().permissionState(dir);
    if (state === 'granted') return true;

    try {
      return (await localDirs().requestPermission(dir)) === 'granted';
    } catch (err) {
      logger.warn('[local-plugin] permission request needs user gesture', err);
      return false;
    }
  }

  /**
   * Рекурсивно обходит корень папки. rootPath задаёт urlPath самого корня (имя
   * папки), чтобы пути разных корней не пересекались в folderMap.
   * parentFolderId - родитель корня (виртуальный корень local). По умолчанию
   * null, что даёт самостоятельный корень.
   * includeRoot: false - не создавать folder-запись для корня, а раскрыть его
   * содержимое напрямую в parentFolderId (для безымянных корней).
   */
  async collectLibrary(
    root: LocalDirRef,
    rootFolderId: FolderId,
    folderMap: Record<string, string>,
    onProgress?: (folders: number, tracks: number) => void,
    rootPath = '',
    parentFolderId: FolderId | null = null,
    opts?: { includeRoot?: boolean },
  ): Promise<{ snapshot: PluginSnapshot; newFolderMap: Record<string, string> }> {
    const folders: PluginFolderPayload[] = [];
    const tracks: PluginTrackPayload[] = [];
    const newFolderMap: Record<string, string> = { ...folderMap };

    const walk = async (dir: LocalDirRef, parentId: FolderId | null, path: string, entries: LocalEntry[]): Promise<FolderId> => {
      const existingId = newFolderMap[path];
      const folderId: FolderId =
        existingId ? (existingId as FolderId) : path === rootPath ? rootFolderId : newFolderId();
      newFolderMap[path] = folderId;

      const fileEntries = entries
        .filter((entry): entry is Extract<LocalEntry, { isDirectory: false }> => !entry.isDirectory)
        .filter((entry) => isAudioFile(entry.name));
      const dirEntries = entries.filter(
        (entry): entry is Extract<LocalEntry, { isDirectory: true }> => entry.isDirectory,
      );

      fileEntries.sort((a, b) => compareStrings(a.name, b.name));
      dirEntries.sort((a, b) => compareStrings(a.name, b.name));

      const coverFile = fileEntries.length > 0 ? await findCoverInDirectory(dir, entries) : null;

      const isRoot = path === rootPath;
      // Безымянный корень не создаёт свою папку: его содержимое принадлежит
      // переданному родителю (виртуальному корню).
      if (!(isRoot && opts?.includeRoot === false)) {
        folders.push({
          id: folderId,
          parentId,
          name: dir.name,
          urlPath: path,
          scanState: 'scanned',
        });
      }

      for (const fileEntry of fileEntries) {
        // Метаданные угадываются по имени: содержимое файла для этого не нужно,
        // а чтение каждого трека через мост стоит дороже самого обхода.
        const guessed = guessMetadataFromFilename(fileEntry.ref.name, path.split('/').filter(Boolean).pop());
        const coverUrl = coverFile ? URL.createObjectURL(coverFile) : null;

        tracks.push({
          artist: guessed.artist,
          title: guessed.title,
          album: '',
          coverUrl,
          duration: undefined,
          codec: undefined,
          hasId3Tags: false,
          source: {
            pluginId: 'local',
            priority: 10,
            kind: 'local',
            ref: fileEntry.ref,
            folderId,
          },
        });
      }

      // Дети обходятся параллельно: обход упирается в латентность адаптера,
      // а не в процессор, поэтому последовательный await держал его простаивающим.
      await Promise.all(
        dirEntries.map((child) => {
          const childPath = path ? `${path}/${child.name}` : child.name;
          return localDirs()
            .list(child.dir)
            .then((childEntries) => walk(child.dir, folderId, childPath, childEntries));
        }),
      );

      onProgress?.(folders.length, tracks.length);

      return folderId;
    };

    await walk(root, parentFolderId, rootPath, await localDirs().list(root));

    return {
      snapshot: { folders, tracks },
      newFolderMap,
    };
  }

  async getTextFiles(dir: LocalDirRef): Promise<TextFileRef[]> {
    const entries = await localDirs().list(dir);

    return entries
      .filter((entry) => !entry.isDirectory && entry.name.toLowerCase().endsWith('.txt'))
      .map((entry) => ({
        name: entry.name,
        remotePath: '',
        path: entry.name,
      }));
  }

  async forgetDirectory(): Promise<void> {
    await this.clearSavedDirs();
  }
}

export const fileSystemService = FileSystemService.getInstance();
