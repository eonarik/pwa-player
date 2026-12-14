// src/services/auth/deepLinkAuth.ts

import { logger } from '@/utils/logger';

/** Схема, на которую Android возвращает пользователя из внешнего браузера. */
export const OAUTH_DEEPLINK_SCHEME = 'ru.cuei.player';
export const OAUTH_DEEPLINK_HOST = 'oauth';

/** Схема диплинка целиком: серверу она уходит query-параметром `redirect_uri`. */
export function oauthDeeplinkUri(provider: string): string {
  return `${OAUTH_DEEPLINK_SCHEME}://${OAUTH_DEEPLINK_HOST}/${provider}/callback`;
}

/** Результат разбора диплинка возврата. */
export interface OAuthDeeplink {
  /** Провайдер из пути: `yandex`. */
  provider: string;
  /** Одноразовый код для обмена на токен, `null` при отказе. */
  code: string | null;
}

/**
 * Разбирает диплинк возврата из OAuth.
 *
 * Путь `oauth/<provider>/callback` приходит от сервера, поэтому чужая схема,
 * хост или путь отбрасываются. Имя хоста `URL` отдаёт отдельно, поэтому в
 * pathname остаются только `<provider>/callback`.
 *
 * Отказ приходит без кода: `code === null`.
 */
export function parseOAuthDeeplink(url: string): OAuthDeeplink | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (parsed.protocol !== `${OAUTH_DEEPLINK_SCHEME}:`) return null;
  if (parsed.host !== OAUTH_DEEPLINK_HOST) return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length !== 2) return null;
  if (segments[1] !== 'callback') return null;

  return {
    provider: segments[0] ?? '',
    code: parsed.searchParams.get('code'),
  };
}

/** Подписка на результат входа. Возвращает функцию отписки. */
export type OAuthResultListener = (result: OAuthDeeplink) => void;

const listeners = new Set<OAuthResultListener>();

/** Подписаться на результат входа. Возвращает функцию отписки. */
export function onOAuthResult(listener: OAuthResultListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Отдать результат входа всем подписчикам. */
export function emitOAuthResult(result: OAuthDeeplink): void {
  for (const listener of listeners) {
    try {
      listener(result);
    } catch (err) {
      logger.error('[auth] oauth result listener failed', err);
    }
  }
}

/**
 * Слушает диплинк и раздаёт результат входа подписчикам.
 *
 * В браузере и PWA плагина нет и слушать нечего: выход на веб идёт через
 * `/?auth=ok`, эта ветка не трогается.
 */
export async function listenOAuthDeeplink(): Promise<void> {
  const { App } = await import('@capacitor/app');

  await App.addListener('appUrlOpen', ({ url }) => {
    const result = parseOAuthDeeplink(url);
    if (!result) return;
    logger.warn('[auth] oauth deeplink received', { provider: result.provider, hasCode: result.code !== null });
    emitOAuthResult(result);
  });
}
