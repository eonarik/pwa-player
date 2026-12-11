// src/services/library/TrackMerger/TrackMerger.spec.ts

import { describe, it, expect } from 'vitest';
import { merge, buildLibraryIndex, type MergeContext } from './index';
import type { Track } from '@/types/track';
import type { PluginTrackPayload } from '@/types/plugin';
import { newTrackId, newTrackSourceId } from '@/types/ids';

function makeExistingTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: newTrackId(),
    pluginId: 'local',
    artist: 'Artist A',
    title: 'Track 1',
    albumId: null,
    coverUrl: null,
    sources: [
      {
        id: newTrackSourceId(),
        pluginId: 'local',
        priority: 10,
        kind: 'local',
        handle: { name: 'track1.mp3' } as FileSystemFileHandle,
        folderId: 'folder1' as any,
      },
    ],
    metadataCandidates: [],
    duplicateTrackIds: [],
    raw: null,
    hasId3Tags: true,
    ...overrides,
  };
}

function makeIncomingPayload(overrides: Partial<PluginTrackPayload> = {}): PluginTrackPayload {
  return {
    artist: 'Artist A',
    title: 'Track 2',
    album: '',
    coverUrl: null,
    hasId3Tags: true,
    source: {
      pluginId: 'local',
      priority: 10,
      kind: 'local',
      handle: { name: 'track2.mp3' } as FileSystemFileHandle,
      folderId: 'folder1' as any,
    },
    ...overrides,
  };
}

