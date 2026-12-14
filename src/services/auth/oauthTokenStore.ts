// src/services/auth/oauthTokenStore.ts

import { isNativePlatform } from '@/services/platform';

/**
 * Хранилище access-токена для APK.
 *
 * В браузере и PWA вход живёт в cookie-сессии на сервере, токена в JS нет:
 * стор всегда пуст и ничего не пишет. В APK вход прошёл во внешнем браузере,
 * до cookie-сессии WebView не достаёт, поэтому токен хранится локально.
 *
 * `refreshToken` сюда не попадает: он остаётся на сервере.
 */
const TOKEN_KEY = 'oauth-access-token';

export interface StoredOAuthToken {
  provider: string;
  accessToken: string;
  expiresAt: number | null;
}

/** Токен годен, если срок истёк не позже чем за минуту до проверки. */
const EXPIRY_MARGIN_MS = 60_000;

function read(): StoredOAuthToken | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as StoredOAuthToken;
    if (typeof parsed?.accessToken !== 'string') return null;

    return parsed;
  } catch {
    return null;
  }
}

/** Сохранить токен. Вне APK no-op. */
export function saveOAuthToken(token: StoredOAuthToken): void {
  if (!isNativePlatform()) return;

  try {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
  } catch {
    // Хранилище может быть переполнено или заблокировано: вход не теряем.
  }
}

/**
 * Вернуть текущий токен без привязки к провайдеру.
 *
 * Нужен ядру (проверка сессии), чтобы не знать, какой плагин владеет входом:
 * провайдера различает сам плагин через `loadOAuthToken`.
 */
export function loadAnyOAuthToken(): StoredOAuthToken | null {
  const token = read();
  if (!token) return null;

  if (token.expiresAt !== null && token.expiresAt <= Date.now() + EXPIRY_MARGIN_MS) {
    clearOAuthToken();
    return null;
  }

  return token;
}

/**
 * Вернуть токен провайдера. Просроченный или чужой токен отбрасывается.
 *
 * Просроченный токен означает повторный вход: обновить его по access-ключу
 * нельзя, `refreshToken` хранится на сервере.
 */
export function loadOAuthToken(provider: string): StoredOAuthToken | null {
  const token = loadAnyOAuthToken();
  if (!token || token.provider !== provider) return null;

  return token;
}

/** Забрать токен. */
export function clearOAuthToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Хранилище недоступно: чистить нечего.
  }
}