// src/services/persistence/HistoryPersistenceService.ts

import type { TrackId } from '@/types/ids';
import { createDebouncedPersistence } from './createDebouncedPersistence';

const HISTORY_KEY = 'player:history';

export interface PersistedHistoryEntry {
  trackId: TrackId;
  playedAt: number;
}

const { save, saveNow, flush, load, clear } = createDebouncedPersistence<PersistedHistoryEntry>(HISTORY_KEY, 500);

export class HistoryPersistenceService {
  private static instance: HistoryPersistenceService | null = null;

  static getInstance(): HistoryPersistenceService {
    if (!HistoryPersistenceService.instance) {
      HistoryPersistenceService.instance = new HistoryPersistenceService();
    }
    return HistoryPersistenceService.instance;
  }

  save(entries: PersistedHistoryEntry[]): void {
    save(entries);
  }

  async saveNow(entries: PersistedHistoryEntry[]): Promise<void> {
    await saveNow(entries);
  }

  async flush(): Promise<void> {
    await flush();
  }

  async load(): Promise<PersistedHistoryEntry[] | null> {
    return load();
  }

  async clear(): Promise<void> {
    await clear();
  }
}

export const historyPersistenceService = HistoryPersistenceService.getInstance();
