// src/plugins/shared/movePicker.model.ts

import type { FolderRef } from '@/types/folder';
import type { FolderId } from '@/types/ids';

/**
 * Узел дерева перемещения. Формируется из полного списка папок плагина;
 * сам объект перемещения и его потомки сохраняются в дереве, но помечаются
 * disabled-причинами (см. `disabledReason`).
 */
export interface MovePickerNode {
  folder: FolderRef;
  children: MovePickerNode[];
}

export interface MovePickerModel {
  /** Корни деревьев (parentId === null). */
  roots: MovePickerNode[];
  /** Причина недоступности узла для выбора. Ключ — FolderId. */
  disabledReason: Map<FolderId, string>;
}

export const MOVE_PICKER_REASON = {
  /** Узел — сам объект перемещения. */
  SELF: 'объект перемещения',
  /** Узел — потомок объекта перемещения (переместить внутрь себя нельзя). */
  DESCENDANT: 'внутри перемещаемой папки',
  /** Узел — текущий родитель объекта перемещения (уже здесь). */
  CURRENT_PARENT: 'уже здесь',
} as const;

/**
 * Строит полную иерархию папок плагина и помечает недоступные узлы.
 *
 * Поведение:
 * - Дерево НЕ вырезает поддерево `excludeId`: полная структура остаётся
 *   видимой, а запрещённые узлы получают причину в `disabledReason`.
 * - `currentParentId` (родитель перемещаемой папки) тоже недоступен.
 * - Папки, чей родитель отсутствует в `folders` (битые данные или сироты
 *   после фильтрации), поднимаются в `roots`, чтобы не терять ветку.
 *
 * @param folders       Полный список папок плагина из library.
 * @param excludeId     Идентификатор перемещаемой папки; для файлов — null.
 * @param currentParentId Родитель перемещаемой папки; null — если неизвестен.
 */
export function buildMovePickerModel(
  folders: FolderRef[],
  excludeId: FolderId | null,
  currentParentId: FolderId | null,
): MovePickerModel {
  const byId = new Map<FolderId, FolderRef>();
  for (const f of folders) byId.set(f.id, f);

  const childrenOf = new Map<FolderId, FolderRef[]>();
  for (const f of folders) {
    if (f.parentId === null) continue;
    let bucket = childrenOf.get(f.parentId);
    if (!bucket) {
      bucket = [];
      childrenOf.set(f.parentId, bucket);
    }
    bucket.push(f);
  }

  // Идентифицируем поддерево excludeId (включая сам узел), чтобы пометить disabled.
  const excludedSubtree = new Set<FolderId>();
  if (excludeId) {
    const stack: FolderId[] = [excludeId];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (excludedSubtree.has(id)) continue;
      excludedSubtree.add(id);
      const kids = childrenOf.get(id);
      if (kids) for (const k of kids) stack.push(k.id);
    }
  }

  const disabledReason = new Map<FolderId, string>();
  for (const id of excludedSubtree) {
    disabledReason.set(id, id === excludeId ? MOVE_PICKER_REASON.SELF : MOVE_PICKER_REASON.DESCENDANT);
  }
  if (currentParentId && !disabledReason.has(currentParentId)) {
    disabledReason.set(currentParentId, MOVE_PICKER_REASON.CURRENT_PARENT);
  }

  const buildNode = (folder: FolderRef): MovePickerNode => {
    const kids = childrenOf.get(folder.id) ?? [];
    return { folder, children: kids.map(buildNode) };
  };

  const roots: MovePickerNode[] = [];
  for (const f of folders) {
    const parentKnown = f.parentId !== null && byId.has(f.parentId);
    if (f.parentId === null || !parentKnown) {
      roots.push(buildNode(f));
    }
  }

  return { roots, disabledReason };
}
