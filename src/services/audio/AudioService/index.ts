// src/services/audio/AudioService/index.ts

import { HtmlAudioEngine } from './HtmlAudioEngine';
import type { PlaybackEngine } from './PlaybackEngine';

export { HtmlAudioEngine };
export type { AudioLoadSource, PlaybackEngine } from './PlaybackEngine';

/**
 * Активный движок воспроизведения.
 * Ядро работает только с контрактом PlaybackEngine, конкретная реализация
 * выбирается здесь (браузер — HtmlAudioEngine, нативная оболочка — движок M3).
 */
export const audioService: PlaybackEngine = new HtmlAudioEngine();
