// src/services/audio/AudioService/PlaybackEngine.ts

import type { AudioEventName, AudioListener } from '../types';

/** Источник, который движок умеет открыть: URL, File или Blob. */
export type AudioLoadSource = string | File | Blob;

/**
 * Контракт движка воспроизведения.
 *
 * Ядро (стор плеера, UI) работает только через этот интерфейс и не знает,
 * что внутри: HTMLAudioElement или нативный движок (M3, Media3 + MediaSession).
 * Состояние движок обязан отдавать актуальным: html-движок читает его из
 * элемента, нативный — зеркалирует из событий моста.
 */
export interface PlaybackEngine {
  load(source: AudioLoadSource): void;
  unload(): void;
  releaseCurrent(): void;
  play(): Promise<void>;
  pause(): void;
  toggle(): Promise<void> | void;
  seek(time: number): void;
  seekBy(delta: number): void;
  setVolume(value: number): void;
  setMuted(muted: boolean): void;
  destroy(): void;

  on<K extends AudioEventName>(event: K, listener: AudioListener<K>): () => void;
  off<K extends AudioEventName>(event: K, listener: AudioListener<K>): void;

  readonly currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly ended: boolean;
  readonly volume: number;
  readonly muted: boolean;
  readonly isLive: boolean;
}