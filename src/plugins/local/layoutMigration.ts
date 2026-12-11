/**
 * Миграция folderMap плагина local в формат с виртуальным корнем.
 *
 * Старый формат (несколько parentId-null корней):
 *   ''        -> id корня первого хендла,
 *   'Rock'    -> подпапка первого хендла (путь без имени хендла),
 *   'Videos'  -> корень остального хендла.
 * Новый формат (один parentId-null корень):
 *   ''               -> id виртуального корня,
 *   'Music'          -> корень каждого хендла,
 *   'Music/Rock'     -> его подпапка.
 *
 * Идентификаторы переиспользуются, поэтому связи папок, треков и downloadSpace
 * (sourceKey включает folderId) не рвутся: достаточно переставить ключи map.
 */
import { asFolderId, newFolderId, type FolderId } from '@/types/ids';

/** Ключ storage плагина: версия раскладки библиотеки. */
export const LAYOUT_VERSION_KEY = 'local:layoutVersion';

/** Версия раскладки с виртуальным корнем. */
export const LAYOUT_VERSION = 2;

export interface MigrateLayoutInput {
  /** Сохранённый folderMap (ключ -> id папки). */
  folderMap: Record<string, string>;
  /** folderMap[''] в старом формате: id корня первого хендла. */
  legacyRootId?: string;
  /** Имя хендла, чей корень лежал под ключом ''. */
  legacyRootName?: string;
  /** Имена всех подключенных хендлов. */
  handleNames: string[];
  /** Имя виртуального корня (папки-приёмника «Локальная папка»). */
  virtualRootName: string;
}

export interface MigratedLayout {
  /** Id виртуального корня (новый либо переиспользованный). */
  rootFolderId: FolderId;
  /** folderMap в новом формате (хранит id как строки — storage-совместимо). */
  folderMap: Record<string, string>;
}

/**
 * Перестраивает folderMap в формат с виртуальным корнем.
 * Идемпотентность не требуется: вызов защищён флагом LAYOUT_VERSION_KEY.
 */
export function migrateToVirtualRoot(input: MigrateLayoutInput): MigratedLayout {
  // Уже мигрировано: переиспользуем существующий виртуальный корень.
  // Безымянный legacy-корень (OPFS root): его пути уже относительны виртуального
  // корня, а id переиспользуется напрямую - префиксация пустым именем не нужна.
  if (
    input.legacyRootId &&
    (input.legacyRootName === input.virtualRootName || input.legacyRootName === '')
  ) {
    return { rootFolderId: asFolderId(input.legacyRootId), folderMap: { ...input.folderMap } };
  }

  const rootFolderId = newFolderId();
  const next: Record<string, string> = { '': rootFolderId };

  // Верхний сегмент совпадает с именем другого хендла -> путь уже полный.
  // Сегмент, равный legacyRootName, наоборот относится к первому хендлу:
  // в старом формате его корень лежал под ключом '', а его подпапки - без префикса.
  const handleNames = new Set(input.handleNames);

  for (const [path, id] of Object.entries(input.folderMap)) {
    if (path === '') continue;
    const topLevel = path.split('/')[0] ?? '';
    const isOtherHandle = handleNames.has(topLevel) && topLevel !== input.legacyRootName;
    const belongsToLegacyRoot = input.legacyRootName !== undefined && !isOtherHandle;
    // Пустое legacyRootName (OPFS root) префикс не даёт: пути уже относительны корня.
    const prefix = belongsToLegacyRoot && input.legacyRootName ? `${input.legacyRootName}/` : '';
    next[`${prefix}${path}`] = id;
  }

  // Корень первого хендла становится его child'ом под своим именем.
  if (input.legacyRootId && input.legacyRootName) {
    next[input.legacyRootName] = input.legacyRootId;
  }

  return { rootFolderId, folderMap: next };
}
