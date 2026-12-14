// server/src/core/middleware/bearerToken.js

/**
 * Достаёт `Authorization: Bearer <token>` из заголовка запроса.
 *
 * @param {import('express').Request} req
 * @returns {string | null}
 */
function bearerFromHeader(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;

  const [scheme, token] = header.split(' ');
  if (!token || scheme.toLowerCase() !== 'bearer') return null;

  return token;
}

/**
 * Подставляет Bearer-токен в `req.user`, если cookie-сессии нет.
 *
 * APK ходит на сервер с другого origin и до cookie-сессии не достучится:
 * вход прошёл во внешнем браузере. Поэтому токен приходит заголовком, а не
 * сессией. Сессия имеет приоритет: в браузере и PWA она и так есть.
 *
 * `refreshToken` клиенту не отдаётся, поэтому обновить токен по одному
 * access-ключу невозможно: истёкший токен означает повторный вход.
 *
 * Ставить после `passport.session()`.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} _res
 * @param {import('express').NextFunction} next
 */
export function bearerToken(req, _res, next) {
  if (req.user?.accessToken) return next();

  const accessToken = bearerFromHeader(req);
  if (!accessToken) return next();

  req.user = { accessToken, expiresAt: null };
  next();
}
