// server/src/shared/createAppServer.spec.js

import { describe, it, expect } from 'vitest';
import { Server as HttpServer } from 'node:http';
import { Server as HttpsServer } from 'node:https';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createAppServer, resolveTls } from './createAppServer.js';

// Самоподписанная пара для localhost: тест не зависит от локального server/certs.
const CERTS_DIR = fileURLToPath(new URL('./__fixtures__/tls', import.meta.url));
const MISSING_DIR = join(CERTS_DIR, 'missing');

const app = (_req, res) => res.end('ok');

describe('createAppServer', () => {
  it('без HTTPS отдаёт http-сервер даже при наличии сертификатов', () => {
    const { server, tls } = createAppServer(app, { https: 'false', certsDir: CERTS_DIR });

    expect(tls.enabled).toBe(false);
    expect(server).toBeInstanceOf(HttpServer);
    expect(server).not.toBeInstanceOf(HttpsServer);
  });

  it('при незаданном HTTPS отдаёт http-сервер', () => {
    const { server, tls } = createAppServer(app, { certsDir: CERTS_DIR });

    expect(tls.enabled).toBe(false);
    expect(server).toBeInstanceOf(HttpServer);
  });

  it('без сертификатов при HTTPS=true отдаёт http-сервер, а не падает', () => {
    const { server, tls } = createAppServer(app, { https: 'true', certsDir: MISSING_DIR });

    expect(tls.enabled).toBe(false);
    expect(server).toBeInstanceOf(HttpServer);
  });

  it('с сертификатами при HTTPS=true отдаёт https-сервер', () => {
    const { server, tls } = createAppServer(app, { https: 'true', certsDir: CERTS_DIR });

    expect(tls.enabled).toBe(true);
    expect(server).toBeInstanceOf(HttpsServer);
    expect(server).not.toBeInstanceOf(HttpServer);
  });

  it('resolveTls возвращает пути к файлам ключа и сертификата', () => {
    const tls = resolveTls({ https: 'true', certsDir: CERTS_DIR });

    expect(tls.keyFile).toBe(join(CERTS_DIR, 'key.pem'));
    expect(tls.certFile).toBe(join(CERTS_DIR, 'cert.pem'));
  });
});
