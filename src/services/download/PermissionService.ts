// src/services/download/PermissionService.ts
import { localDirs } from '@/services/localFiles';
import type { LocalDirRef } from '@/types/localRef';
import { logger } from '@/utils/logger';

export type PermissionState = 'granted' | 'prompt' | 'denied';

/**
 * Проверяет права на чтение/запись папки.
 * Возвращает текущее состояние без запроса.
 */
export async function queryPermission(dir: LocalDirRef): Promise<PermissionState> {
  try {
    return await localDirs().permissionState(dir);
  } catch (err) {
    logger.warn('[permission] queryPermission failed', err);
    return 'prompt';
  }
}

/**
 * Запрашивает права на папку.
 * ВАЖНО: должен вызываться внутри user gesture (клик).
 * Иначе браузер отклонит запрос.
 */
export async function requestPermission(dir: LocalDirRef): Promise<PermissionState> {
  try {
    return await localDirs().requestPermission(dir);
  } catch (err) {
    logger.warn('[permission] requestPermission failed', err);
    return 'denied';
  }
}

/**
 * Проверяет, что права есть. Если нет — возвращает false.
 * Не запрашивает.
 */
export async function hasPermission(dir: LocalDirRef): Promise<boolean> {
  return (await queryPermission(dir)) === 'granted';
}
