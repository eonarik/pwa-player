// server/src/plugins/yandex-self/middleware/auth.js

import { readSelfSession } from '../sessions.js';

/**
 * Достаёт self-токен из запроса.
 *
 * Заголовок основной: его понимает `fetch`. Параметр `token` нужен только
 * для `/download`, адрес которого становится `src` у `<audio>`, а теги
 * заголовки не отправляют.
 *
 * @param {import('express').Request} req
 * @returns {string | null}
 */
export function selfTokenFromRequest(req) {
  const header = req.get?.('x-self-token');
  if (typeof header === 'string' && header) return header;

  const queryToken = req.query?.token;
  if (typeof queryToken === 'string' && queryToken) return queryToken;

  return null;
}

/**
 * Возвращает данные self-доступа: cookie-сессия в приоритете, затем токен.
 *
 * @param {import('express').Request} req
 * @returns {{ userId: string, allowedFolders: string[] | null } | null}
 */
export function resolveSelfAuth(req) {
  if (req.session?.selfAuth) return req.session.selfAuth;
  return readSelfSession(selfTokenFromRequest(req));
}

/**
 * Пропускает только запросы с валидной self-сессией.
 * Кладёт результат в `req.selfAuth`.
 */
export function requireAuth(req, res, next) {
  const selfAuth = resolveSelfAuth(req);
  if (!selfAuth) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  req.selfAuth = selfAuth;
  next();
}
