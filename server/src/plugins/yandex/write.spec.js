// server/src/plugins/yandex/write.spec.js

// oxlint-disable vitest/require-mock-type-parameters

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import http from 'node:http';
import {
  yandexCreateFolder,
  yandexDeleteResource,
  yandexMoveResource,
  yandexGetUploadUrl,
  yandexResourceMeta,
} from '../../shared/yandexApi.js';

// Сохраняем оригинальный fetch ДО моков (для запросов к локальному серверу).
const originalFetch = globalThis.fetch;

// PUT на upload-href внутри /upload.
const putFetch = vi.fn();

// Мокаем yandexApi
vi.mock('../../shared/yandexApi.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    yandexCreateFolder: vi.fn(async () => ({ status: 201 })),
    yandexDeleteResource: vi.fn(async () => ({ status: 204 })),
    yandexMoveResource: vi.fn(async () => ({ status: 201 })),
    yandexGetUploadUrl: vi.fn(async () => ({ href: 'https://upload.example.test/', method: 'PUT' })),
    // По умолчанию файла нет (404). Тесты конфликта переопределяют.
    yandexResourceMeta: vi.fn(async () => {
      const err = new Error('not found');
      err.status = 404;
      throw err;
    }),
  };
});

// Мокаем requireSession: пропускаем, если есть req.user.accessToken (ставит тестовый harness).
vi.mock('../../core/index.js', () => ({
  requireSession: (req, res, next) => {
    if (!req.user?.accessToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    next();
  },
}));

const { yandexRoutes } = await import('./routes.js');

function makeRequest(app, method, path, { body, session } = {}) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', async () => {
      const port = server.address().port;
      try {
        const finalHeaders = {
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(session ? { 'X-Test-Session': JSON.stringify(session) } : {}),
        };

        const res = await originalFetch(`http://127.0.0.1:${port}${path}`, {
          method,
          headers: finalHeaders,
          // oxlint-disable-next-line unicorn/no-invalid-fetch-options
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });

        const data = await res.json().catch(() => null);
        server.close(() => resolve({ status: res.status, data }));
      } catch (err) {
        server.close(() => reject(err));
      }
    });
  });
}

function buildApp() {
  const app = express();
  app.use(express.json());

  // Подставляем тестового пользователя для requireSession.
  app.use((req, _res, next) => {
    const header = req.headers['x-test-session'];
    if (header) {
      try {
        req.user = JSON.parse(header);
      } catch {
        req.user = null;
      }
    } else {
      req.user = null;
    }
    next();
  });

  app.use('/api/disk', yandexRoutes);

  app.use((err, _req, res, _next) => {
    const status = Number.isFinite(err?.status) ? err.status : 500;
    res.status(status).json({ error: err?.message ?? 'Internal server error' });
  });

  return app;
}

const SESSION = { accessToken: 'test-token' };

