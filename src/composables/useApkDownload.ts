// src/composables/useApkDownload.ts

import { onMounted, readonly, ref, type Ref } from 'vue';
import { isNativePlatform } from '@/services/platform';

/**
 * Путь к опубликованному APK. Файл кладёт `yarn apk:prod` в
 * `public/assets/android`, Vite переносит его в `dist/assets/android`.
 */
export const APK_DOWNLOAD_PATH = '/assets/android/cuei-latest.apk';

/**
 * Опубликован ли APK в статике. В dev-режиме файла может не быть: тогда ссылку
 * не показываем, чтобы не оставлять на странице битую кнопку.
 */
export async function isApkAvailable(url: string = APK_DOWNLOAD_PATH, request: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await request(url, { method: 'HEAD', cache: 'no-store' });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Доступность ссылки на APK для веба. Внутри APK скачивать нечего, поэтому
 * запрос не выполняется.
 */
export function useApkDownload(): { available: Readonly<Ref<boolean>> } {
  const available = ref(false);

  onMounted(async () => {
    if (isNativePlatform()) return;
    available.value = await isApkAvailable();
  });

  return { available: readonly(available) };
}
