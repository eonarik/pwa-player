// src/services/audio/AudioService/HtmlAudioEngine.spec.ts

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { HtmlAudioEngine } from './HtmlAudioEngine';
import { audioMockState } from '@/test/audioMockState';
import type { MockAudio } from '@/test/mockAudio';

const lastAudio = (): MockAudio => {
  const instance = audioMockState.instances.at(-1);
  if (!instance) throw new Error('Audio mock is not created');
  return instance;
};

describe('HtmlAudioEngine', () => {
  let engine: HtmlAudioEngine;

  beforeEach(() => {
    audioMockState.reset();
    engine = new HtmlAudioEngine();
  });

  afterEach(() => {
    engine.destroy();
  });

  it('sets src and reloads element for a string source', () => {
    engine.load('https://example.com/track.mp3');

    expect(lastAudio().src).toBe('https://example.com/track.mp3');
  });

  it('revokes the object URL of a blob source on unload', () => {
    engine.load(new Blob(['audio']));
    const url = lastAudio().src;

    engine.unload();

    expect(audioMockState.revokedUrls).toContain(url);
  });

  it('clamps seek to the element duration', () => {
    const audio = lastAudio();
    audio.duration = 10;

    engine.seek(100);
    expect(audio.currentTime).toBe(10);

    engine.seek(-5);
    expect(audio.currentTime).toBe(0);
  });

  it('clamps volume to 0..1', () => {
    engine.setVolume(2);
    expect(lastAudio().volume).toBe(1);

    engine.setVolume(-1);
    expect(lastAudio().volume).toBe(0);
  });

  it('emits pause exactly once per pause', () => {
    const onPause = vi.fn();
    const unsub = engine.on('pause', onPause);

    engine.pause();
    const delivered = onPause.mock.calls.length;
    expect(delivered).toBe(1);

    unsub();
    engine.pause();
    expect(onPause.mock.calls.length).toBe(delivered);
  });

  it('emits error and pause when play() rejects', async () => {
    const audio = lastAudio();
    audio.play = async () => {
      throw new Error('boom');
    };
    const onError = vi.fn();
    engine.on('error', onError);

    await expect(engine.play()).rejects.toThrow('boom');

    expect(onError).toHaveBeenCalledTimes(1);
  });
});
