// server/src/index.mjs

import 'dotenv/config';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:https';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { sessionMiddleware } from './core/session.js';
import { bearerToken } from './core/middleware/bearerToken.js';
import { passport } from './core/passport.js';
import { mountModules } from './modules.js';
import { logger } from './shared/logger.js';
import { cleanupTelemetry } from './plugins/telemetry/cleanup.js';

const app = express();

app.set('trust proxy', 1);

// Список origin через запятую. Для APK сюда добавляют `https://localhost`
// (WebView Capacitor) и `capacitor://localhost` (iOS).
const ALLOWED_ORIGINS = (process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const isAllowedOrigin = (origin) => ALLOWED_ORIGINS.includes(origin);

app.use(
  cors({
    origin: (origin, callback) => {
      // Запросы без заголовка Origin (curl, sendBeacon, same-origin) пропускаем.
      if (!origin || isAllowedOrigin(origin)) return callback(null, true);
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  }),
);

app.use(express.json({ limit: '1mb' }));
app.use(sessionMiddleware);
app.use(passport.initialize());
app.use(passport.session());
app.use(bearerToken);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'cuei-player-server', version: '0.4.0' });
});

mountModules(app);

app.use((err, _req, res, _next) => {
  const status = Number.isFinite(err?.status) ? err.status : 500;
  logger.error(`[server] ${status}: ${err?.message ?? err}`);
  res.status(status).json({ error: err?.message ?? 'Internal server error' });
});

export default app;

const PORT = Number(process.env.PORT ?? 3000);

// HTTPS включается наличием сертификата server/certs/key.pem и cert.pem.
// Нужен, чтобы redirect_uri совпадал с зарегистрированным в кабинете Яндекса:
// WebView Capacitor живёт на https://localhost, и http-сервер даёт mixed content.
const CERTS_DIR = fileURLToPath(new URL('../certs', import.meta.url));
const TLS_KEY = join(CERTS_DIR, 'key.pem');
const TLS_CERT = join(CERTS_DIR, 'cert.pem');
const useTls = process.env.HTTPS !== 'false' && existsSync(TLS_KEY) && existsSync(TLS_CERT);

if (useTls) {
  const options = {
    key: readFileSync(TLS_KEY),
    cert: readFileSync(TLS_CERT),
  };
  createServer(options, app).listen(PORT, () => {
    logger.info(`[server] listening on https://localhost:${PORT}`);
  });
} else {
  createServer(app).listen(PORT, () => {
    logger.info(`[server] listening on http://localhost:${PORT}`);
  });
}

// Cleanup телеметрии: при старте и раз в сутки.
if (process.env.TELEMETRY_ENABLED !== 'false') {
  void cleanupTelemetry();
  setInterval(() => void cleanupTelemetry(), 24 * 60 * 60 * 1000).unref();
}
