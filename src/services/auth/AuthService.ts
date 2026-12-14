// src/services/auth/AuthService.ts
import { logger } from '@/utils/logger';
import { apiUrl } from '@/services/api/baseUrl';
import { isNativePlatform } from '@/services/platform';
import { oauthDeeplinkUri } from './deepLinkAuth';
import { loadAnyOAuthToken } from './oauthTokenStore';

const REQUEST_TIMEOUT_MS = 10_000;

export interface AuthMeResponse {
  authenticated: boolean;
  expiresAt?: number | null;
}

/** Ответ `/api/auth/exchange`: refresh-токен сервер не отдаёт. */
export interface ExchangeResponse {
  accessToken: string;
  expiresAt: number | null;
}

export class AuthService {
  private static instance: AuthService | null = null;

  static getInstance(): AuthService {
    if (!AuthService.instance) {
      AuthService.instance = new AuthService();
    }
    return AuthService.instance;
  }

  /**
   * Текущий статус авторизации.
   *
   * В браузере и PWA вход живёт в cookie на сервере. В APK cookie-сессии нет:
   * вход прошёл во внешнем браузере, а токен лежит в локальном сторе. Тогда
   * он уходит на сервер заголовком Bearer (bearerToken): без этого `connect()`
   * счёл бы пользователя неавторизованным и увёл его в повторный OAuth.
   */
  async me(): Promise<AuthMeResponse> {
    const local = isNativePlatform() ? loadAnyOAuthToken() : null;
    const localAuth: AuthMeResponse | null = local
      ? { authenticated: true, expiresAt: local.expiresAt }
      : null;

    try {
      const res = await fetch(apiUrl('/api/auth/me'), {
        credentials: 'include',
        ...(local ? { headers: { Authorization: `Bearer ${local.accessToken}` } } : {}),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) {
        // 4xx это отказ сервера: токен не принят, нужен новый вход.
        // 5xx это сбой сервера, а не отказ, поэтому верим локальному токену.
        return res.status >= 500 && localAuth ? localAuth : { authenticated: false };
      }
      return (await res.json()) as AuthMeResponse;
    } catch {
      // Сеть недоступна: локальный токен это всё, что есть, и его наличие
      // не повод уводить пользователя в повторный вход.
      return localAuth ?? { authenticated: false };
    }
  }

  /**
   * Редирект на OAuth провайдера.
   * Страница уйдёт — вызывающий код должен это учесть.
   */
  startOAuth(provider: string): void {
    // В APK вход уходит во внешний браузер и возвращается диплинком с кодом,
    // поэтому адрес возврата передаётся серверу. В браузере и PWA сервер
    // отвечает редиректом на `/?auth=ok` - этот путь не меняется.
    let url = apiUrl('/api/auth/yandex/start');
    if (isNativePlatform()) {
      url = apiUrl(`/api/auth/yandex/start?redirect_uri=${encodeURIComponent(oauthDeeplinkUri(provider))}`);
    }
    window.location.href = url;
  }

  /**
   * Обмен одноразового кода из диплинка на access-токен.
   *
   * Код гасится на сервере после первого использования, поэтому повторный
   * вызов с тем же кодом вернёт null.
   */
  async exchangeCode(code: string): Promise<ExchangeResponse | null> {
    try {
      const res = await fetch(apiUrl('/api/auth/exchange'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      return (await res.json()) as ExchangeResponse;
    } catch {
      return null;
    }
  }

  /**
   * Выход: уничтожает серверную сессию и чистит cookie.
   */
  async logout(): Promise<void> {
    try {
      await fetch(apiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      logger.warn('[auth] logout failed', err);
    }
  }
}

export const authService = AuthService.getInstance();
