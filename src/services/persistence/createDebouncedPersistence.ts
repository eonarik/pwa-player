// src/services/persistence/createDebouncedPersistence.ts

import { get, set, del } from 'idb-keyval';
import { logger } from '@/utils/logger';

/**
 * Универсальный debounce-сервис для персистентности.
 *
 * @param key — ключ IDB.
 * @param debounceMs — задержка debounce.
 * @param entryFieldName — имя поля в payload IDB (по умолчанию 'entries').
 *   Нужно для обратной совместимости: старые форматы хранили поле 'playlists'.
 *
 * Паттерн:
 *   1. save(entries) — ставит таймер, entries буферизуются.
 *   2. При срабатывании таймера — записывает в IDB.
 *   3. saveNow(entries) — сбрасывает таймер, пишет сразу.
 *   4. flush() — пишет pending без ожидания.
 *   5. load() — читает из IDB.
 *   6. clear() — удаляет из IDB, сбрасывает таймер.
 */
export function createDebouncedPersistence<T>(
  key: string,
  debounceMs: number = 500,
  entryFieldName: string = 'entries',
) {
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let pending: T[] | null = null;

  function persistNow(entries: T[]): void {
    try {
      const payload = { [entryFieldName]: entries, savedAt: Date.now() };
      void set(key, payload);
    } catch (err) {
      logger.error(`[Persistence] failed to persist for "${key}"`, err);
    }
  }

  function save(entries: T[]): void {
    pending = entries;
    if (saveTimer !== null) return;

    saveTimer = setTimeout(() => {
      saveTimer = null;
      const toSave = pending;
      pending = null;
      if (!toSave) return;
      void persistNow(toSave);
    }, debounceMs);
  }

  async function saveNow(entries: T[]): Promise<void> {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    pending = null;
    await persistNow(entries);
  }

  async function flush(): Promise<void> {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const toSave = pending;
    pending = null;
    if (toSave) {
      await persistNow(toSave);
    }
  }

  async function load(): Promise<T[] | null> {
    try {
      const data = await get<Record<string, unknown>>(key);
      if (!data) return null;
      const entries = data[entryFieldName];
      return Array.isArray(entries) ? (entries as T[]) : null;
    } catch (err) {
      logger.error(`[Persistence] failed to load for "${key}"`, err);
      return null;
    }
  }

  async function clear(): Promise<void> {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    pending = null;
    await del(key);
  }

  return { save, saveNow, flush, load, clear };
}
