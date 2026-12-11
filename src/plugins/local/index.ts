// src/plugins/local/index.ts

import { toRaw } from 'vue';
import type { LibrarySource, PluginContext, LoadOptions } from '../types';
import type { PluginSnapshot } from '../types';
import type { FolderId } from '@/types/ids';
import { newFolderId } from '@/types/ids';
import { fileSystemService } from './FileSystemService';
import { localPersistenceService } from './persistence';
import {
  migrateToVirtualRoot,
  LAYOUT_VERSION,
  LAYOUT_VERSION_KEY,
} from './layoutMigration';
import { newTrackId, newTrackSourceId } from '@/types/ids';

const PLUGIN_ID = 'local';
const CONNECTED_KEY = 'local-connected';
const FOLDER_MAP_KEY = 'local:folderMap';
const ROOT_FOLDER_ID_KEY = 'local:rootFolderId';

/** Имя виртуального корня: единственная parentId-null папка плагина local. */
export const ROOT_FOLDER_NAME = 'Локальная папка';

const localPlugin: LibrarySource = {
  id: PLUGIN_ID,
  name: 'Локальная папка',
  icon: '📁',

  isAvailable(): boolean {
    return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  },

  isDisconnected(): boolean {
    return localStorage.getItem(CONNECTED_KEY) !== 'true';
  },

  async connect(_context: PluginContext): Promise<void> {
    if (!fileSystemService.supported) {
      throw new Error('File System Access API не поддерживается. Используйте Chrome/Edge на десктопе.');
    }
    const { status } = await fileSystemService.pickAndAddFolder();
    if (status === 'cancelled') throw new Error('cancelled');
    localStorage.setItem(CONNECTED_KEY, 'true');
  },

  async load(context: PluginContext, _options?: LoadOptions): Promise<PluginSnapshot> {
    const handles = await fileSystemService.getHandles();
    if (handles.length === 0) {
      return { folders: [], tracks: [] };
    }

    let folderMap = (await context.storage.get<Record<string, string>>(FOLDER_MAP_KEY)) ?? {};
    let rootFolderId = (await context.storage.get<FolderId>(ROOT_FOLDER_ID_KEY)) ?? newFolderId();

    // Одноразовый перевод сохранённой раскладки в формат с виртуальным корнем:
    // id папок переиспользуются, поэтому треки и downloadSpace не теряются.
    if ((await context.storage.get<number>(LAYOUT_VERSION_KEY)) !== LAYOUT_VERSION) {
      const legacyRootId = folderMap[''];
      const persisted = await localPersistenceService.load();
      if (legacyRootId !== undefined) {
        // Реальный старый формат: '' — корень первого хендла, нужен виртуальный корень.
        const migration = migrateToVirtualRoot({
          folderMap,
          legacyRootId,
          legacyRootName:
            persisted?.folders.find((folder) => folder.id === legacyRootId)?.name ?? handles[0]?.name,
          handleNames: handles.map((handle) => handle.name),
          virtualRootName: ROOT_FOLDER_NAME,
        });
        folderMap = migration.folderMap;
        rootFolderId = migration.rootFolderId;
      } else {
        // Уже новый формат или fresh: просто закрепим '' за текущим корнем.
        folderMap = { ...folderMap, '': rootFolderId };
      }
      await context.storage.set(LAYOUT_VERSION_KEY, LAYOUT_VERSION);
    }

    const newFolderMap: Record<string, string> = { ...folderMap, '': rootFolderId };

    // Виртуальный корень — единственная parentId-null папка local. Под ней лежат
    // все подключенные папки-хендлы как равноправные children, поэтому при открытии
    // local в корне видно сразу весь список подключенных папок.
    const allFolders: PluginSnapshot['folders'] = [
      {
        id: rootFolderId,
        parentId: null,
        name: ROOT_FOLDER_NAME,
        urlPath: '',
        scanState: 'scanned',
      },
    ];
    const allTracks: PluginSnapshot['tracks'] = [];

    for (const handle of handles) {
      const granted = await fileSystemService.verifyPermission(handle, 'read');
      if (!granted) continue;

      // urlPath корня-хендла — его имя: пути разных хендлов не пересекаются
      // в folderMap и не перезаписывают друг друга.
      const rootPath = handle.name;
      // Безымянный хендл (OPFS root в тестах/Firefox-фолбэке) совпадает путём ''
      // с виртуальным корнем: не создаём дубль, раскрываем содержимое в него.
      const anonymous = rootPath === '';
      const handleRootId = (newFolderMap[rootPath] as FolderId | undefined) ?? newFolderId();

      const { snapshot, newFolderMap: updatedMap } = await fileSystemService.collectLibrary(
        handle,
        handleRootId,
        newFolderMap,
        undefined,
        rootPath,
        rootFolderId,
        { includeRoot: !anonymous },
      );

      allFolders.push(...snapshot.folders);
      allTracks.push(...snapshot.tracks);
      Object.assign(newFolderMap, updatedMap);
    }

    await context.storage.set(FOLDER_MAP_KEY, newFolderMap);
    await context.storage.set(ROOT_FOLDER_ID_KEY, rootFolderId);

    const safeFolders = structuredClone(toRaw(allFolders));
    const safeTracks = structuredClone(toRaw(allTracks));

    await localPersistenceService.save({
      folders: safeFolders.map((f) => ({
        ...f,
        pluginId: PLUGIN_ID,
        trackIds: f.trackIds || [],
        scanState: 'scanned',
        scanStateUpdatedAt: Date.now(),
      })),
      tracks: safeTracks.map((t) => ({
        id: newTrackId(),
        pluginId: PLUGIN_ID,
        artist: t.artist,
        title: t.title,
        albumId: null,
        coverUrl: t.coverUrl,
        sources: [{ ...t.source, id: newTrackSourceId() }],
        metadataCandidates: [],
        duplicateTrackIds: [],
        raw: {
          artist: t.artist,
          title: t.title,
          album: t.album,
          coverUrl: t.coverUrl,
        },
        hasId3Tags: t.hasId3Tags,
        metaSource: t.metaSource,
        hasMetadataEdits: t.hasMetadataEdits,
        duration: t.duration,
        codec: t.codec,
      })),
      folderMap: newFolderMap,
      rootFolderId,
      rootFolderName: ROOT_FOLDER_NAME,
      savedAt: Date.now(),
    });

    return { folders: allFolders, tracks: allTracks };
  },

  async restoreFromCache(_context: PluginContext): Promise<PluginSnapshot | null> {
    const persisted = await localPersistenceService.load();
    if (!persisted || persisted.folders.length === 0) return null;

    return {
      folders: persisted.folders.map((f) => ({
        id: f.id as FolderId,
        parentId: f.parentId as FolderId | null,
        name: f.name,
        urlPath: f.urlPath,
        scanState: 'scanned',
        scanStateUpdatedAt: Date.now(),
      })),
      tracks: persisted.tracks.map((t) => {
        const firstSource = t.sources[0];
        if (!firstSource || firstSource.kind !== 'local') {
          throw new Error(`[local-plugin] invalid source for track "${t.title}"`);
        }
        return {
          artist: t.artist,
          title: t.title,
          album: t.raw?.album ?? '',
          coverUrl: t.coverUrl,
          duration: t.duration,
          codec: t.codec,
          hasId3Tags: t.hasId3Tags,
          metaSource: t.metaSource,
          hasMetadataEdits: t.hasMetadataEdits,
          source: {
            pluginId: PLUGIN_ID,
            priority: 10,
            kind: 'local',
            handle: firstSource.handle,
            folderId: firstSource.folderId,
          },
        };
      }),
    };
  },

  async scanFolder(_context: PluginContext, _folderId: FolderId, _options): Promise<PluginSnapshot> {
    return { folders: [], tracks: [] };
  },

  buildStreamUrl(_source): string {
    throw new Error('[local-plugin] buildStreamUrl is not supported (use handle.getFile())');
  },

  canDownload: false,

  async disconnect(context: PluginContext): Promise<void> {
    localStorage.removeItem(CONNECTED_KEY);
    context.writer.removeBySource(PLUGIN_ID);
    await localPersistenceService.clear();
    await fileSystemService.clearHandles();
    await context.storage.clear();
  },
};

export default localPlugin;
