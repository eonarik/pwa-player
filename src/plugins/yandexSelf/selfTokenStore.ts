// src/plugins/yandexSelf/selfTokenStore.ts

import { isNativePlatform } from '@/services/platform';

/**
 * Токен self-доступа к плагину для APK.
 *
 * В браузере и PWA доступ держит cookie-сессия сервера, поэтому стор пуст:
 * запись игнорируется, чтение ничего не возвращает. В APK cookie до WebView
 * не доходит, и без токена `/api/yandex-self/*` отвечает 401 после
 * перезапуска приложения.
 */
const TOKEN_KEY = 'yandex-self-token';

/** Сохранить токен. Вне APK no-op. */
export function saveSelfToken(token: string): void {
  if (!isNativePlatform()) return;

  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Хранилище недоступно: доступ проживёт до перезапуска приложения.
  }
}

/** Текущий токен или `null`. */
export function loadSelfToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY) || null;
  } catch {
    return null;
  }
}

/** Забыть токен (logout). */
export function clearSelfToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Хранилище недоступно: чистить нечего.
  }
}
