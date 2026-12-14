// server/src/core/routes.auth.spec.js

import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import http from 'node:http';

const originalFetch = globalThis.fetch;

const h = vi.hoisted(() => ({
  // Поведение passport.authenticate подставляется в конкретном тесте.
  behavior: (_req, _res, next) => next(),
  // Опции последнего вызова authenticate: по ним видно, какой redirect_uri выбрали.
  lastOptions: null,
}));

vi.mock('./passport.js', () => ({
  passport: {
    authenticate: (_name, options) => {
      h.lastOptions = options;
      return (req, res, next) => h.behavior(req, res, next);
    },
  },
}));

const { coreRouter } = await import('./routes.js');
const { bearerToken } = await import('./middleware/bearerToken.js');
const { clearHandoffs, createHandoff } = await import('./oauthHandoff.js');

function makeRequest(app, { path, method = 'GET', headers, body, redirect }) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', async () => {
      const { port } = server.address();
      try {
        const res = await originalFetch(`http://127.0.0.1:${port}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          redirect,
        });
        const data = await res.json().catch(() => null);
        server.close(() => resolve({ status: res.status, data, headers: res.headers }));
      } catch (err) {
        server.close(() => reject(err));
      }
    });
  });
}

function buildApp({ session } = {}) {
  const app = express();
  app.use(express.json());
  // Заглушка сессии: start/callback/finish читают и пишут поля сессии.
  app.use((req, _res, next) => {
    const current = session ?? {};
    current.save ??= (cb) => cb();
    current.destroy ??= (cb) => cb();
    req.session = current;
    next();
  });
  // req.user подставляется до роутера, как это делает bearerToken в index.mjs.
  app.use(bearerToken);
  app.use('/api/auth', coreRouter);
  return app;
}

function postCode(code) {
  return {
    path: '/api/auth/exchange',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { code },
  };
}

describe('/api/auth', () => {
  beforeEach(() => {
    clearHandoffs();
    h.behavior = (_req, _res, next) => next();
    h.lastOptions = null;
  });

  it('me отвечает авторизацией по Bearer-токену', async () => {
    const res = await makeRequest(buildApp(), {
      path: '/api/auth/me',
      headers: { authorization: 'Bearer tok' },
    });

    expect(res.status).toBe(200);
    expect(res.data.authenticated).toBe(true);
  });

  it('me отвечает анонимом без токена', async () => {
    const res = await makeRequest(buildApp(), { path: '/api/auth/me' });

    expect(res.data.authenticated).toBe(false);
  });

  it('exchange отдаёт токен и не отдаёт refresh_token', async () => {
    const { code } = createHandoff({ accessToken: 'tok', refreshToken: 'secret', expiresAt: 7 });

    const res = await makeRequest(buildApp(), postCode(code));

    expect(res.status).toBe(200);
    expect(res.data.accessToken).toBe('tok');
    expect(res.data.expiresAt).toBe(7);
    expect(res.data.refreshToken).toBeUndefined();
  });

  it('exchange отказывает повторному использованию кода', async () => {
    const { code } = createHandoff({ accessToken: 'tok' });
    const app = buildApp();

    await makeRequest(app, postCode(code));
    const second = await makeRequest(app, postCode(code));

    expect(second.status).toBe(401);
  });

  it('exchange отказывает запросу без кода', async () => {
    const res = await makeRequest(buildApp(), {
      path: '/api/auth/exchange',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: {},
    });

    expect(res.status).toBe(401);
  });

  it('callback при ошибке обмена редиректит в диплинк с auth=failed, а не 500', async () => {
    h.behavior = (_req, _res, next) => next(new Error('token exchange failed'));
    const app = buildApp({
      session: { mobileRedirectUri: 'ru.cuei.player://oauth/yandex/callback' },
    });

    const res = await makeRequest(app, {
      path: '/api/auth/yandex/callback',
      redirect: 'manual',
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('auth=failed');
  });

  it('в вебе start привязывает callback к origin фронта', async () => {
    process.env.YANDEX_REDIRECT_URI_WEB = 'https://localhost:5173/api/auth/yandex/callback';
    const session = {};
    h.behavior = (_req, res) => res.status(204).end();

    try {
      const res = await makeRequest(buildApp({ session }), { path: '/api/auth/yandex/start' });

      expect(res.status).toBe(204);
      expect(h.lastOptions.callbackURL).toBe('https://localhost:5173/api/auth/yandex/callback');
      expect(session.oauthCallbackURL).toBe('https://localhost:5173/api/auth/yandex/callback');
    } finally {
      delete process.env.YANDEX_REDIRECT_URI_WEB;
    }
  });

  it('в APK start не подменяет callback адресом веба', async () => {
    process.env.YANDEX_REDIRECT_URI_WEB = 'https://localhost:5173/api/auth/yandex/callback';
    const session = {};
    h.behavior = (_req, res) => res.status(204).end();

    try {
      await makeRequest(buildApp({ session }), {
        path: `/api/auth/yandex/start?redirect_uri=${encodeURIComponent('ru.cuei.player://oauth/yandex/callback')}`,
      });

      expect(session.mobileRedirectUri).toBe('ru.cuei.player://oauth/yandex/callback');
      expect(h.lastOptions.callbackURL).toBeUndefined();
    } finally {
      delete process.env.YANDEX_REDIRECT_URI_WEB;
    }
  });

  it('callback возвращает в приложение, когда passport пересоздал сессию', async () => {
    const session = { mobileRedirectUri: 'ru.cuei.player://oauth/yandex/callback' };
    // Passport при логине вызывает regenerate: старые поля сессии теряются,
    // если не попросить keepSessionInfo.
    h.behavior = (req, _res, next) => {
      const keep = h.lastOptions.keepSessionInfo === true;
      const prev = req.session;
      req.session = keep ? { ...prev } : {};
      next();
    };

    const res = await makeRequest(buildApp({ session }), {
      path: '/api/auth/yandex/callback',
      headers: { authorization: 'Bearer tok' },
      redirect: 'manual',
    });

    expect(res.status).toBe(302);
    expect(h.lastOptions.keepSessionInfo).toBe(true);
    expect(res.headers.get('location')).toMatch(/^ru\.cuei\.player:\/\/oauth\/yandex\/callback\?code=.+/);
  });

  it('callback меняет код с тем же redirect_uri, что был в start', async () => {
    const session = { oauthCallbackURL: 'https://localhost:5173/api/auth/yandex/callback' };

    const res = await makeRequest(buildApp({ session }), {
      path: '/api/auth/yandex/callback',
      redirect: 'manual',
    });

    expect(res.status).toBe(302);
    expect(h.lastOptions.callbackURL).toBe('https://localhost:5173/api/auth/yandex/callback');
    // Адрес привязан к одному входу и после успеха не нужен.
    expect(session.oauthCallbackURL).toBeUndefined();
  });
});
