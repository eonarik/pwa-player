// server/src/playlist-import/routes.js

import { Router } from 'express';
import { importPlaylist } from './service.js';
import { RateLimitError } from '../plugins/zvuk/sberzvuk-api.js';
import { logger } from '../shared/logger.js';

export const playlistImportRoutes = Router();

playlistImportRoutes.get('/playlist', async (req, res) => {
  const url = req.query.url;
  const userToken = req.headers['x-zvuk-token'];

  try {
    const result = await importPlaylist(url, userToken);
    return res.json(result);
  } catch (err) {
    if (err instanceof RateLimitError) {
      return res.status(429).json({ error: 'Zvuk rate limit' });
    }

    const status = err.status || 500;
    if (status >= 500) {
      logger.error(`[playlist-import] ${err.message?.slice(0, 200)}`);
    }
    return res.status(status).json({ error: err.message, reason: err.code });
  }
});
