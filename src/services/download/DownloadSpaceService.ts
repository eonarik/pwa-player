// src/services/download/DownloadSpaceService.ts

import { get, set, del } from 'idb-keyval';
import { ref } from 'vue';
import { localDirs } from '@/services/localFiles';
import type { LocalDirRef } from '@/types/localRef';
import { queryPermission, requestPermission, type PermissionState } from './PermissionService';
import { eventBus } from '@/services/events/bus';
import { logger } from '@/utils/logger';

const SPACE_KEY = 'player:downloadSpace';

const PLUGIN_SUBDIR_PREFIX = 'cuei-';

class DownloadSpaceService {
  private static instance: DownloadSpaceService | null = null;

  private spaceRef: LocalDirRef | null = null;

  readonly hasSpace = ref(false);
  readonly spaceName = ref<string | null>(null);

  /**
   * Требуется ли восстановление прав на папку.
   * true — если ссылка есть, но доступ не 'granted'.
   */
  readonly needsPermission = ref(false);

  static getInstance(): DownloadSpaceService {
    if (!DownloadSpaceService.instance) {
      DownloadSpaceService.instance = new DownloadSpaceService();
    }
    return DownloadSpaceService.instance;
  }

  // --- Загрузка из IDB -----------------------------------------------

  async load(): Promise<void> {
    try {
      const saved = await get<LocalDirRef>(SPACE_KEY);
      if (!saved) return;

      // Ссылка могла остаться от другого адаптера (браузер с FSA -> APK с SAF):
      // чужую не принимаем, иначе каждое обращение к папке падает на токене.
      if (!localDirs().canHandleDir(saved)) {
        logger.warn('[download-space] dropping dir ref from another adapter');
        await this.clear();
        return;
      }

      this.spaceRef = saved;
      this.hasSpace.value = true;
      this.spaceName.value = saved.name;
      await this.refreshPermissionState();
    } catch (err) {
      logger.error('[download-space] failed to load', err);
    }
  }

  // --- Выбор папки ---------------------------------------------------

  async pickSpace(): Promise<LocalDirRef | null> {
    try {
      const dir = await localDirs().pick('readwrite');
      if (!dir) return null;

      this.spaceRef = dir;
      this.hasSpace.value = true;
      this.spaceName.value = dir.name;
      this.needsPermission.value = false;
      await set(SPACE_KEY, dir);

      // SyncService сам подписывается на это событие — так DownloadSpaceService
      // не знает о существовании SyncService и цикл разрывается.
      eventBus.emit('download:space-selected', undefined);

      return dir;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      throw err;
    }
  }

  // --- Доступ --------------------------------------------------------

  getSpace(): LocalDirRef | null {
    return this.spaceRef;
  }

  async getPluginDir(pluginId: string): Promise<LocalDirRef> {
    if (!this.spaceRef) {
      throw new Error('[download-space] space not selected');
    }
    const subdirName = `${PLUGIN_SUBDIR_PREFIX}${pluginId}`;
    return localDirs().ensureDir(this.spaceRef, subdirName);
  }

  /**
   * Возвращает папку плагина, только если она уже существует.
   * Не создаёт пустую папку — используется для проверки «есть ли файлы».
   */
  async getPluginDirIfExists(pluginId: string): Promise<LocalDirRef | null> {
    if (!this.spaceRef) return null;
    const subdirName = `${PLUGIN_SUBDIR_PREFIX}${pluginId}`;
    return localDirs().getDir(this.spaceRef, subdirName);
  }

  // --- Права ---------------------------------------------------------

  /**
   * Проверяет права на папку. Обновляет `needsPermission`.
   * Не запрашивает — только читает состояние.
   */
  async refreshPermissionState(): Promise<void> {
    if (!this.spaceRef) {
      this.needsPermission.value = false;
      return;
    }
    const state = await queryPermission(this.spaceRef);
    this.needsPermission.value = state !== 'granted';
  }

  /**
   * Запрашивает права на папку.
   * ВАЖНО: должен вызываться внутри user gesture (клик).
   *
   * Если granted — обновляет состояние и возвращает 'granted'.
   * Если denied — не сбрасывает ссылку, но возвращает 'denied'.
   */
  async requestAccess(): Promise<PermissionState> {
    if (!this.spaceRef) return 'denied';

    const state = await requestPermission(this.spaceRef);
    this.needsPermission.value = state !== 'granted';
    return state;
  }

  // --- Очистка -------------------------------------------------------

  async clear(): Promise<void> {
    this.spaceRef = null;
    this.hasSpace.value = false;
    this.spaceName.value = null;
    this.needsPermission.value = false;
    await del(SPACE_KEY);
  }
}

export const downloadSpaceService = DownloadSpaceService.getInstance();
