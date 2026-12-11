// src/services/streamSearch/session.ts
//
// Модульное хранилище незавершённой поисковой сессии. Позволяет закрыть модалку
// (cancel или частичное применение) и при следующем открытии восстановить
// ненайденные треки и невыбранные совпадения.

import { ref } from 'vue';
import type { TrackMatch } from './match';

export interface StreamSearchSession {
  matches: TrackMatch[];
  selectedIds: string[];
  pendingTrackIds: string[];
  selectedPluginIds: string[];
}

export const streamSearchSession = ref<StreamSearchSession | null>(null);

export function saveSession(session: StreamSearchSession): void {
  streamSearchSession.value = session;
}

export function clearSession(): void {
  streamSearchSession.value = null;
}
