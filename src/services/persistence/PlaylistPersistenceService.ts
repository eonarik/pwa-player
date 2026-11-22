// src/services/persistence/PlaylistPersistenceService.ts

import type { Playlist } from '@/types/collection';
import { createDebouncedPersistence } from './createDebouncedPersistence';

const PLAYLISTS_KEY = 'player:playlists';

const { save, saveNow, flush, load, clear } = createDebouncedPersistence<Playlist>(PLAYLISTS_KEY, 500, 'playlists');

export class PlaylistPersistenceService {
  private static instance: PlaylistPersistenceService | null = null;

  static getInstance(): PlaylistPersistenceService {
    if (!PlaylistPersistenceService.instance) {
      PlaylistPersistenceService.instance = new PlaylistPersistenceService();
    }
    return PlaylistPersistenceService.instance;
  }

  save(playlists: Playlist[]): void {
    save(playlists);
  }

  async saveNow(playlists: Playlist[]): Promise<void> {
    await saveNow(playlists);
  }

  async flush(): Promise<void> {
    await flush();
  }

  async load(): Promise<Playlist[] | null> {
    return load();
  }

  async clear(): Promise<void> {
    await clear();
  }
}

export const playlistPersistenceService = PlaylistPersistenceService.getInstance();
