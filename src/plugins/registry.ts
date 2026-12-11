// src/plugins/registry.ts

import { computed, ref } from 'vue';
import { logger } from '@/utils/logger';
import { diagError, diagInfo } from '@/utils/pluginDiagnostics';
import type { LibrarySource, PluginManifest } from './types';

const manifestModules = import.meta.glob<{ manifest: PluginManifest }>('./*/manifest.ts', {
  eager: true,
});

interface RegisteredPlugin {
  manifest: PluginManifest;
  loaded: LibrarySource | null;
}

const registry = new Map<string, RegisteredPlugin>();

try {
  const globPaths = Object.keys(manifestModules);
  diagInfo(`glob ./*/manifest.ts: найдено ${globPaths.length} файлов`);
} catch (err) {
  diagError('glob keys', err);
}

for (const [path, mod] of Object.entries(manifestModules)) {
  try {
    const manifest = mod.manifest;

    if (!manifest) {
      logger.warn(`[plugins] ${path} не экспортирует manifest`);
      diagInfo(`${path}: нет экспорта manifest`);
      continue;
    }

    if (!manifest.enabled) {
      logger.info(`[plugins] ${manifest.id} отключён (enabled: false)`);
      continue;
    }

    if (registry.has(manifest.id)) {
      logger.warn(`[plugins] дубликат id "${manifest.id}" (${path}), пропускаю`);
      continue;
    }

    registry.set(manifest.id, { manifest, loaded: null });
  } catch (err) {
    // Safari iOS может вернуть модуль с битым манифестом — не роняем весь реестр.
    diagError(`register ${path}`, err);
  }
}

const disconnectedCache = new Map<string, boolean>();
const disconnectedVersion = ref(0);

/** Префикс флага активации плагина в localStorage. */
const ACTIVATED_KEY_PREFIX = 'plugin-activated:';

export function getPlugins(): PluginManifest[] {
  return Array.from(registry.values())
    .map((p) => p.manifest)
    .sort((a, b) => {
      const orderA = a.order ?? 999;
      const orderB = b.order ?? 999;
      if (orderA !== orderB) return orderA - orderB;
      return a.name.localeCompare(b.name, 'ru');
    });
}

export function hasPlugin(id: string): boolean {
  return registry.has(id);
}

export async function loadPlugin(id: string): Promise<LibrarySource> {
  const entry = registry.get(id);
  if (!entry) {
    throw new Error(`[plugins] плагин "${id}" не найден`);
  }

  if (entry.loaded) {
    return entry.loaded;
  }

  try {
    const mod = await entry.manifest.entry();
    entry.loaded = mod.default;

    disconnectedCache.set(id, mod.default.isDisconnected?.() ?? false);
    disconnectedVersion.value++;

    return mod.default;
  } catch (err) {
    // Safari iOS может отказать в загрузке динамического чанка (SW/Content-Type/кэш).
    diagError(`entry() ${id}`, err);
    throw err;
  }
}

export function resetPlugin(id: string): void {
  const entry = registry.get(id);
  if (entry) {
    entry.loaded = null;
  }
  disconnectedCache.delete(id);
  disconnectedVersion.value++;
}

export function isPluginDisconnected(pluginId: string): boolean {
  // Reactive pin: disconnectedCache — plain Map, Vue не отслеживает .get().
  // bumpedVersion++ в setPluginDisconnected — этот void подписывает computed
  // (useTrackPlayability, isAnyPluginDisconnected) на изменения.
  void disconnectedVersion.value;
  return disconnectedCache.get(pluginId) ?? false;
}

export function setPluginDisconnected(pluginId: string, value: boolean): void {
  const prev = disconnectedCache.get(pluginId);
  if (prev === value) return;
  disconnectedCache.set(pluginId, value);
  disconnectedVersion.value++;
}

export function pluginCanDownload(source: string): boolean {
  const manifest = registry.get(pluginIdFromSource(source))?.manifest;
  return manifest?.canDownload ?? false;
}

export function pluginIdFromSource(source: string): string {
  const colon = source.indexOf(':');
  return colon === -1 ? source : source.slice(0, colon);
}

export function isPluginActivated(id: string): boolean {
  const manifest = registry.get(id)?.manifest;
  if (!manifest) return false;
  if (!manifest.requiresActivation) return true;
  return localStorage.getItem(ACTIVATED_KEY_PREFIX + id) === 'true';
}

/**
 * Активирует плагин по секретному коду из его манифеста.
 *
 * Ядро не хранит коды активации и не знает id «секретных» плагинов:
 * код объявлен в `manifest.activationCode`, а перебор делает ядро.
 * UI передаёт только введённый пользователем код.
 *
 * Возвращает id активированного плагина (для сообщения пользователю) или null.
 */
export function activatePluginByCode(code: string): string | null {
  const normalized = code.trim();
  if (!normalized) return null;

  for (const { manifest } of registry.values()) {
    if (!manifest.requiresActivation) continue;
    if (!manifest.activationCode) continue;
    if (normalized !== manifest.activationCode) continue;

    localStorage.setItem(ACTIVATED_KEY_PREFIX + manifest.id, 'true');
    // Активация меняет isPluginActivated -> зависимые списки (назначение
    // скачивания, домашняя сетка) должны пересчитаться по единому сигналу.
    disconnectedVersion.value++;
    return manifest.id;
  }

  return null;
}

export function isLiveStream(pluginId: string): boolean {
  const manifest = registry.get(pluginIdFromSource(pluginId))?.manifest;
  return manifest?.isLiveStream ?? false;
}

export function getContentKind(pluginId: string): 'music' | 'linear' {
  const manifest = registry.get(pluginIdFromSource(pluginId))?.manifest;
  return manifest?.contentKind ?? 'music';
}

export function isLinearContent(pluginId: string): boolean {
  return getContentKind(pluginId) === 'linear';
}

/**
 * Является ли плагин стриминговым сервисом (например, Звук).
 * У таких треков нет локального файла, их нельзя скачать или редактировать метаданные.
 */
export function isStreamingPlugin(pluginId: string): boolean {
  const manifest = registry.get(pluginIdFromSource(pluginId))?.manifest;
  return manifest?.isStreaming ?? false;
}

/**
 * Плагины, которые принимают файлы (`uploadFile`) И доступны сейчас:
 * не отключены (сессия жива) и готовы к работе (`isAvailable`).
 * Такие плагины могут быть назначением скачивания. Проверка идёт по
 * контракту — ядро не знает конкретных плагинов.
 */
export async function getUploadCapablePlugins(): Promise<PluginManifest[]> {
  const result: PluginManifest[] = [];
  for (const { manifest } of registry.values()) {
    if (!manifest.enabled) continue;
    if (!isPluginActivated(manifest.id)) continue;
    try {
      const source = await loadPlugin(manifest.id);
      if (!source.uploadFile) continue;
      if (!source.isAvailable()) continue;
      if (isPluginDisconnected(manifest.id)) continue;
      result.push(manifest);
    } catch (err) {
      logger.warn(`[plugins] uploadFile check failed for "${manifest.id}"`, err);
    }
  }
  return result;
}

// Реактивная версия реестра: любое изменение статуса плагина (disconnect/
// reset/activate) увеличивает счётчик, инвалидируя computed-подписчиков.
// computed, а не ref, потому что значение всегда равно счётчику и не должно
// меняться извне.
export const registryVersion = computed(() => disconnectedVersion.value);

logger.info(`[plugins] зарегистрировано: ${getPlugins().length}`);
