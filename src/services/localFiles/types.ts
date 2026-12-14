// src/services/localFiles/types.ts

import type { LocalDirRef, LocalFileRef, LocalPermissionState } from '@/types/localRef';

/**
 * Контракт работы с локальным хранилищем.
 *
 * Ядро и плагины говорят только на этом языке: ни `FileSystemDirectoryHandle`,
 * ни SAF-объектов в сигнатурах быть не должно. Реализаций две - FSA (браузер)
 * и SAF (Android), выбор делает реестр в `./index`.
 */

/** Идентификатор адаптера. */
export type LocalFsProvider = 'fsa' | 'saf';

/**
 * Запись в листинге папки.
 *
 * `size` есть только у файлов и не обязателен: провайдер может его не отдать.
 * Поле нужно, чтобы обход библиотеки не читал файлы ради одного размера.
 */
export type LocalEntry =
  | { name: string; isDirectory: false; ref: LocalFileRef; size?: number }
  | { name: string; isDirectory: true; dir: LocalDirRef };

/**
 * Потоковый писатель файла.
 *
 * Нужен, чтобы скачивание не буферизовало весь файл в памяти: байты пишутся
 * по мере поступления из сети.
 */
export interface LocalFileWriter {
  write(chunk: Uint8Array): Promise<void>;
  /** Закрывает файл и отдаёт ссылку на созданный файл. */
  close(): Promise<LocalFileRef>;
  /** Прерывает запись и удаляет недописанный файл. */
  abort(): Promise<void>;
}

export interface LocalDirApi {
  readonly id: LocalFsProvider;

  /** Адаптер способен работать с папками на текущей платформе. */
  readonly supported: boolean;

  /**
   * Ссылку выдал ли этот адаптер.
   *
   * Нужна при восстановлении из персистенса: ссылка могла остаться от другого
   * адаптера (смена платформы, миграция браузера в APK), и такую надо
   * отбрасывать, а не отдавать в `list`.
   */
  canHandleDir(dir: LocalDirRef): boolean;

  /**
   * Просит пользователя выбрать папку. Возвращает null при отмене.
   * На веб-платформе открывает системный диалог.
   */
  pick(mode: 'read' | 'readwrite'): Promise<LocalDirRef | null>;

  /** Непосредственные дети папки, без рекурсии. */
  list(dir: LocalDirRef): Promise<LocalEntry[]>;

  /** Возвращает подкаталог по относительному пути, создавая его при необходимости. */
  ensureDir(dir: LocalDirRef, relativePath: string): Promise<LocalDirRef>;

  /** Возвращает подкаталог по относительному пути или null, если его нет. Не создаёт. */
  getDir(dir: LocalDirRef, relativePath: string): Promise<LocalDirRef | null>;

  /** Открывает писатель файла по относительному пути внутри папки. */
  createWriter(dir: LocalDirRef, relativePath: string): Promise<LocalFileWriter>;

  /** Удаляет файл по относительному пути внутри папки. */
  removeFile(dir: LocalDirRef, relativePath: string): Promise<void>;

  /** Читает состояние доступа. Не запрашивает диалог. */
  permissionState(dir: LocalDirRef): Promise<LocalPermissionState>;

  /** Запрашивает доступ. На веб-платформе требует user gesture. */
  requestPermission(dir: LocalDirRef): Promise<LocalPermissionState>;

  /**
   * Папки, выданные этим адаптером и сохранённые для повторного использования.
   * Хранение принадлежит адаптеру: токен переживает перезагрузку только
   * средствами адаптера (FSA-хендл в IDB, uri в нативном сторе).
   */
  savedDirs(): Promise<LocalDirRef[]>;

  /** Сохраняет папку. false — папка с таким именем уже сохранена. */
  saveDir(dir: LocalDirRef): Promise<boolean>;

  /** Убирает папку из сохранённых. */
  forgetDir(name: string): Promise<void>;

  /** Забывает все сохранённые папки. */
  clearSavedDirs(): Promise<void>;
}

export interface LocalFileApi {
  readonly id: LocalFsProvider;

  /** Ссылку выдал ли этот адаптер. */
  canHandle(ref: LocalFileRef): boolean;

  /** Читает файл целиком. */
  read(ref: LocalFileRef): Promise<File>;
}
