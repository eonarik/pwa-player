// server/src/playlist-import/index.js

import { Router } from 'express';
import { playlistImportRoutes } from './routes.js';

export const router = Router();
router.use(playlistImportRoutes);

export const prefix = '/api/import';