// server/src/core/routes.js

import { Router } from 'express';
import { passport } from './passport.js';
import { createHandoff, consumeHandoff } from './oauthHandoff.js';
import { logger } from '../shared/logger.js';

/**
 * Префикс диплинка приложения. Приложение одно на все провайдеров, поэтому
 * провайдера различает путь: `ru.cuei.player://oauth/yandex/callback`.
 */
const OAUTH_DEEPLINK_PREFIX = 'ru.cuei.player://';

export const coreRouter = Router();

/**
 * Куда вернуть пользователя после OAuth.
 *
 * В APK вход идёт во внешнем браузере, поэтому результат нужно отдать в
 * приложение диплинком. Диплинк приходит query-параметром start и живёт в
 * сессии до самого callback.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {'ok' | 'failed'} status
 */
function finishOAuth(req, res, status) {
  const mobileRedirect = req.session.mobileRedirectUri;

  if (mobileRedirect) {
    delete req.session.mobileRedirectUri;
    const url = new URL(mobileRedirect);
    url.searchParams.set('auth', status);
    res.redirect(url.toString());
    return;
  }

  // Веб и PWA: FRONTEND_ORIGIN может быть списком через запятую.
  const origins = (process.env.FRONTEND_ORIGIN ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  res.redirect(`${origins[0] ?? ''}/?auth=${status}`);
}

/**
 * Адрес callback для веба.
 *
 * Он должен совпадать с origin фронта, иначе cookie сессии останется на другом
 * хосте и state не найдётся. Пустое значение выключает разделение адресов:
 * веб пойдёт на общий YANDEX_REDIRECT_URI.
 */
function webCallbackURL() {
  return process.env.YANDEX_REDIRECT_URI_WEB?.trim() || undefined;
}

/**
 * Обработчик ошибок обмена токенами.
 *
 * Passport при error() (не fail()) вызывает next(err), что привело бы к 500 с
 * текстом от OAuth-сервера на фронт. Логируем причину на сервере, а наружу
 * отдаём штатный failure-путь без раскрытия деталей.
 */
const onAuthError = (provider) => (err, req, res, next) => {
  // err.statusCode 200 означает fail() из passport (не совпал state), иначе error()
  // на обмене code -> token. Различать нужно, потому что причины разные.
  const kind = err.statusCode === 200 ? 'state' : 'token';
  // err.error это строка от oauth-lib, в ней и лежит ответ Яндекса целиком.
  logger.error(
    `[server] oauth callback error (${provider}, ${kind}):`,
    `${err.name}: ${err.message}`,
    err.error ? String(err.error).slice(0, 500) : '',
  );
  if (res.headersSent) {
    next(err);
    return;
  }
  finishOAuth(req, res, 'failed');
};

/**
 * GET /api/auth/yandex/start
 * Редирект на Яндекс OAuth (PKCE S256, state).
 */
coreRouter.get('/yandex/start', (req, res, next) => {
  const redirectUri = req.query.redirect_uri;
  if (typeof redirectUri === 'string' && redirectUri.startsWith(OAUTH_DEEPLINK_PREFIX)) {
    // Сессия создаётся только при авторизации, поэтому сохраняем явно.
    req.session.mobileRedirectUri = redirectUri;
    req.session.save((err) => {
      if (err) return next(err);
      passport.authenticate('yandex', { session: true })(req, res, next);
    });
    return;
  }

  // Веб и PWA: callback возвращается на origin фронта через vite-proxy, чтобы
  // cookie сессии и state оказались на одном хосте.
  const callbackURL = webCallbackURL();
  if (!callbackURL) {
    passport.authenticate('yandex', { session: true })(req, res, next);
    return;
  }

  req.session.oauthCallbackURL = callbackURL;
  req.session.save((err) => {
    if (err) return next(err);
    passport.authenticate('yandex', { session: true, callbackURL })(req, res, next);
  });
});

/**
 * GET /api/auth/yandex/callback
 * Callback от Яндекса. Passport обменивает code на токены.
 *
 * В APK результат уходит диплинком с одноразовым кодом: cookie-сессия
 * остаётся во внешнем браузере и приложению недоступна.
 */
coreRouter.get(
  '/yandex/callback',
  (req, res, next) => {
    // redirect_uri в обмене code -> token должен совпасть с тем, что ушёл в
    // authorize, иначе Яндекс отклонит запрос. В вебе адрес лежит в сессии
    // (привязан к origin фронта), в APK берётся адрес стратегии.
    const callbackURL = req.session?.oauthCallbackURL;

    // Passport при успешном входе пересоздаёт сессию (regenerate), стирая
    // поля, которые лежали в старой. Адрес возврата в APK нужен уже после
    // обмена токенов, поэтому просим passport перенести его в новую сессию.
    const keepSessionInfo = Boolean(req.session?.mobileRedirectUri);

    passport.authenticate('yandex', {
      session: true,
      ...(callbackURL ? { callbackURL } : {}),
      ...(keepSessionInfo ? { keepSessionInfo } : {}),
      failureRedirect: '/api/auth/yandex/finish?auth=failed',
    })(req, res, next);
  },
  onAuthError('yandex'),
  (req, res) => {
    const mobileRedirect = req.session.mobileRedirectUri;

    // В APK сессия нужна только чтобы донести диплинк до callback:
    // дальше вход отдаётся кодом, а cookie остаётся в браузере.
    if (mobileRedirect) {
      delete req.session.mobileRedirectUri;
      req.session.destroy(() => {});

      const { code } = createHandoff({
        accessToken: req.user.accessToken,
        refreshToken: req.user.refreshToken,
        expiresAt: req.user.expiresAt,
      });

      const url = new URL(mobileRedirect);
      url.searchParams.set('code', code);
      res.redirect(url.toString());
      return;
    }

    // Веб: адрес callback привязан к одному входу, дальше он не нужен.
    delete req.session.oauthCallbackURL;
    finishOAuth(req, res, 'ok');
  },
);

/**
 * GET /api/auth/yandex/finish
 * Единая точка выхода из OAuth: отдаёт результат в диплинк (APK) или на фронт (веб).
 * Отдельная от callback, потому что passport умеет редиректить только на константу.
 */
coreRouter.get('/yandex/finish', (req, res) => {
  const status = req.query.auth === 'failed' ? 'failed' : 'ok';
  finishOAuth(req, res, status);
});

/**
 * POST /api/auth/exchange
 * Обмен одноразового кода из диплинка на учётные данные.
 *
 * Код гасится после первого использования и живёт минуту.
 */
coreRouter.post('/exchange', (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code : undefined;
  const user = consumeHandoff(code);

  if (!user) {
    res.status(401).json({ error: 'Invalid or expired code' });
    return;
  }

  // refresh_token не отдаём: он остаётся на сервере.
  res.json({
    accessToken: user.accessToken,
    expiresAt: user.expiresAt ?? null,
  });
});

/**
 * GET /api/auth/me
 * Текущий пользователь (только факт авторизации, без токенов).
 */
coreRouter.get('/me', (req, res) => {
  if (!req.user?.accessToken) {
    res.json({ authenticated: false });
    return;
  }
  res.json({
    authenticated: true,
    expiresAt: req.user.expiresAt ?? null,
  });
});

/**
 * POST /api/auth/logout
 * Уничтожает сессию.
 */
coreRouter.post('/logout', (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    req.session.destroy((destroyErr) => {
      if (destroyErr) return next(destroyErr);
      res.clearCookie('connect.sid');
      res.json({ ok: true });
    });
  });
});
