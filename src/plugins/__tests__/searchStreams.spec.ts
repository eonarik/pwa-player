// src/plugins/__tests__/searchStreams.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginManifest } from '../types';

const h = vi.hoisted(() => ({
  getPlugins: vi.fn(),
  isPluginActivated: vi.fn((_id: string) => true),
  loadPlugin: vi.fn(),
}));

vi.mock('../registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../registry')>();
  return {
    ...actual,
    getPlugins: h.getPlugins,
    isPluginActivated: h.isPluginActivated,
    loadPlugin: h.loadPlugin,
  };
});

import { getStreamingPlugins, searchStreams } from '../searchStreams';

function manifest(id: string, over: Partial<PluginManifest> = {}): PluginManifest {
  return {
    id,
    name: id,
    icon: '',
    version: '0.0.0',
    enabled: true,
    canDownload: false,
    isStreaming: true,
    entry: async () => ({ default: {} as never }),
    ...over,
  } as PluginManifest;
}

function plugin(searchTracks: (q: string) => Promise<never[]>) {
  return { searchTracks };
}

describe('searchStreams: выбор стримингов (CUEI-0041)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.isPluginActivated.mockReturnValue(true);
    h.loadPlugin.mockResolvedValue(plugin(async () => []));
  });

  it('getStreamingPlugins отдаёт только стриминговые активированные плагины', () => {
    h.getPlugins.mockReturnValue([
      manifest('zvuk'),
      manifest('local', { isStreaming: false }),
      manifest('secret', { isStreaming: true }),
    ]);
    h.isPluginActivated.mockImplementation((id: string) => id !== 'secret');

    expect(getStreamingPlugins().map((p) => p.id)).toEqual(['zvuk']);
  });

  it('searchStreams без фильтра опрашивает все стриминги', async () => {
    h.getPlugins.mockReturnValue([manifest('zvuk'), manifest('other')]);

    const results = await searchStreams('query');

    expect(results.map((r) => r.pluginId)).toEqual(['zvuk', 'other']);
    expect(h.loadPlugin).toHaveBeenCalledTimes(2);
  });

  it('searchStreams с pluginIds опрашивает только выбранные', async () => {
    h.getPlugins.mockReturnValue([manifest('zvuk'), manifest('other')]);

    const results = await searchStreams('query', ['other']);

    expect(results.map((r) => r.pluginId)).toEqual(['other']);
    expect(h.loadPlugin).toHaveBeenCalledTimes(1);
    expect(h.loadPlugin).toHaveBeenCalledWith('other');
  });

  it('пустой pluginIds — ни одного запроса', async () => {
    h.getPlugins.mockReturnValue([manifest('zvuk')]);

    const results = await searchStreams('query', []);

    expect(results).toEqual([]);
    expect(h.loadPlugin).not.toHaveBeenCalled();
  });
});
