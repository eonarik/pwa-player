// src/components/streamSearch/useStreamSearch.ts
//
// Состояние и запуск пакетного поиска в стримингах. Работает группами: на трек
// — лучший кандидат от каждого выбранного плагина. Держит ненайденные треки для
// повторного прогона и сохраняет незавершённую сессию между открытиями модалки.

import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import {
  getStreamingPlugins,
  searchStreams,
  type SearchStreamsResult,
  type StreamingPluginInfo,
} from '@/plugins/searchStreams';
import {
  filterTracksNeedingStreams,
  isExactMatch,
  matchTracksPerPlugin,
  type TrackMatch,
  type TrackMatchGroup,
} from '@/services/streamSearch/match';
import { streamSearchSession, saveSession, clearSession } from '@/services/streamSearch/session';
import { useUiSettingsStore } from '@/stores/uiSettings';
import { mapWithConcurrency } from '@/utils/concurrency';
import { logger } from '@/utils/logger';
import type { Track } from '@/types/track';

/** Сколько треков ищем параллельно: не долбим стриминги пачкой. */
const SEARCH_CONCURRENCY = 3;

export type SearchPhase = 'idle' | 'searching' | 'done';

export interface StreamSearchState {
  phase: Ref<SearchPhase>;
  groups: Ref<TrackMatchGroup[]>;
  selectedIds: Ref<string[]>;
  /** Индекс активного кандидата (внутри группы) для каждого трека. */
  activeCandidate: Ref<Record<string, number>>;
  pending: Ref<Track[]>;
  progress: Ref<{ done: number; total: number; current: string } | null>;
  streamingPlugins: Ref<StreamingPluginInfo[]>;
  selectedPlugins: Ref<string[]>;
  skippedCount: ComputedRef<number>;
  searchPool: ComputedRef<Track[]>;
  hasStreamingPlugins: ComputedRef<boolean>;
  singlePluginName: ComputedRef<string | null>;
  canSearch: ComputedRef<boolean>;
  /** Плоский список выбранных матчей (активный кандидат каждого трека). */
  chosenMatches: ComputedRef<TrackMatch[]>;
  run: (signal: AbortSignal) => Promise<void>;
  persist: () => void;
  discard: () => void;
}

