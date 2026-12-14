// src/services/auth/oauthTokenStore.spec.ts

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/platform', () => ({ isNativePlatform: () => native }));

let native = true;

const { loadOAuthToken, loadAnyOAuthToken, saveOAuthToken } = await import('./oauthTokenStore');

const TOKEN_KEY = 'oauth-access-token';

function store(provider: string, expiresAt: number | null): void {
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ provider, accessToken: 'tok', expiresAt }));
}

beforeEach(() => {
  localStorage.clear();
  native = true;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('oauthTokenStore', () => {
  it('возвращает токен своего провайдера', () => {
    saveOAuthToken({ provider: 'yandex', accessToken: 'tok', expiresAt: null });

    expect(loadOAuthToken('yandex')?.accessToken).toBe('tok');
  });

  it('отбрасывает токен чужого провайдера', () => {
    store('other', null);

    expect(loadOAuthToken('yandex')).toBeNull();
  });

  it('отдаёт текущий токен без привязки к провайдеру', () => {
    store('radio', null);

    expect(loadAnyOAuthToken()?.provider).toBe('radio');
  });

  it('отбрасывает просроченный токен и чистит хранилище', () => {
    store('yandex', Date.now() - 1000);

    expect(loadAnyOAuthToken()).toBeNull();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('не пишет токен вне APK', () => {
    native = false;
    saveOAuthToken({ provider: 'yandex', accessToken: 'tok', expiresAt: null });

    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('переживает испорченное содержимое хранилища', () => {
    localStorage.setItem(TOKEN_KEY, '{сломанный json');

    expect(loadOAuthToken('yandex')).toBeNull();
  });
});
