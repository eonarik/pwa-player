// server/src/plugins/yandex-self/sessions.js

import { randomBytes } from 'node:crypto';

/**
 * Непрозрачные токены self-доступа.
 *
 * APK ходит на сервер с другого origin: cookie-сессия, выданная на адресе
 * сервера, до WebView не доходит, поэтому `req.session.selfAuth` там всегда
 * пуст. После успешной проверки пароля сервер выдаёт токен, клиент хранит его
 * локально и присылает заголовком `X-Self-Token` либо параметром `?token=`
 * там, где заголовок поставить нельзя (`<audio src>` у /download).
 *
 * Хранилище живёт в памяти и повторяет срок cookie-сессии: после рестарта
 * сервера токены придётся получить заново.
 */
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** @type {Map<string, { userId: string, allowedFolders: string[] | null, expiresAt: number }>} */
const sessions = new Map();

function removeExpired(now) {
  for (const [token, entry] of sessions) {
    if (entry.expiresAt <= now) sessions.delete(token);
  }
}

/**
 * Создаёт токен для результата `login()`.
 *
 * @param {{ userId: string, allowedFolders: string[] | null }} data
 * @returns {string}
 */
export function createSelfSession(data) {
  const now = Date.now();
  removeExpired(now);

  const token = randomBytes(24).toString('base64url');
  sessions.set(token, {
    userId: data.userId,
    allowedFolders: data.allowedFolders ?? null,
    expiresAt: now + TTL_MS,
  });

  return token;
}

/**
 * Возвращает данные доступа по токену. Просроченный токен отбрасывается.
 *
 * @param {string | null | undefined} token
 * @returns {{ userId: string, allowedFolders: string[] | null } | null}
 */
export function readSelfSession(token) {
  if (!token) return null;

  const entry = sessions.get(token);
  if (!entry) return null;

  if (entry.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }

  return { userId: entry.userId, allowedFolders: entry.allowedFolders };
}

/** Удаляет токен (logout). */
export function dropSelfSession(token) {
  if (!token) return false;
  return sessions.delete(token);
}

/** Только для тестов: очистить хранилище. */
export function clearSelfSessions() {
  sessions.clear();
}
