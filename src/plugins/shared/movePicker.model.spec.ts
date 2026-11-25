// src/plugins/shared/movePicker.model.spec.ts

import { describe, expect, it } from 'vitest';
import type { FolderRef } from '@/types/folder';
import { newFolderId } from '@/types/ids';
import { buildMovePickerModel, MOVE_PICKER_REASON } from './movePicker.model';

function folder(name: string, parentId: FolderRef['parentId'], urlPath = name): FolderRef {
  return {
    id: newFolderId(),
    pluginId: 'yandex',
    name,
    parentId,
    urlPath,
    trackIds: [],
    files: [],
    scanState: 'scanned',
    scanStateUpdatedAt: 0,
  };
}

/** Собирает urlPath всех узлов дерева (для проверки полноты). */
function flatten(model: ReturnType<typeof buildMovePickerModel>): string[] {
  const out: string[] = [];
  const walk = (nodes: ReturnType<typeof buildMovePickerModel>['roots']): void => {
    for (const n of nodes) {
      out.push(n.folder.urlPath);
      walk(n.children);
    }
  };
  walk(model.roots);
  return out;
}

describe('buildMovePickerModel', () => {
  it('строит полное дерево: корни и глубокие потомки присутствуют', () => {
    const root = folder('root', null, '');
    const music = folder('music', root.id);
    const hasTracks = folder('has tracks', music.id);
    const one = folder('1', music.id);
    const two = folder('2', one.id);

    const model = buildMovePickerModel([root, music, hasTracks, one, two], null, null);

    expect(flatten(model)).toEqual(expect.arrayContaining(['', 'music', 'has tracks', '1', '2']));
    expect(model.disabledReason.size).toBe(0);
  });

  it('помечает объект перемещения и его поддерево (не вырезает из дерева)', () => {
    const root = folder('root', null, '');
    const music = folder('music', root.id);
    const one = folder('1', music.id);
    const two = folder('2', one.id);

    const model = buildMovePickerModel([root, music, one, two], one.id, null);

    // Дерево осталось полным.
    expect(flatten(model)).toEqual(expect.arrayContaining(['', 'music', '1', '2']));
    expect(model.disabledReason.get(one.id)).toBe(MOVE_PICKER_REASON.SELF);
    expect(model.disabledReason.get(two.id)).toBe(MOVE_PICKER_REASON.DESCENDANT);
  });

  it('помечает текущего родителя как «уже здесь»', () => {
    const root = folder('root', null, '');
    const music = folder('music', root.id);
    const one = folder('1', music.id);

    const model = buildMovePickerModel([root, music, one], one.id, music.id);

    expect(model.disabledReason.get(music.id)).toBe(MOVE_PICKER_REASON.CURRENT_PARENT);
    expect(model.disabledReason.get(root.id)).toBeUndefined();
  });

  it('для файла (excludeId=null) помечает только текущую папку', () => {
    const root = folder('root', null, '');
    const music = folder('music', root.id);

    const model = buildMovePickerModel([root, music], null, music.id);

    expect(model.disabledReason.get(music.id)).toBe(MOVE_PICKER_REASON.CURRENT_PARENT);
    expect(model.disabledReason.size).toBe(1);
  });

  it('не теряет сирот, чей родитель отсутствует в списке', () => {
    const orphan = folder('orphan', newFolderId(), 'orphan');

    const model = buildMovePickerModel([orphan], null, null);

    expect(model.roots.map((n) => n.folder.urlPath)).toContain('orphan');
  });
});
