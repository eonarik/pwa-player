// server/src/plugins/yandex/routes.js

import express, { Router } from 'express';
import { requireSession } from '../../core/index.js';
import { YandexApiError } from '../../shared/errors.js';
import {
  yandexListResources,
  yandexDownloadHref,
  yandexResourceMeta,
  yandexDownloadText,
  yandexUploadText,
  yandexCreateFolder,
  yandexDeleteResource,
  yandexMoveResource,
  yandexGetUploadUrl,
} from '../../shared/yandexApi.js';
import { resolveDiskPath, toClientPath } from './service.js';
import { isAudioFile } from '../../shared/audio.js';
import { logger } from '../../shared/logger.js';

export const yandexRoutes = Router();
yandexRoutes.use(requireSession);

// 30 МБ + запас на заголовки. express.raw парсит body в Buffer.
const uploadMiddleware = express.raw({ type: '*/*', limit: '35mb' });

// Кеш реального пути папки приложения на Диске.
let appRealRoot = null;

/**
 * Скрытый файл — если имя начинается с точки И в нём есть еще одна точка.
 * (Например, .settings.json — скрытый, а .txt — нет).
 */
function isHiddenFile(name) {
  return name.startsWith('.') && name.indexOf('.', 1) !== -1;
}

yandexRoutes.get('/resources', async (req, res, next) => {
  const clientPath = typeof req.query.path === 'string' ? req.query.path : '/';
  const token = req.user.accessToken;

  try {
    const path = resolveDiskPath(clientPath);
    const data = await yandexListResources(token, path);

    if (path === 'app:/' && data.path) {
      appRealRoot = data.path;
    }

    // Фильтруем элементы и преобразуем пути
    let items = (data._embedded?.items || [])
      .filter((item) => {
        // Не отдаем на фронтенд скрытые файлы
        if (item.type === 'file' && isHiddenFile(item.name)) {
          return false;
        }
        return true;
      })
      .map((item) => {
        let itemPath = item.path;

        // Отрезаем реальный путь приложения от пути элемента
        if (appRealRoot && itemPath.startsWith(appRealRoot)) {
          itemPath = itemPath.slice(appRealRoot.length);
          if (itemPath.startsWith('/')) itemPath = itemPath.slice(1);
        } else if (itemPath.startsWith('disk:/')) {
          // Fallback: если по какой-то причине appRealRoot еще не установлен,
          // хотя бы отрезаем 'disk:/', чтобы не было дубля.
          itemPath = itemPath.replace('disk:/', '');
        }

        return {
          ...item,
          path: itemPath,
          isAudio: item.type === 'file' && isAudioFile(item.name),
        };
      });

    data._embedded = { ...data._embedded, items };
    data.total = items.length;
    data.path = clientPath;
    data.items = items;

    res.json(data);
  } catch (err) {
    if (err instanceof YandexApiError) {
      const status = Number.isFinite(err.status) ? err.status : 500;
      res.status(status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

yandexRoutes.get('/download', async (req, res, next) => {
  const clientPath = typeof req.query.path === 'string' ? req.query.path : '';
  if (!clientPath) {
    res.status(400).json({ error: 'path is required' });
    return;
  }

  try {
    const path = resolveDiskPath(clientPath);
    const href = await yandexDownloadHref(req.user.accessToken, path);
    if (!href) {
      res.status(404).json({ error: 'Download link not found' });
      return;
    }

    const fileResponse = await fetch(href);
    if (!fileResponse.ok || !fileResponse.body) {
      res.status(fileResponse.status).json({ error: 'Failed to fetch file' });
      return;
    }

    const contentType = fileResponse.headers.get('Content-Type') || 'audio/mpeg';
    const contentLength = fileResponse.headers.get('Content-Length');
    res.setHeader('Content-Type', contentType);
    if (contentLength) res.setHeader('Content-Length', contentLength);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');

    const reader = fileResponse.body.getReader();
    const pump = async () => {
      const { done, value } = await reader.read();
      if (done) {
        res.end();
        return;
      }
      res.write(value);
      return pump();
    };
    await pump();
  } catch (err) {
    if (res.headersSent || res.writableEnded) {
      res.destroy();
      return;
    }
    next(err);
  }
});

yandexRoutes.get('/text', async (req, res, next) => {
  const clientPath = typeof req.query.path === 'string' ? req.query.path : '';
  if (!clientPath) {
    res.status(400).json({ error: 'path is required' });
    return;
  }

  try {
    const path = resolveDiskPath(clientPath);
    const meta = await yandexResourceMeta(req.user.accessToken, path);
    const content = await yandexDownloadText(req.user.accessToken, path);

    res.json({
      content: content ?? '',
      modified: meta.modified ?? null,
      size: meta.size ?? null,
    });
  } catch (err) {
    next(err);
  }
});

yandexRoutes.put('/text', async (req, res, next) => {
  const clientPath = typeof req.query.path === 'string' ? req.query.path : '';
  if (!clientPath) {
    res.status(400).json({ error: 'path is required' });
    return;
  }

  const content = typeof req.body?.content === 'string' ? req.body.content : null;
  if (content === null) {
    res.status(400).json({ error: 'content is required' });
    return;
  }

  try {
    const path = resolveDiskPath(clientPath);
    await yandexUploadText(req.user.accessToken, path, content);
    const meta = await yandexResourceMeta(req.user.accessToken, path);
    res.json({ ok: true, modified: meta.modified ?? null });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /folder  body: { path: parentClientPath, name }
 * Создаёт папку внутри app:/<path>/<name>.
 */
yandexRoutes.post('/folder', async (req, res, next) => {
  const { path: rawPath = '/', name } = req.body || {};
  if (!name || typeof name !== 'string') {
    res.status(400).json({ error: 'name is required' });
    return;
  }

  try {
    const parentPath = resolveDiskPath(rawPath);
    const fullPath = `${parentPath}${parentPath.endsWith('/') ? '' : '/'}${name}`;
    await yandexCreateFolder(req.user.accessToken, fullPath);
    res.json({ ok: true, path: toClientPath(fullPath) });
  } catch (err) {
    if (err.status === 409) {
      res.status(409).json({ error: 'Папка уже существует' });
      return;
    }
    next(err);
  }
});

/**
 * DELETE /resource?path=...
 * Удаляет ресурс по клиентскому пути. Яндекс удаляет папки рекурсивно сам.
 */
yandexRoutes.delete('/resource', async (req, res, next) => {
  const clientPath = typeof req.query.path === 'string' ? req.query.path : '';
  if (!clientPath) {
    res.status(400).json({ error: 'path is required' });
    return;
  }

  try {
    const path = resolveDiskPath(clientPath);
    await yandexDeleteResource(req.user.accessToken, path);
    res.json({ ok: true });
  } catch (err) {
    if (err.status === 404) {
      res.status(404).json({ error: 'Ресурс не найден' });
      return;
    }
    next(err);
  }
});

/**
 * POST /move  body: { fromPath, toPath } (оба — клиентские пути)
 * Переименовывает/перемещает ресурс.
 */
yandexRoutes.post('/move', async (req, res, next) => {
  const { fromPath: rawFrom, toPath: rawTo } = req.body || {};
  if (!rawFrom || !rawTo) {
    res.status(400).json({ error: 'fromPath and toPath are required' });
    return;
  }

  try {
    const fromPath = resolveDiskPath(rawFrom);
    const toPath = resolveDiskPath(rawTo);
    await yandexMoveResource(req.user.accessToken, fromPath, toPath);
    res.json({ ok: true, fromPath: toClientPath(fromPath), toPath: toClientPath(toPath) });
  } catch (err) {
    if (err.status === 409) {
      res.status(409).json({ error: 'Ресурс с таким именем уже существует' });
      return;
    }
    if (err.status === 404) {
      res.status(404).json({ error: 'Ресурс не найден' });
      return;
    }
    next(err);
  }
});

/**
 * PUT /upload?path=<parentClientPath>&name=<fileName>&overwrite=<0|1>
 * body: raw (audio/*), ≤ 35 МБ.
 *
 * Конфликт имён решается на сервере: без overwrite существующий файл
 * возвращает 409 { exists: true }, клиент предлагает перезаписать или
 * переименовать. Правило Яндекс.Диска (молчаливая перезапись) наружу не течёт.
 */
yandexRoutes.put('/upload', uploadMiddleware, async (req, res, next) => {
  const rawParent = typeof req.query.path === 'string' ? req.query.path : '/';
  const name = typeof req.query.name === 'string' ? req.query.name : '';
  const overwrite = req.query.overwrite === '1' || req.query.overwrite === 'true';

  if (!name || /[/\\]/.test(name)) {
    res.status(400).json({ error: 'name is required' });
    return;
  }
  if (!Buffer.isBuffer(req.body)) {
    res.status(400).json({ error: 'Invalid body' });
    return;
  }

  try {
    const parentPath = resolveDiskPath(rawParent);
    const fullPath = `${parentPath}${parentPath.endsWith('/') ? '' : '/'}${name}`;

    if (!overwrite) {
      const exists = await yandexResourceMeta(req.user.accessToken, fullPath).then(
        () => true,
        (err) => {
          if (err.status === 404) return false;
          throw err;
        },
      );
      if (exists) {
        res.status(409).json({ error: 'Файл с таким именем уже существует', exists: true });
        return;
      }
    }

    const uploadMeta = await yandexGetUploadUrl(req.user.accessToken, fullPath);
    const putResponse = await fetch(uploadMeta.href, {
      method: 'PUT',
      body: req.body,
      headers: {
        'Content-Type': req.headers['content-type'] || 'audio/mpeg',
      },
    });

    if (!putResponse.ok) {
      res.status(putResponse.status).json({ error: `Upload failed: ${putResponse.status}` });
      return;
    }

    res.json({ ok: true, path: toClientPath(fullPath) });
  } catch (err) {
    if (err instanceof YandexApiError) {
      const status = Number.isFinite(err.status) ? err.status : 500;
      res.status(status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Error handler
yandexRoutes.use((err, _req, res, _next) => {
  if (err instanceof YandexApiError) {
    const status = Number.isFinite(err.status) ? err.status : 500;
    logger.warn(`[yandex] API error ${status}: ${err.message?.slice(0, 200)}`);
    res.status(status).json({ error: err.message });
    return;
  }
  logger.error('[yandex] unexpected error:', err);
  res.status(500).json({ error: 'Internal server error' });
});
