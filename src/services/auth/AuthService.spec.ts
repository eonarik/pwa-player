// src/services/auth/AuthService.spec.ts

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredOAuthToken } from './oauthTokenStore';

let native = true;
const loadAnyOAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/services/platform', () => ({ isNativePlatform: () => native }));
vi.mock('./oauthTokenStore', () => ({ loadAnyOAuthToken }));
vi.mock('./deepLinkAuth', () => ({
  oauthDeeplinkUri: (provider: string) => `ru.cuei.player://oauth/${provider}/callback`,
}));

const { authService } = await import('./AuthService');

const token: StoredOAuthToken = { provider: 'yandex', accessToken: 'tok', expiresAt: null };

function respond(status: number, body: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: status >= 200 && status < 300, status, json: async () => body })),
  );
}

beforeEach(() => {
  native = true;
  loadAnyOAuthToken.mockReturnValue(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('AuthService.me', () => {
  it('в APK передаёт локальный токен заголовком Bearer', async () => {
    loadAnyOAuthToken.mockReturnValue(token);
    respond(200, { authenticated: true, expiresAt: null });

    const result = await authService.me();

    expect(result.authenticated).toBe(true);
    const [, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(init?.headers).toEqual({ Authorization: 'Bearer tok' });
  });

  it('в браузере токен не читает и заголовок не ставит', async () => {
    native = false;
    respond(200, { authenticated: true, expiresAt: null });

    await authService.me();

    expect(loadAnyOAuthToken).not.toHaveBeenCalled();
    const [, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(init?.headers).toBeUndefined();
  });

  it('при сетевой ошибке доверяет локальному токену', async () => {
    loadAnyOAuthToken.mockReturnValue(token);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network down');
      }),
    );

    await expect(authService.me()).resolves.toEqual({ authenticated: true, expiresAt: null });
  });

  it('при отказе сервера не считает вход живым', async () => {
    loadAnyOAuthToken.mockReturnValue(token);
    respond(401, { authenticated: false });

    await expect(authService.me()).resolves.toEqual({ authenticated: false });
  });

  it('без локального токена и сети возвращает отказ', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network down');
      }),
    );

    await expect(authService.me()).resolves.toEqual({ authenticated: false });
  });
});
