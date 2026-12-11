// src/stores/player/sourcePriority.ts

import type { TrackSource } from '@/types/track';
import { pluginIdFromSource } from '@/plugins/registry';

/**
 * Порядок перебора источников при воспроизведении.
 *
 * Основной ключ — позиция плагина в `sourcePriorityOrder` (настройка UI),
 * вторичный — `source.priority` из манифеста. Источники выключенных плагинов
 * отбрасываются: они не должны участвовать в воспроизведении.
 *
 * Плагины вне порядка (новые, удалённые из настроек) получают ранг после всех
 * известных и сохраняют относительный порядок по `priority`.
 */
export function sortSourcesForPlayback(
  sources: readonly TrackSource[],
  order: readonly string[],
  isEnabled: (pluginId: string) => boolean,
): TrackSource[] {
  const rank = new Map<string, number>();
  order.forEach((pluginId, index) => rank.set(pluginId, index));

  const enabled = sources.filter((source) => isEnabled(pluginIdFromSource(source.pluginId)));

  return [...enabled].sort((a, b) => {
    const rankA = rank.get(pluginIdFromSource(a.pluginId)) ?? Number.MAX_SAFE_INTEGER;
    const rankB = rank.get(pluginIdFromSource(b.pluginId)) ?? Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    return a.priority - b.priority;
  });
}