export function useStreamSearch(tracks: Ref<Track[]>, busy: Ref<boolean>): StreamSearchState {
  const uiSettings = useUiSettingsStore();

  const streamingPlugins = ref<StreamingPluginInfo[]>(getStreamingPlugins());
  const selectedPlugins = ref<string[]>(streamingPlugins.value.map((p) => p.id));

  const phase = ref<SearchPhase>('idle');
  const groups = ref<TrackMatchGroup[]>([]);
  const selectedIds = ref<string[]>([]);
  const activeCandidate = ref<Record<string, number>>({});
  const pending = ref<Track[]>([]);
  const progress = ref<{ done: number; total: number; current: string } | null>(null);

  const eligible = computed(() => filterTracksNeedingStreams(tracks.value, selectedPlugins.value));
  const skippedCount = computed(() => tracks.value.length - eligible.value.length);
  const searchPool = computed<Track[]>(() => (phase.value === 'done' ? pending.value : eligible.value));

  const hasStreamingPlugins = computed(() => streamingPlugins.value.length > 0);
  const singlePluginName = computed(() =>
    streamingPlugins.value.length === 1 ? streamingPlugins.value[0]?.name ?? null : null,
  );

  const canSearch = computed(
    () =>
      hasStreamingPlugins.value &&
      selectedPlugins.value.length > 0 &&
      searchPool.value.length > 0 &&
      phase.value !== 'searching' &&
      !busy.value,
  );

  const chosenMatches = computed<TrackMatch[]>(() => {
    const selected = new Set(selectedIds.value);
    return groups.value
      .filter((g) => selected.has(g.track.id))
      .map((g) => g.candidates[activeCandidate.value[g.track.id] ?? 0])
      .filter((m): m is TrackMatch => Boolean(m));
  });

  // --- Восстановление незавершённой сессии при открытии ---

  function restoreSession(): void {
    const session = streamSearchSession.value;
    if (!session) return;

    const currentIds = new Set(tracks.value.map((t) => t.id));
    if (session.selectedPluginIds.length > 0) {
      selectedPlugins.value = session.selectedPluginIds;
    }
    const restored = session.matches
      .filter((m) => currentIds.has(m.track.id))
      .map((m) => ({ track: m.track, candidates: [m] }));

    groups.value = restored.sort((a, b) => {
      const bestA = Math.max(...a.candidates.map((c) => c.similarity));
      const bestB = Math.max(...b.candidates.map((c) => c.similarity));
      return bestA - bestB;
    });
    selectedIds.value = restored
      .filter((g) => session.selectedIds.includes(g.track.id))
      .map((g) => g.track.id);
    activeCandidate.value = Object.fromEntries(groups.value.map((g) => [g.track.id, 0]));
    pending.value = tracks.value.filter(
      (t) => session.pendingTrackIds.includes(t.id) && !groups.value.some((g) => g.track.id === t.id),
    );
    if (groups.value.length > 0 || pending.value.length > 0) {
      phase.value = 'done';
    }
  }
  // restoreSession вызывается до регистрации watch(selectedPlugins), поэтому
  // присваивание selectedPlugins внутри восстановления не затирает результаты.
  restoreSession();

  // --- Смена набора плагинов: сброс результатов (пул и матчи к старому набору) ---

  watch(selectedPlugins, () => {
    phase.value = 'idle';
    groups.value = [];
    selectedIds.value = [];
    activeCandidate.value = {};
    pending.value = [];
    clearSession();
  });

  // --- Поиск ---

  async function run(signal: AbortSignal): Promise<void> {
    const pool = [...searchPool.value];
    phase.value = 'searching';
    progress.value = { done: 0, total: pool.length, current: '' };

    try {
      let done = 0;
      const perTrack = await mapWithConcurrency(
        pool,
        SEARCH_CONCURRENCY,
        async (track) => {
          progress.value = { done, total: pool.length, current: track.title };
          const found = await searchStreams(`${track.artist} - ${track.title}`.trim(), selectedPlugins.value);
          done++;
          progress.value = { done, total: pool.length, current: track.title };
          return found;
        },
        { shouldStop: () => signal.aborted },
      );
      if (signal.aborted) return;

      const results = perTrack.flat().filter((r): r is SearchStreamsResult => Boolean(r));
      const found = matchTracksPerPlugin(pool, results, {
        threshold: uiSettings.searchThreshold,
        checkDuration: true,
      });

      const poolIds = new Set(pool.map((t) => t.id));
      const foundIds = new Set(found.map((g) => g.track.id));
      const knownIds = new Set(groups.value.map((g) => g.track.id));
      const previousSelection = new Set(selectedIds.value);
      const previousActive = { ...activeCandidate.value };

      groups.value = [
        ...groups.value.filter((g) => !poolIds.has(g.track.id)),
        ...found,
      ].sort((a, b) => {
        const bestA = Math.max(...a.candidates.map((c) => c.similarity));
        const bestB = Math.max(...b.candidates.map((c) => c.similarity));
        return bestA - bestB;
      });
      pending.value = pool.filter((t) => !foundIds.has(t.id));

      const nextActive: Record<string, number> = {};
      const nextSelected: string[] = [];
      for (const g of groups.value) {
        const idx = knownIds.has(g.track.id) ? (previousActive[g.track.id] ?? 0) : 0;
        nextActive[g.track.id] = idx;
        const active = g.candidates[idx] ?? g.candidates[0];
        const keep = knownIds.has(g.track.id)
          ? previousSelection.has(g.track.id)
          : active !== undefined && isExactMatch(active);
        if (keep) nextSelected.push(g.track.id);
      }
      activeCandidate.value = nextActive;
      selectedIds.value = nextSelected;
      phase.value = 'done';
    } catch (err) {
      logger.error('[stream-search] failed', err);
      phase.value = 'idle';
      throw err;
    } finally {
      progress.value = null;
    }
  }

  // --- Сохранение / очистка незавершённой сессии ---

  function persist(): void {
    if (groups.value.length === 0 && pending.value.length === 0) {
      clearSession();
      return;
    }
    saveSession({
      matches: groups.value
        .map((g) => g.candidates[activeCandidate.value[g.track.id] ?? 0] ?? g.candidates[0])
        .filter((m): m is TrackMatch => m !== undefined),
      selectedIds: [...selectedIds.value],
      pendingTrackIds: pending.value.map((t) => t.id),
      selectedPluginIds: [...selectedPlugins.value],
    });
  }

  function discard(): void {
    clearSession();
  }

  return {
    phase,
    groups,
    selectedIds,
    activeCandidate,
    pending,
    progress,
    streamingPlugins,
    selectedPlugins,
    skippedCount,
    searchPool,
    hasStreamingPlugins,
    singlePluginName,
    canSearch,
    chosenMatches,
    run,
    persist,
    discard,
  };
}
