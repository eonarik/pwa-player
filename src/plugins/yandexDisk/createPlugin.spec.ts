// src/plugins/yandexDisk/createPlugin.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginContext } from '../types';
import type { IYandexService } from './types';

const h = vi.hoisted(() => ({
  storage: {
    load: vi.fn(async () => undefined),
    clear: vi.fn(async () => undefined),
    flush: vi.fn(async () => undefined),
    getPathMap: vi.fn(() => ({})),
    setPathMap: vi.fn(),
    getFoldersCache: vi.fn((): unknown => null),
    setFoldersCache: vi.fn(),
    mergeFoldersCache: vi.fn(() => []),
  },
}));

vi.mock('./storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./storage')>();
  return { ...actual, createPluginStorage: () => h.storage };
});

const { createYandexPlugin } = await import('./createPlugin');

const PLUGIN_ID = 'yandex-self';

function makeContext(): { context: PluginContext; removeBySource: ReturnType<typeof vi.fn> } {
  const removeBySource = vi.fn(async () => undefined);
  return { context: { writer: { removeBySource } } as unknown as PluginContext, removeBySource };
}

function makePlugin(service: IYandexService) {
  return createYandexPlugin({ id: PLUGIN_ID, name: 'Логии', icon: 'x', service });
}

beforeEach(() => {
  h.storage.load.mockClear();
  h.storage.clear.mockClear();
});

describe('createYandexPlugin: вход с паролем', () => {
  it('после успешного входа сбрасывает кэш и папки плагина из библиотеки', async () => {
    const service = { login: vi.fn(async () => true) } as unknown as IYandexService;
    const { context, removeBySource } = makeContext();

    await makePlugin(service).connect(context);

    expect(h.storage.clear).toHaveBeenCalledTimes(1);
    expect(removeBySource).toHaveBeenCalledWith(PLUGIN_ID);
  });

  it('отмена входа оставляет прежний снимок', async () => {
    const service = { login: vi.fn(async () => false) } as unknown as IYandexService;
    const { context, removeBySource } = makeContext();

    await expect(makePlugin(service).connect(context)).rejects.toThrow('cancelled');

    expect(h.storage.clear).not.toHaveBeenCalled();
    expect(removeBySource).not.toHaveBeenCalled();
  });

  it('ошибка входа не сбрасывает снимок', async () => {
    const service = {
      login: vi.fn(async () => {
        throw new Error('Неверный пароль');
      }),
    } as unknown as IYandexService;
    const { context, removeBySource } = makeContext();

    await expect(makePlugin(service).connect(context)).rejects.toThrow('Неверный пароль');

    expect(h.storage.clear).not.toHaveBeenCalled();
    expect(removeBySource).not.toHaveBeenCalled();
  });
});
