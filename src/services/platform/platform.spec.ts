// src/services/platform/platform.spec.ts

import { afterEach, describe, expect, it } from 'vitest';
import { getPlatform, isNativePlatform } from './platform';

function setBridge(value: unknown): void {
  Object.defineProperty(window, 'Capacitor', { value, configurable: true, writable: true });
}

afterEach(() => {
  delete (window as { Capacitor?: unknown }).Capacitor;
});

describe('isNativePlatform', () => {
  it('false в браузере, где нативного моста нет', () => {
    setBridge(undefined);
    expect(isNativePlatform()).toBe(false);
  });

  it('false, когда мост есть, но это веб-превью', () => {
    setBridge({ isNativePlatform: () => false, getPlatform: () => 'web' });
    expect(isNativePlatform()).toBe(false);
  });

  it('true внутри нативной оболочки', () => {
    setBridge({ isNativePlatform: () => true, getPlatform: () => 'android' });
    expect(isNativePlatform()).toBe(true);
  });

  it('не падает, если у моста нет isNativePlatform', () => {
    setBridge({});
    expect(isNativePlatform()).toBe(false);
  });
});

describe('getPlatform', () => {
  it('web без моста', () => {
    setBridge(undefined);
    expect(getPlatform()).toBe('web');
  });

  it('android в нативной оболочке', () => {
    setBridge({ isNativePlatform: () => true, getPlatform: () => 'android' });
    expect(getPlatform()).toBe('android');
  });

  it('web для неизвестного имени платформы', () => {
    setBridge({ isNativePlatform: () => true, getPlatform: () => 'electron' });
    expect(getPlatform()).toBe('web');
  });
});