/** PUT с сырым телом (для /upload, где express.raw). */
function putRaw(app, path, { session, body }) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', async () => {
      const port = server.address().port;
      try {
        const res = await originalFetch(`http://127.0.0.1:${port}${path}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'audio/mpeg',
            ...(session ? { 'X-Test-Session': JSON.stringify(session) } : {}),
          },
          body,
        });
        const data = await res.json().catch(() => null);
        server.close(() => resolve({ status: res.status, data }));
      } catch (err) {
        server.close(() => reject(err));
      }
    });
  });
}

describe('yandex: POST /folder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('401 без сессии', async () => {
    const res = await makeRequest(buildApp(), 'POST', '/api/disk/folder', { body: { name: '1' } });
    expect(res.status).toBe(401);
  });

  it('400 без name', async () => {
    const res = await makeRequest(buildApp(), 'POST', '/api/disk/folder', {
      body: { path: '/' },
      session: SESSION,
    });
    expect(res.status).toBe(400);
    expect(res.data.error).toContain('name is required');
  });

  it('200 — создаёт папку в app:/<path>/<name>', async () => {
    const res = await makeRequest(buildApp(), 'POST', '/api/disk/folder', {
      body: { path: '/Music', name: 'Album' },
      session: SESSION,
    });
    expect(res.status).toBe(200);
    expect(res.data.ok).toBe(true);
    expect(yandexCreateFolder).toHaveBeenCalledOnce();
    const call = yandexCreateFolder.mock.calls[0];
    expect(call).toBeDefined();
    expect(call[1]).toBe('app:/Music/Album');
  });

  it('200 — создание в корне', async () => {
    const res = await makeRequest(buildApp(), 'POST', '/api/disk/folder', {
      body: { path: '/', name: 'Root' },
      session: SESSION,
    });
    expect(res.status).toBe(200);
    const call = yandexCreateFolder.mock.calls[0];
    expect(call).toBeDefined();
    expect(call[1]).toBe('app:/Root');
  });

  it('409 — папка уже существует', async () => {
    yandexCreateFolder.mockRejectedValueOnce(Object.assign(new Error('Conflict'), { status: 409 }));
    const res = await makeRequest(buildApp(), 'POST', '/api/disk/folder', {
      body: { path: '/', name: '1' },
      session: SESSION,
    });
    expect(res.status).toBe(409);
    expect(res.data.error).toContain('уже существует');
  });
});

describe('yandex: DELETE /resource', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('401 без сессии', async () => {
    const res = await makeRequest(buildApp(), 'DELETE', '/api/disk/resource?path=/Music/1');
    expect(res.status).toBe(401);
  });

  it('400 без path', async () => {
    const res = await makeRequest(buildApp(), 'DELETE', '/api/disk/resource', { session: SESSION });
    expect(res.status).toBe(400);
    expect(res.data.error).toContain('path is required');
  });

  it('200 — удаляет', async () => {
    const res = await makeRequest(buildApp(), 'DELETE', '/api/disk/resource?path=/Music/1', {
      session: SESSION,
    });
    expect(res.status).toBe(200);
    expect(res.data.ok).toBe(true);
    expect(yandexDeleteResource).toHaveBeenCalledOnce();
    const call = yandexDeleteResource.mock.calls[0];
    expect(call).toBeDefined();
    expect(call[1]).toBe('app:/Music/1');
  });

  it('404 — ресурс не найден', async () => {
    yandexDeleteResource.mockRejectedValueOnce(Object.assign(new Error('Not found'), { status: 404 }));
    const res = await makeRequest(buildApp(), 'DELETE', '/api/disk/resource?path=/Music/1', {
      session: SESSION,
    });
    expect(res.status).toBe(404);
  });
});

describe('yandex: POST /move', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('401 без сессии', async () => {
    const res = await makeRequest(buildApp(), 'POST', '/api/disk/move', {
      body: { fromPath: '/a', toPath: '/b' },
    });
    expect(res.status).toBe(401);
  });

  it('400 без fromPath/toPath', async () => {
    const res = await makeRequest(buildApp(), 'POST', '/api/disk/move', {
      body: { fromPath: '/a' },
      session: SESSION,
    });
    expect(res.status).toBe(400);
    expect(res.data.error).toContain('fromPath and toPath');
  });

  it('200 — перемещает (клиентские пути → app:/)', async () => {
    const res = await makeRequest(buildApp(), 'POST', '/api/disk/move', {
      body: { fromPath: '/Music/a', toPath: '/Other/b' },
      session: SESSION,
    });
    expect(res.status).toBe(200);
    expect(res.data.ok).toBe(true);
    expect(yandexMoveResource).toHaveBeenCalledOnce();
    const call = yandexMoveResource.mock.calls[0];
    expect(call).toBeDefined();
    expect(call[1]).toBe('app:/Music/a');
    expect(call[2]).toBe('app:/Other/b');
  });

  it('409 — целевой ресурс существует', async () => {
    yandexMoveResource.mockRejectedValueOnce(Object.assign(new Error('Conflict'), { status: 409 }));
    const res = await makeRequest(buildApp(), 'POST', '/api/disk/move', {
      body: { fromPath: '/a', toPath: '/b' },
      session: SESSION,
    });
    expect(res.status).toBe(409);
  });

  it('404 — исходный ресурс не найден', async () => {
    yandexMoveResource.mockRejectedValueOnce(Object.assign(new Error('Not found'), { status: 404 }));
    const res = await makeRequest(buildApp(), 'POST', '/api/disk/move', {
      body: { fromPath: '/a', toPath: '/b' },
      session: SESSION,
    });
    expect(res.status).toBe(404);
  });
});

describe('yandex: PUT /upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    putFetch.mockReset();
    putFetch.mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', putFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('401 без сессии', async () => {
    const res = await makeRequest(buildApp(), 'PUT', '/api/disk/upload?path=/Music/1&name=track.mp3', {
      session: null,
    });
    expect(res.status).toBe(401);
  });

  it('400 без name', async () => {
    const res = await makeRequest(buildApp(), 'PUT', '/api/disk/upload?path=/Music/1', {
      session: SESSION,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
    expect(res.status).toBe(400);
    expect(res.data.error).toContain('name is required');
  });

  it('200 — загружает файл (через yandexGetUploadUrl + fetch PUT)', async () => {
    const res = await putRaw(
      buildApp(),
      `/api/disk/upload?path=${encodeURIComponent('/Music/1')}&name=track.mp3`,
      { session: SESSION, body: Buffer.from('fake-mp3-data') },
    );

    expect(res.status).toBe(200);
    expect(res.data.ok).toBe(true);
    expect(yandexGetUploadUrl).toHaveBeenCalledOnce();
    expect(putFetch).toHaveBeenCalledOnce();
  });

  it('409 — файл уже существует, overwrite не запрошен', async () => {
    yandexResourceMeta.mockImplementation(async () => ({ name: 'track.mp3', type: 'file' }));

    const res = await putRaw(
      buildApp(),
      `/api/disk/upload?path=${encodeURIComponent('/Music/1')}&name=track.mp3`,
      { session: SESSION, body: Buffer.from('fake') },
    );
    expect(res.status).toBe(409);
    expect(res.data.exists).toBe(true);
  });

  it('200 при 409 — если overwrite=1', async () => {
    yandexResourceMeta.mockImplementation(async () => ({ name: 'track.mp3', type: 'file' }));

    const res = await putRaw(
      buildApp(),
      `/api/disk/upload?path=${encodeURIComponent('/Music/1')}&name=track.mp3&overwrite=1`,
      { session: SESSION, body: Buffer.from('fake') },
    );
    expect(res.status).toBe(200);
    expect(res.data.ok).toBe(true);
  });

  it('400 — name с slash запрещён', async () => {
    const res = await makeRequest(buildApp(), 'PUT', '/api/disk/upload?path=/Music/1&name=a/b', {
      session: SESSION,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
    expect(res.status).toBe(400);
    expect(res.data.error).toContain('name is required');
  });
});
