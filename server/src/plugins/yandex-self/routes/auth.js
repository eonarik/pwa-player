// server/src/plugins/yandex-self/routes/auth.js

import { Router } from 'express';
import { login } from '../auth.js';
import { createSelfSession, dropSelfSession } from '../sessions.js';
import { resolveSelfAuth, selfTokenFromRequest } from '../middleware/auth.js';

export const authRoutes = Router();

authRoutes.post('/auth', async (req, res) => {
  const { ctx, password } = req.body;
  try {
    const result = await login(ctx, password);
    if (req.session) req.session.selfAuth = result;

    // Cookie-сессия до WebView в APK не доходит, поэтому результат
    // дублируется непрозрачным токеном: клиент хранит его локально.
    const token = createSelfSession(result);

    res.json({ ok: true, allowedFolders: result.allowedFolders, token });
  } catch (err) {
    if (err.code === 'YANDEX_API_ERROR' || err.name === 'YandexApiError') {
      res.status(err.status || 500).json({ error: err.message });
      return;
    }
    if (err.message === 'Неверный пароль' || err.message === 'Контекст не найден и общий доступ не настроен') {
      res.status(401).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: err.message });
  }
});

authRoutes.post('/logout', (req, res) => {
  const token = selfTokenFromRequest(req);

  if (req.session) {
    req.session.selfAuth = null;
  }
  if (token) {
    dropSelfSession(token);
  }

  res.json({ ok: true });
});

authRoutes.get('/auth/check', (req, res) => {
  if (!resolveSelfAuth(req)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  res.json({ ok: true });
});

