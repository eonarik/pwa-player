// src/plugins/registry.spec.ts

import { beforeEach, describe, expect, it } from 'vitest';

import {
  activatePluginByCode,
  getPlugins,
  getUploadCapablePlugins,
  isPluginActivated,
  pluginIdFromSource,
  registryVersion,
  setPluginDisconnected,
} from './registry';

/**
 * Плагин, требующий активации, берётся из самого реестра:
 * тест не должен знать ни id «секретного» плагина, ни его код.
 */
function findActivatable() {
  return getPlugins().find((manifest) => manifest.requiresActivation === true);
}

function findOpenPlugin() {
  return getPlugins().find((manifest) => manifest.requiresActivation !== true);
}

describe('pluginIdFromSource', () => {
  it('отсекает часть идентификатора после ":"', () => {
    expect(pluginIdFromSource('demo:Music')).toBe('demo');
  });

  it('возвращает id без изменений, если ":" отсутствует', () => {
    expect(pluginIdFromSource('demo')).toBe('demo');
  });
});

describe('activatePluginByCode', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('не активирует ничего при пустом коде', () => {
    expect(activatePluginByCode('   ')).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('не активирует ничего при неверном коде', () => {
    const manifest = findActivatable();
    if (!manifest?.activationCode) throw new Error('в реестре нет плагина с requiresActivation');

    expect(activatePluginByCode(`${manifest.activationCode}-nope`)).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('возвращает id плагина и запоминает флаг активации', () => {
    const manifest = findActivatable();
    if (!manifest?.activationCode) throw new Error('в реестре нет плагина с requiresActivation');

    expect(activatePluginByCode(manifest.activationCode)).toBe(manifest.id);
    expect(isPluginActivated(manifest.id)).toBe(true);
  });

  it('обрезает пробелы вокруг введённого кода', () => {
    const manifest = findActivatable();
    if (!manifest?.activationCode) throw new Error('в реестре нет плагина с requiresActivation');

    expect(activatePluginByCode(`  ${manifest.activationCode}  `)).toBe(manifest.id);
  });

  it('увеличивает registryVersion при успехе и не меняет при отказе', () => {
    const manifest = findActivatable();
    if (!manifest?.activationCode) throw new Error('в реестре нет плагина с requiresActivation');

    const before = registryVersion.value;
    expect(activatePluginByCode(`${manifest.activationCode}-nope`)).toBeNull();
    expect(registryVersion.value).toBe(before);

    expect(activatePluginByCode(manifest.activationCode)).toBe(manifest.id);
    expect(registryVersion.value).toBe(before + 1);
  });
});

describe('isPluginActivated', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('false для неизвестного id', () => {
    expect(isPluginActivated('no-such-plugin')).toBe(false);
  });

  it('true для плагина, которому активация не нужна', () => {
    const manifest = findOpenPlugin();
    if (!manifest) throw new Error('в реестре нет плагинов вообще');

    expect(isPluginActivated(manifest.id)).toBe(true);
  });
});

describe('getUploadCapablePlugins', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('возвращает активированный upload-плагин и скрывает его при отключении', async () => {
    const manifest = findActivatable();
    if (!manifest?.activationCode) throw new Error('в реестре нет плагина с requiresActivation');

    activatePluginByCode(manifest.activationCode);

    const initial = await getUploadCapablePlugins();
    expect(initial.map((m) => m.id)).toContain(manifest.id);

    setPluginDisconnected(manifest.id, true);
    const afterDisconnect = await getUploadCapablePlugins();
    expect(afterDisconnect.map((m) => m.id)).not.toContain(manifest.id);

    setPluginDisconnected(manifest.id, false);
  });
});
