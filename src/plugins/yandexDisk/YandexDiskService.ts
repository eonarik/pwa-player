// src/plugins/yandexDisk/YandexDiskService.ts

import { compareStrings } from '@/utils/sort';
import { apiClient, type AuthProvider } from '@/services/api/ApiClient';
import { apiUrl } from '@/services/api/baseUrl';
import { AuthError } from '@/services/api/errors';
import { UploadConflictError } from '@/shared/upload';
import type { YandexResourcesResponse, YandexResourceItem } from './types';
import { logger } from '@/utils/logger';
import { isNativePlatform } from '@/services/platform';
import { loadOAuthToken } from '@/services/auth/oauthTokenStore';

const REQUEST_TIMEOUT_MS = 10_000;
const DISCONNECTED_KEY = 'yandex-disconnected';
const CONNECTED_KEY = 'yandex-connected';

export interface TextFileResponse {
  content: string;
  modified: string | null;
  size: number | null;
}

export interface WriteTextFileResponse {
  ok: boolean;
  modified: string | null;
}

export class YandexDiskService implements AuthProvider {
  readonly id = 'yandex';
  readonly healthUrl = '/api/auth/me';

  private static instance: YandexDiskService | null = null;

  private constructor() {
    apiClient.registerProvider(this);
  }

  static getInstance(): YandexDiskService {
    if (!YandexDiskService.instance) {
      YandexDiskService.instance = new YandexDiskService();
    }
    return YandexDiskService.instance;
  }

  // --- AuthProvider ----------------------------------------------------

  isAccessValid(): boolean {
    return true;
  }

  hasRefreshToken(): boolean {
    return false;
  }

  async refreshAccess(): Promise<boolean> {
    return false;
  }

  /**
   * В APK вход прошёл во внешнем браузере и вернулся диплинком с кодом:
   * cookie-сессия осталась там же, поэтому токен уходит заголовком.
   * В браузере и PWA заголовков нет - работает cookie-сессия.
   *
   * Просроченный токен стор отдаёт как null, поэтому он не уходит в запросе:
   * сервер ответит 401 и пользователь увидит приглашение войти заново.
   */
  getAuthHeaders(): Record<string, string> {
    if (!isNativePlatform()) return {};

    const token = loadOAuthToken(this.id);
    return token ? { Authorization: `Bearer ${token.accessToken}` } : {};
  }

  // --- IYandexService --------------------------------------------------

  isDisconnected(): boolean {
    if (localStorage.getItem(DISCONNECTED_KEY) === 'true') return true;
    return localStorage.getItem(CONNECTED_KEY) !== 'true';
  }

  setDisconnected(val: boolean) {
    if (val) {
      localStorage.setItem(DISCONNECTED_KEY, 'true');
      localStorage.removeItem(CONNECTED_KEY);
    } else {
      localStorage.removeItem(DISCONNECTED_KEY);
      localStorage.setItem(CONNECTED_KEY, 'true');
    }
  }

  setConnected(val: boolean) {
    if (val) localStorage.setItem(CONNECTED_KEY, 'true');
    else localStorage.removeItem(CONNECTED_KEY);
  }

