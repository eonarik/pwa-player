// src/services/persistence/DislikesPersistenceService.ts

import type { TrackId } from '@/types/ids';
import { createDebouncedPersistence } from './createDebouncedPersistence';

const DISLIKES_KEY = 'player:dislikes';

export interface PersistedDislikeEntry {
  trackId: TrackId;
  dislikedAt: number;
}

const { save, saveNow, flush, load, clear } = createDebouncedPersistence<PersistedDislikeEntry>(DISLIKES_KEY, 500);

export class DislikesPersistenceService {
  private static instance: DislikesPersistenceService | null = null;

  static getInstance(): DislikesPersistenceService {
    if (!DislikesPersistenceService.instance) {
      DislikesPersistenceService.instance = new DislikesPersistenceService();
    }
    return DislikesPersistenceService.instance;
  }

  save(entries: PersistedDislikeEntry[]): void {
    save(entries);
  }

  async saveNow(entries: PersistedDislikeEntry[]): Promise<void> {
    await saveNow(entries);
  }

  async flush(): Promise<void> {
    await flush();
  }

  async load(): Promise<PersistedDislikeEntry[] | null> {
    return load();
  }

  async clear(): Promise<void> {
    await clear();
  }
}

export const dislikesPersistenceService = DislikesPersistenceService.getInstance();
