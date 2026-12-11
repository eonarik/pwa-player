import { describe, expect, it } from 'vitest';
import { migrateToVirtualRoot, LAYOUT_VERSION_KEY, LAYOUT_VERSION } from './layoutMigration';

describe('plugins/local/layoutMigration', () => {
  describe('migrateToVirtualRoot', () => {
    it('должен добавить пустой виртуальный корень в начало map', () => {
      const input = {
        folderMap: { '': 'root1', 'Music': 'music1', 'Music/Rock': 'rock1' },
        legacyRootId: 'root1',
        legacyRootName: 'Music',
        handleNames: ['Music', 'Videos'],
        virtualRootName: 'Локальная папка',
      };
      const result = migrateToVirtualRoot(input);
      expect(Object.keys(result.folderMap)[0]).toBe('');
      expect(result.folderMap['']).toBeDefined();
      expect(result.folderMap['']).not.toBe('root1');
    });

    it('должен переиспользовать legacyRootId как child под именем хендла', () => {
      const input = {
        folderMap: { '': 'root1', 'Rock': 'rock1' },
        legacyRootId: 'root1',
        legacyRootName: 'Music',
        handleNames: ['Music', 'Videos'],
        virtualRootName: 'Локальная папка',
      };
      const result = migrateToVirtualRoot(input);
      expect(result.folderMap['Music']).toBe('root1');
      expect(result.folderMap['Music/Rock']).toBe('rock1');
    });

    it('должен сохранить пути других хендлов без префикса', () => {
      const input = {
        folderMap: { '': 'root1', 'Music': 'music1', 'Music/Rock': 'rock1', 'Videos': 'vid1', 'Videos/Clips': 'clip1' },
        legacyRootId: 'root1',
        legacyRootName: 'Music',
        handleNames: ['Music', 'Videos'],
        virtualRootName: 'Локальная папка',
      };
      const result = migrateToVirtualRoot(input);
      expect(result.folderMap['Videos']).toBe('vid1');
      expect(result.folderMap['Videos/Clips']).toBe('clip1');
    });

    it('должен переиспользовать виртуальный корень если формат уже новый', () => {
      const existingId = 'virtual-1';
      const input = {
        folderMap: { '': existingId, 'Music': 'music1', 'Videos': 'vid1' },
        legacyRootId: existingId,
        legacyRootName: 'Локальная папка',
        handleNames: ['Music', 'Videos'],
        virtualRootName: 'Локальная папка',
      };
      const result = migrateToVirtualRoot(input);
      expect(result.rootFolderId).toBe(existingId);
      expect(result.folderMap).toEqual(input.folderMap);
    });

    it('должен префиксовать относительные пути старого корня', () => {
      const input = {
        folderMap: { '': 'root1', 'Rock': 'rock1', 'Pop': 'pop1', 'Videos': 'vid1' },
        legacyRootId: 'root1',
        legacyRootName: 'Music',
        handleNames: ['Music', 'Videos'],
        virtualRootName: 'Локальная папка',
      };
      const result = migrateToVirtualRoot(input);
      expect(result.folderMap['Music']).toBe('root1');
      expect(result.folderMap['Music/Rock']).toBe('rock1');
      expect(result.folderMap['Music/Pop']).toBe('pop1');
      expect(result.folderMap['Videos']).toBe('vid1');
    });

    it('не должен префиксовать пути при неизвестном legacyRootName', () => {
      const input = {
        folderMap: { '': 'root1', 'Rock': 'rock1', 'Videos': 'vid1' },
        legacyRootId: 'root1',
        legacyRootName: undefined,
        handleNames: ['Music', 'Videos'],
        virtualRootName: 'Локальная папка',
      };
      const result = migrateToVirtualRoot(input);
      // Без legacyRootName префикс не ставится, но rootId сохраняется.
      expect(result.folderMap['Rock']).toBe('rock1');
      expect(result.folderMap['Videos']).toBe('vid1');
    });

    it('должен создавать пустой map при пустом input', () => {
      const input = {
        folderMap: {},
        handleNames: ['Music'],
        virtualRootName: 'Локальная папка',
      };
      const result = migrateToVirtualRoot(input);
      expect(result.folderMap).toEqual({ '': expect.any(String) });
    });

    it('должен различать хендл и одноименную подпапку внутри него', () => {
      const input = {
        folderMap: { '': 'root1', 'Music': 'music1', 'Music/Rock': 'rock1' },
        legacyRootId: 'root1',
        legacyRootName: 'Music',
        handleNames: ['Music'],
        virtualRootName: 'Локальная папка',
      };
      const result = migrateToVirtualRoot(input);
      expect(result.folderMap['Music']).toBe('root1');
      expect(result.folderMap['Music/Music']).toBe('music1');
      expect(result.folderMap['Music/Music/Rock']).toBe('rock1');
    });

    it('безымянный legacy-корень переиспользует id без префиксации путей', () => {
      const input = {
        folderMap: { '': 'root1', 'Music': 'music1', 'Music/Rock': 'rock1' },
        legacyRootId: 'root1',
        legacyRootName: '',
        handleNames: [''],
        virtualRootName: 'Локальная папка',
      };
      const result = migrateToVirtualRoot(input);
      expect(result.rootFolderId).toBe('root1');
      expect(result.folderMap).toEqual(input.folderMap);
    });

    it('безымянный legacy-корень без id не создаёт ключей со слэшем', () => {
      const input = {
        folderMap: { 'Music': 'music1' },
        legacyRootName: '',
        handleNames: [''],
        virtualRootName: 'Локальная папка',
      };
      const result = migrateToVirtualRoot(input);
      expect(result.folderMap['Music']).toBe('music1');
      expect(result.folderMap['/Music']).toBeUndefined();
      expect(result.folderMap['']).toBe(result.rootFolderId);
    });
  });

  it('LAYOUT_VERSION должен быть равен 2', () => {
    expect(LAYOUT_VERSION).toBe(2);
  });

  it('LAYOUT_VERSION_KEY должен быть корректным ключом storage', () => {
    expect(LAYOUT_VERSION_KEY).toBe('local:layoutVersion');
  });
});
