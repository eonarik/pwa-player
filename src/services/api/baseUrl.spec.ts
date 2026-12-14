// src/services/api/baseUrl.spec.ts

import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * API_BASE вычисляется при загрузке модуля, поэтому каждый кейс
 * заново стабит env и перечитывает модуль.
 */
async function loadWithBase(base: string | undefined) {
  vi.resetModules();
  if (base === undefined) {
    vi.stubEnv('VITE_API_BASE_URL', '');
  } else {
    vi.stubEnv('VITE_API_BASE_URL', base);
  }
  return import('./baseUrl');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('apiUrl', () => {
  it('оставляет путь относительным, когда база пуста', async () => {
    const { apiUrl } = await loadWithBase('');
    expect(apiUrl('/api/auth/me')).toBe('/api/auth/me');
  });

  it('префиксует путь базовым адресом сервера', async () => {
    const { apiUrl } = await loadWithBase('http://192.168.1.50:3000');
    expect(apiUrl('/api/auth/me')).toBe('http://192.168.1.50:3000/api/auth/me');
  });

  it('не удваивает слэш на стыке базы и пути', async () => {
    const { apiUrl } = await loadWithBase('http://example.test/');
    expect(apiUrl('/api/health')).toBe('http://example.test/api/health');
  });
});

describe('resolveUrl', () => {
  it('приводит относительный путь к абсолютному', async () => {
    const { resolveUrl } = await loadWithBase('http://example.test');
    expect(resolveUrl('/api/zvuk/stream?id=1')).toBe('http://example.test/api/zvuk/stream?id=1');
  });

  it('пропускает абсолютный http-url без изменений', async () => {
    const { resolveUrl } = await loadWithBase('http://example.test');
    const url = 'https://cdn.example.com/track.mp3';
    expect(resolveUrl(url)).toBe(url);
  });

  it('пропускает blob- и data-схемы', async () => {
    const { resolveUrl } = await loadWithBase('http://example.test');
    expect(resolveUrl('blob:https://localhost/abc')).toBe('blob:https://localhost/abc');
    expect(resolveUrl('data:audio/mpeg;base64,AAA')).toBe('data:audio/mpeg;base64,AAA');
  });

  it('не трогает пустую строку', async () => {
    const { resolveUrl } = await loadWithBase('http://example.test');
    expect(resolveUrl('')).toBe('');
  });
});