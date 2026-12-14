// src/types/persistence.ts

import type { Track } from './track';

/**
 * Для персистентности сохраняем Track как есть.
 * Токен в sources[].ref переживает structuredClone — idb-keyval умеет.
 */
export type PersistedTrack = Track;

export interface PersistedState {
  tracks: PersistedTrack[];
  currentIndex: number;
  volume: number;
  muted: boolean;
  repeatMode: 'off' | 'one' | 'all';
  shuffle: boolean;
  savedAt: number;
}

export interface PersistedPlayback {
  currentTime: number;
  trackId: string | null;
  savedAt: number;
}
