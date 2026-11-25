// src/plugins/yandexSelf/extension.spec.ts

import { describe, expect, it, vi } from 'vitest';
import type { FolderRef } from '@/types/folder';
import { newFolderId } from '@/types/ids';

// extension импортирует сервисы/модалку — мокаем, чтобы не тянуть рантайм приложения.
vi.mock('@/services/ui/ModalService', () => ({
  modalService: { show: vi.fn().mockResolvedValue(null) },
}));
vi.mock('./YandexSelfService', () => ({
  yandexSelfService: { createFolder: vi.fn() },
}));
vi.mock('../registry', () => ({ loadPlugin: vi.fn() }));
vi.mock('../context', () => ({ createPluginContext: vi.fn() }));

import extension from './extension';

function folder(partial: Partial<FolderRef>): FolderRef {
  return {
    id: 'f1',
    name: 'logii.2024',
    urlPath: 'logii.2024',
    pluginId: 'yandex-self',
    parentId: null,
    ...partial,
  } as FolderRef;
}

function createSeasonShouldShow(f: FolderRef): boolean {
  const action = extension.folderActions?.find((a) => a.id === 'create-season');
  if (!action) throw new Error('create-season action not found');
  return action.shouldShow(f);
}

describe('yandexSelf extension: create-season shouldShow', () => {
  it('показывает на корневой папке плагина (parentId === null)', () => {
    expect(createSeasonShouldShow(folder({ parentId: null, urlPath: '' }))).toBe(true);
  });

  it('не показывает на папке-сезоне (дочерняя)', () => {
    expect(createSeasonShouldShow(folder({ parentId: newFolderId(), name: 'logii.2024', urlPath: 'logii.2024' }))).toBe(false);
  });

  it('не показывает на авторе/подпапке (дочерняя, не logii)', () => {
    expect(createSeasonShouldShow(folder({ parentId: newFolderId(), name: 'userA', urlPath: 'logii.2024/userA' }))).toBe(false);
  });

  it('не показывает на чужом плагине даже в корне', () => {
    expect(createSeasonShouldShow(folder({ pluginId: 'yandex', parentId: null }))).toBe(false);
  });
});
