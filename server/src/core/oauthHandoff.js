// server/src/core/oauthHandoff.js

import { randomBytes } from 'node:crypto';

/** Сколько живёт одноразовый код. Обмен происходит сразу после редиректа. */
const HANDOFF_TTL_MS = 60_000;

/**
 * Одноразовый код для передачи результата входа в приложение.
 *
 * В APK вход идёт во внешнем браузере, где и остаётся cookie-сессия. WebView
 * до этой сессии не достучится, поэтому приложение получает не сессию, а
 * короткоживущий код: отдаёт его на `/api/auth/exchange` и получает токен.
 *
 * Хранилище намеренно не в `req.session`: код читает другой клиент, а не тот,
 * который его выдал.
 */
const handoffs = new Map();

function removeExpired(now) {
  for (const [code, entry] of handoffs) {
    if (entry.expiresAt <= now) handoffs.delete(code);
  }
}

/**
 * Создаёт код и отдаёт его вместе с учётными данными пользователя.
 *
 * @param {{ accessToken: string, refreshToken?: string, expiresAt?: number }} user
 * @returns {{ code: string }}
 */
export function createHandoff(user) {
  const now = Date.now();
  removeExpired(now);

  const code = randomBytes(24).toString('base64url');
  handoffs.set(code, { user, expiresAt: now + HANDOFF_TTL_MS });
  return { code };
}

/**
 * Забирает код. Повторное использование и просрочка дают `null`.
 *
 * @param {string | undefined} code
 * @returns {{ accessToken: string, refreshToken?: string, expiresAt?: number } | null}
 */
export function consumeHandoff(code) {
  if (!code) return null;

  const entry = handoffs.get(code);
  if (!entry) return null;

  handoffs.delete(code);
  if (entry.expiresAt <= Date.now()) return null;

  return entry.user;
}

/** Только для тестов: очистить хранилище. */
export function clearHandoffs() {
  handoffs.clear();
}

export const HANDOFF_TTL = HANDOFF_TTL_MS;
