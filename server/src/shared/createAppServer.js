// server/src/shared/createAppServer.js

import { existsSync, readFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { join } from 'node:path';

// HTTPS включается только явным HTTPS=true и наличием пары сертификатов.
// Нужен локально для Capacitor: WebView живёт на https://localhost, и http-сервер
// даёт mixed content. На проде TLS терминирует nginx, поэтому там HTTPS не задан.
export function resolveTls({ https, certsDir } = {}) {
  const keyFile = certsDir ? join(certsDir, 'key.pem') : null;
  const certFile = certsDir ? join(certsDir, 'cert.pem') : null;
  const enabled = https === 'true' && !!keyFile && existsSync(keyFile) && existsSync(certFile);

  return { enabled, keyFile, certFile };
}

export function createAppServer(app, options) {
  const tls = resolveTls(options);

  if (!tls.enabled) {
    return { server: createHttpServer(app), tls };
  }

  const server = createHttpsServer({ key: readFileSync(tls.keyFile), cert: readFileSync(tls.certFile) }, app);

  return { server, tls };
}