describe('TrackMerger', () => {
  describe('Создание нового трека (created)', () => {
    it('НЕ должен склеивать сильно разные треки (разные артисты)', () => {
      const existing = makeExistingTrack({ artist: 'Portishead', title: 'Glory Box' });
      const incoming = makeIncomingPayload({ artist: 'Radiohead', title: 'Creep' });

      const ctx: MergeContext = {
        libraryIndex: buildLibraryIndex([existing]),
        existingAlbums: [],
        threshold: 0.75,
      };
      const result = merge(incoming, ctx);

      expect(result.action).toBe('created');
      expect(result.matchedTrackId).toBeNull();
      expect(result.track.title).toBe('Creep');
      expect(result.track.sources).toHaveLength(1);
    });

    it('НЕ должен склеивать "Song" и "Song (Remaster)" как strict (но создаст linked-duplicate)', () => {
      const existing = makeExistingTrack({ artist: 'The Beatles', title: 'Song' });
      const incoming = makeIncomingPayload({ artist: 'The Beatles', title: 'Song (Remaster)' });

      const ctx: MergeContext = {
        libraryIndex: buildLibraryIndex([existing]),
        existingAlbums: [],
        threshold: 0.75,
      };
      const result = merge(incoming, ctx);

      // Разные title → strict не срабатывает. Score проходит — linked-duplicate.
      expect(result.action).toBe('linked-duplicate');
      expect(result.matchedTrackId).toBe(existing.id);
      expect(result.track.duplicateTrackIds).toHaveLength(1);
      expect(result.track.duplicateTrackIds).toContain(existing.id);
    });
  });

  describe('Строгий мёрж (merged-strict)', () => {
    it('ДОЛЖЕН склеивать идентичные треки и добавлять source', () => {
      const existing = makeExistingTrack({ artist: 'Radiohead', title: 'Creep' });
      const incoming = makeIncomingPayload({ artist: 'Radiohead', title: 'Creep' });

      const ctx: MergeContext = {
        libraryIndex: buildLibraryIndex([existing]),
        existingAlbums: [],
        threshold: 0.75,
      };
      const result = merge(incoming, ctx);

      expect(result.action).toBe('merged-strict');
      expect(result.matchedTrackId).toBe(existing.id);
      expect(result.track.sources).toHaveLength(2);
    });

    it('НЕ ДОЛЖЕН добавлять дубликат source', () => {
      const existing = makeExistingTrack({ artist: 'Radiohead', title: 'Creep' });
      const incoming = makeIncomingPayload({
        artist: 'Radiohead',
        title: 'Creep',
        source: existing.sources[0] as any,
      });

      const ctx: MergeContext = {
        libraryIndex: buildLibraryIndex([existing]),
        existingAlbums: [],
        threshold: 0.75,
      };
      const result = merge(incoming, ctx);

      expect(result.action).toBe('merged-strict');
      expect(result.track.sources).toHaveLength(1);
    });
  });

  describe('Связывание дубликатов (linked-duplicate)', () => {
    it('НЕ ДОЛЖЕН отправлять "Karma Polise" в duplicateTrackIds', () => {
      const existing = makeExistingTrack({ artist: 'Radiohead', title: 'Karma Police' });
      const incoming = makeIncomingPayload({ artist: 'Radiohead', title: 'Karma Polise' });

      const ctx: MergeContext = {
        libraryIndex: buildLibraryIndex([existing]),
        existingAlbums: [],
        threshold: 0.75,
      };
      const result = merge(incoming, ctx);

      // Опечатка — это новый трек по строгим правилам
      expect(result.action).toBe('created');
      expect(result.matchedTrackId).toBeNull();
    });

    it('НЕ ДОЛЖЕН отправлять "Track 2" в duplicateTrackIds (разные тайтлы)', () => {
      const existing = makeExistingTrack({ artist: 'Artist A', title: 'Track 1' });
      const incoming = makeIncomingPayload({ artist: 'Artist A', title: 'Track 2' });

      const ctx: MergeContext = {
        libraryIndex: buildLibraryIndex([existing]),
        existingAlbums: [],
        threshold: 0.75,
      };
      const result = merge(incoming, ctx);

      expect(result.action).toBe('created');
      expect(result.matchedTrackId).toBeNull();
    });

    it('ДОЛЖЕН связать "Song" и "Song (Remaster)" через duplicateTrackIds', () => {
      const existing = makeExistingTrack({ artist: 'The Beatles', title: 'Song' });
      const incoming = makeIncomingPayload({ artist: 'The Beatles', title: 'Song (Remaster)' });

      const ctx: MergeContext = {
        libraryIndex: buildLibraryIndex([existing]),
        existingAlbums: [],
        threshold: 0.75,
      };
      const result = merge(incoming, ctx);

      // "song" — подстрока "song (remaster)" → дубликат
      expect(result.action).toBe('linked-duplicate');
      expect(result.matchedTrackId).toBe(existing.id);
      expect(result.track.duplicateTrackIds).toEqual([existing.id]);
      expect(result.track.metadataCandidates).toHaveLength(0);
    });
  });

  describe('Исключение из слияния (excludeFromMerge)', () => {
    it('НЕ ДОЛЖЕН связывать soft-match с исключённым треком', () => {
      const existing = makeExistingTrack({
        artist: 'The Beatles',
        title: 'Song',
        excludeFromMerge: true,
      });
      const incoming = makeIncomingPayload({ artist: 'The Beatles', title: 'Song (Remaster)' });

      const ctx: MergeContext = {
        libraryIndex: buildLibraryIndex([existing]),
        existingAlbums: [],
        threshold: 0.75,
      };
      const result = merge(incoming, ctx);

      // Без флага эта пара дала бы linked-duplicate — флаг отменяет связь
      expect(result.action).toBe('created');
      expect(result.matchedTrackId).toBeNull();
      expect(result.track.duplicateTrackIds).toEqual([]);
    });

    it('НЕ ДОЛЖЕН влиять на строгий мёрж: идентичный трек всё равно склеивается', () => {
      const existing = makeExistingTrack({
        artist: 'Radiohead',
        title: 'Creep',
        excludeFromMerge: true,
      });
      const incoming = makeIncomingPayload({ artist: 'Radiohead', title: 'Creep' });

      const ctx: MergeContext = {
        libraryIndex: buildLibraryIndex([existing]),
        existingAlbums: [],
        threshold: 0.75,
      };
      const result = merge(incoming, ctx);

      // Флаг отменяет только предложение склейки дубликатов (soft-match),
      // строгий мёрж одного и того же файла не затрагивает
      expect(result.action).toBe('merged-strict');
      expect(result.matchedTrackId).toBe(existing.id);
    });
  });
});
