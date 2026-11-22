// src/utils/trackMatch.ts

import type { Track } from '@/types/track';

/**
 * Проверяет, что у существующего трека artist и title строго совпадают
 * с incoming (trim + lowercase, без схлопывания диакритики).
 *
 * Отличается от isStrictMatch (TrackMerger/utils) более грубой нормализацией:
 * здесь нет NFC и stripDiacritics. Используется в history/dislikes как
 * быстрая проверка «можно ли пропустить merge/apply» — если artist и title
 * равны буквально, merge гарантированно вернёт merged-strict.
 */
export function isStrictSameTrack(existing: Track, incoming: Track): boolean {
  const existingArtist = (existing.artist || '').trim().toLowerCase();
  const incomingArtist = (incoming.artist || '').trim().toLowerCase();
  if (existingArtist !== incomingArtist) return false;

  const existingTitle = (existing.title || '').trim().toLowerCase();
  const incomingTitle = (incoming.title || '').trim().toLowerCase();
  return existingTitle === incomingTitle;
}
