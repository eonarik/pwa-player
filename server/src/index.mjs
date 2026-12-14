// server/src/index.mjs

import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { sessionMiddleware } from './core/session.js';
import { bearerToken } from './core/middleware/bearerToken.js';
import { passport } from './core/passport.js';
import { mountModules } from './modules.js';
import { createAppServer } from './shared/createAppServer.js';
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

// На проде TLS терминирует nginx, поэтому там HTTPS не задан: иначе nginx шлёт
// plain http на TLS-порт и отвечает 502. Локально HTTPS=true поднимает TLS
// (см. server/src/shared/createAppServer.js).
const CERTS_DIR = fileURLToPath(new URL('../certs', import.meta.url));
const { server, tls } = createAppServer(app, { https: process.env.HTTPS, certsDir: CERTS_DIR });

server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    logger.error(
      `[server] порт ${PORT} занят: останови старый процесс (pm2 stop cuei-backend / docker compose down) или задай другой PORT в server/.env`,
    );
  } else {
    logger.error(`[server] listen failed: ${err?.message ?? err}`);
  }
  process.exit(1);
});

server.listen(PORT, () => {
  logger.info(`[server] listening on ${tls.enabled ? 'https' : 'http'}://localhost:${PORT}`);
});

// Cleanup телеметрии: при старте и раз в сутки.
if (process.env.TELEMETRY_ENABLED !== 'false') {
  void cleanupTelemetry();
  setInterval(() => void cleanupTelemetry(), 24 * 60 * 60 * 1000).unref();
}
