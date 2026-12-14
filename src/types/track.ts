// src/types/track.ts

import type { AlbumId, FolderId, TrackId, TrackSourceId } from './ids';
import type { RawMetadata, MetadataCandidate } from './metadata';
import type { LocalFileRef } from './localRef';

export type TrackSourceKind = 'local' | 'cloud' | 'streaming';

export type MetadataSource = 'manual' | 'auto' | 'file' | 'filename';

interface TrackSourceBase {
  id: TrackSourceId;
  pluginId: string;
  priority: number;
}

export interface LocalTrackSource extends TrackSourceBase {
  kind: 'local';
  /**
   * Ссылка на локальный файл. Тело принадлежит адаптеру локального хранилища
   * (см. `src/services/localFiles`): ядро передаёт её как непрозрачный токен.
   */
  ref: LocalFileRef;
  /**
   * Папка-источник (облако, из которого скачан файл). Отсутствует у офлайн-копий
   * стриминговых треков: файл лежит в downloadSpace, но папки облака у него нет.
   */
  folderId?: FolderId;
  relativePath?: string;
}

export interface CloudTrackSource extends TrackSourceBase {
  kind: 'cloud';
  remotePath: string;
  folderId: FolderId;
}

export interface StreamingTrackSource extends TrackSourceBase {
  kind: 'streaming';
  url: string;
}

export type TrackSource = LocalTrackSource | CloudTrackSource | StreamingTrackSource;

export interface Track {
  id: TrackId;

  /** Плагин «первого» (приоритетного) источника — для UI-удобства. */
  pluginId: string;

  // --- Домен ---
  artist: string;
  title: string;
  albumId: AlbumId | null;
  coverUrl: string | null;

  // --- Источники ---
  sources: TrackSource[];
  metadataCandidates: MetadataCandidate[];

  /**
   * Ссылки на треки-дубликаты из библиотеки (другая папка/источник, похожая
   * сигнатура artist/title). Связь симметричная: если A в списке у B, то и B
   * в списке у A. Основной трек выбирает пользователь в модалке «Похожие
   * треки», после слияния ссылки удаляются вместе с дублем.
   */
  duplicateTrackIds: TrackId[];

  // --- Первичные метаданные (для сброса) ---
  raw: RawMetadata | null;

  // --- Флаги ---
  hasId3Tags: boolean;

  /**
   * Флаг, указывающий, что метаданные были изменены (вручную, авто или из файла).
   * Если true — показываем кнопку "Удалить метаданные".
   */
  hasMetadataEdits?: boolean;

  /** Откуда взяты текущие метаданные (для отладки и UI). */
  metaSource?: MetadataSource;

  // --- Метаданные для UI ---
  duration?: number;
  codec?: string;
  trackNumber?: number;
  year?: number;
  genre?: string;

  /**
   * Пользователь отказался от слияния с этим треком (модалка метаданных).
   * Мержер не связывает такой трек с другими: он остаётся отдельным.
   */
  excludeFromMerge?: boolean;
}