  async ping(): Promise<boolean> {
    try {
      const res = await fetch(apiUrl('/api/health'), {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async listResources(path = '/'): Promise<YandexResourcesResponse> {
    const normalized = path || '/';
    const query = `path=${encodeURIComponent(normalized)}`;

    try {
      const response = await apiClient.fetch(apiUrl(`/api/disk/resources?${query}`), {
        auth: this.id,
        method: 'GET',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        const error = (await response.json().catch(() => ({ error: 'Unknown error' }))) as {
          error?: string;
        };
        throw new Error(error.error ?? `HTTP ${response.status}`);
      }

      const data = (await response.json()) as YandexResourcesResponse & {
        items?: YandexResourceItem[];
      };
      const items = data.items || data._embedded?.items || [];
      items.sort((a, b) => compareStrings(a.name, b.name));

      return { ...data, items, total: items.length };
    } catch (err) {
      if (err instanceof AuthError) throw err;
      if (err instanceof DOMException && err.name === 'TimeoutError') {
        throw new Error(`Таймаут запроса к Диску: ${path}`);
      }
      if (err instanceof TypeError && err.message.includes('fetch')) {
        throw new Error(`Сервер недоступен: ${path}`);
      }
      throw err;
    }
  }

  buildDownloadUrl(path: string): string {
    const query = `path=${encodeURIComponent(path)}`;
    return `/api/disk/download?${query}`;
  }

  async readTextFile(remotePath: string): Promise<TextFileResponse | null> {
    const query = `path=${encodeURIComponent(remotePath)}`;

    try {
      const res = await apiClient.fetch(`/api/disk/text?${query}`, {
        auth: this.id,
        method: 'GET',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!res.ok) return null;

      return (await res.json()) as TextFileResponse;
    } catch (err) {
      if (err instanceof AuthError) throw err;
      logger.error(`[yandex] readTextFile failed for "${remotePath}"`, err);
      return null;
    }
  }

  async writeTextFile(remotePath: string, content: string): Promise<WriteTextFileResponse> {
    const query = `path=${encodeURIComponent(remotePath)}`;

    const res = await apiClient.fetch(`/api/disk/text?${query}`, {
      auth: this.id,
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      const error = (await res.json().catch(() => ({ error: 'Unknown error' }))) as {
        error?: string;
      };
      throw new Error(error.error ?? `HTTP ${res.status}`);
    }

    return (await res.json()) as WriteTextFileResponse;
  }

  // --- Write API (0.18.0) ---------------------------------------------

  /**
   * Создаёт папку `name` внутри `parentPath`.
   * 400 — нет name, 409 — уже существует.
   * Возвращает { ok, path } (полный путь на Диске).
   */
  async createFolder(parentPath: string, name: string): Promise<{ ok: true; path: string }> {
    const res = await apiClient.fetch(`/api/disk/folder`, {
      auth: this.id,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: parentPath || '/', name }),
    });

    if (!res.ok) {
      const error = (await res.json().catch(() => ({ error: 'Unknown error' }))) as {
        error?: string;
      };
      throw new Error(error.error || 'Не удалось создать папку');
    }
    return res.json() as Promise<{ ok: true; path: string }>;
  }

  /**
   * Удаляет ресурс (файл или папку). Яндекс удаляет папки рекурсивно.
   * 404 — не найден, 403 — доступ запрещён.
   */
  async removeResource(path: string): Promise<{ ok: true }> {
    const params = new URLSearchParams({ path });

    const res = await apiClient.fetch(`/api/disk/resource?${params.toString()}`, {
      auth: this.id,
      method: 'DELETE',
    });

    if (!res.ok) {
      const error = (await res.json().catch(() => ({ error: 'Unknown error' }))) as {
        error?: string;
      };
      throw new Error(error.error || 'Не удалось удалить');
    }
    return res.json() as Promise<{ ok: true }>;
  }

  /**
   * Переименовывает/перемещает ресурс.
   * 404 — не найден, 409 — цель уже существует, 403 — доступ запрещён.
   */
  async moveResource(fromPath: string, toPath: string): Promise<{ ok: true }> {
    const res = await apiClient.fetch(`/api/disk/move`, {
      auth: this.id,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromPath, toPath }),
    });

    if (!res.ok) {
      const error = (await res.json().catch(() => ({ error: 'Unknown error' }))) as {
        error?: string;
      };
      throw new Error(error.error || 'Не удалось переместить');
    }
    return res.json() as Promise<{ ok: true }>;
  }

  /**
   * Загружает файл в `parentPath` с именем `fileName`.
   * Возвращает client path файла. 409 — файл существует и overwrite не запрошен.
   */
  async uploadFile(
    parentPath: string,
    fileName: string,
    blob: Blob,
    options?: { overwrite?: boolean },
  ): Promise<{ path: string }> {
    const params = new URLSearchParams({ path: parentPath || '/', name: fileName });
    if (options?.overwrite) params.set('overwrite', '1');

    const res = await apiClient.fetch(`/api/disk/upload?${params.toString()}`, {
      auth: this.id,
      method: 'PUT',
      headers: { 'Content-Type': blob.type || 'audio/mpeg' },
      body: blob,
    });

    if (res.status === 413) {
      throw new Error(`Файл «${fileName}» больше 30 МБ`);
    }

    if (!res.ok) {
      const error = (await res.json().catch(() => ({}))) as { error?: string; exists?: boolean };
      if (res.status === 409 && error.exists) {
        throw new UploadConflictError(fileName);
      }
      throw new Error(error.error || 'Не удалось загрузить файл');
    }
    return res.json() as Promise<{ path: string }>;
  }

  async checkSession(): Promise<'ok' | 'expired' | 'unavailable'> {
    try {
      const res = await apiClient.fetch(`/api/auth/me`, {
        auth: this.id,
        method: 'GET',
        signal: AbortSignal.timeout(5000),
      });
      if (res.status === 401) return 'expired';
      if (!res.ok) return 'unavailable';
      const data = (await res.json()) as { authenticated: boolean };
      return data.authenticated ? 'ok' : 'expired';
    } catch (err) {
      if (err instanceof AuthError) return 'expired';
      return 'unavailable';
    }
  }
}

export const yandexDiskService = YandexDiskService.getInstance();
