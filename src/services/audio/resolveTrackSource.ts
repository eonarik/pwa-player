// src/services/audio/resolveTrackSource.ts

import { apiClient } from '@/services/api/ApiClient';
import { resolveUrl } from '@/services/api/baseUrl';
import { pluginIdFromSource } from '@/plugins/registry';
import { loadPlugin } from '@/plugins/registry';
import { localFiles } from '@/services/localFiles';
import type { Track, TrackSource } from '@/types/track';
import { logger } from '@/utils/logger';

/**
 * Возвращает источник для `<audio>` для КОНКРЕТНОГО TrackSource:
 * - `File` для local-source (через адаптер локального хранилища);
 * - строку URL для cloud-source (через plugin.buildStreamUrl) и streaming-source (url).
 *
 * Кидает AuthError, если сессия провайдера истекла (для cloud).
 */
export async function resolveTrackSource(track: Track, source: TrackSource): Promise<string | File> {
  if (source.kind === 'local') {
    try {
      return await localFiles().read(source.ref);
    } catch (err) {
      logger.error('[resolveTrackSource] Failed to get file:', err);
      throw err;
    }
  }

  if (source.kind === 'cloud') {
    const pluginId = pluginIdFromSource(source.pluginId);
    // Проверяем/обновляем сессию
    await apiClient.ensureAuth(pluginId);
    // Спрашиваем у плагина URL
    const plugin = await loadPlugin(pluginId);
    const url = plugin.buildStreamUrl(source);
    if (!url) {
      throw new Error(`[resolveTrackSource] plugin "${pluginId}" returned empty URL`);
    }
    return resolveUrl(url);
  }

  if (source.kind === 'streaming') {
    return resolveUrl(source.url);
  }

  // Не должно произойти (discriminated union)
  const exhaustive: never = source;
  throw new Error(`[resolveTrackSource] unknown source kind: ${JSON.stringify(exhaustive)}`);
}
