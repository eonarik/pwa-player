// src/stores/player/sourcePriority.spec.ts

import { describe, it, expect, vi } from 'vitest';
import type { TrackSource } from '@/types/track';
import { newFolderId, newTrackSourceId } from '@/types/ids';

vi.mock('@/plugins/registry', () => ({
  pluginIdFromSource: (source: string) => {
    const colon = source.indexOf(':');
    return colon === -1 ? source : source.slice(0, colon);
  },
}));

import { sortSourcesForPlayback } from './sourcePriority';

function local(pluginId: string, priority: number): TrackSource {
  return {
    id: newTrackSourceId(),
    pluginId,
    priority,
    kind: 'local',
    handle: {} as FileSystemFileHandle,
    folderId: newFolderId(),
  };
}

function streaming(pluginId: string, priority: number): TrackSource {
  return { id: newTrackSourceId(), pluginId, priority, kind: 'streaming', url: `https://${pluginId}` };
}

const allEnabled = () => true;

describe('sortSourcesForPlayback', () => {
  it('сортирует по пользовательскому порядку, а не по priority манифеста', () => {
    const sources = [local('local', 10), streaming('zvuk', 30)];

    const result = sortSourcesForPlayback(sources, ['zvuk', 'local'], allEnabled);

    expect(result.map((s) => s.pluginId)).toEqual(['zvuk', 'local']);
  });

  it('выключенные плагины не попадают в результат', () => {
    const sources = [local('local', 10), streaming('zvuk', 30)];

    const result = sortSourcesForPlayback(sources, ['local', 'zvuk'], (id) => id !== 'local');

    expect(result.map((s) => s.pluginId)).toEqual(['zvuk']);
  });

  it('плагины вне порядка идут в конце и сортируются по priority', () => {
    const sources = [streaming('unknown-b', 90), local('local', 10), streaming('unknown-a', 20)];

    const result = sortSourcesForPlayback(sources, ['local'], allEnabled);

    expect(result.map((s) => s.pluginId)).toEqual(['local', 'unknown-a', 'unknown-b']);
  });

  it('нормализует pluginId с суффиксом экземпляра', () => {
    const sources = [local('local:1', 10), streaming('zvuk:2', 30)];

    const result = sortSourcesForPlayback(sources, ['zvuk', 'local'], allEnabled);

    expect(result.map((s) => s.id)).toEqual([sources[1]!.id, sources[0]!.id]);
  });
});
