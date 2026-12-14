// src/plugins/yandexSelf/YandexSelfService.ts

import type {
  IYandexService,
  YandexResourcesResponse,
  YandexTextResponse,
  YandexWriteResponse,
} from '../yandexDisk/types';
import { modalService } from '@/services/ui/ModalService';
import { cleanDiskPath } from '@/shared/paths';
import { UploadConflictError } from '@/shared/upload';
import { apiClient, type AuthProvider } from '@/services/api/ApiClient';
import { apiUrl } from '@/services/api/baseUrl';
import { AuthError } from '@/services/api/errors';
import { logger } from '@/utils/logger';
import { clearSelfToken, loadSelfToken, saveSelfToken } from './selfTokenStore';

/**
 * Относительный префикс: в браузере он же уходит в `TrackSource.url`.
 * В APK снаружи нужен абсолютный адрес, поэтому наружу пути отдаёт `apiUrl()`.
 */
const API_URL = '/api/yandex-self';
const DISCONNECTED_KEY = 'yandex-self-disconnected';

const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

export class YandexSelfService implements IYandexService, AuthProvider {
  readonly id = 'yandex-self';
  readonly healthUrl = `${API_URL}/auth/check`;

  private static instance: YandexSelfService | null = null;

  private constructor() {
    apiClient.registerProvider(this);
  }

  static getInstance(): YandexSelfService {
    if (!YandexSelfService.instance) {
      YandexSelfService.instance = new YandexSelfService();
    }
    return YandexSelfService.instance;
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

  getAuthHeaders(): Record<string, string> {
    const token = loadSelfToken();
    return token ? { 'X-Self-Token': token } : {};
  }

  // --- IYandexService --------------------------------------------------

  isDisconnected(): boolean {
    return localStorage.getItem(DISCONNECTED_KEY) === 'true';
  }

  setDisconnected(val: boolean) {
    if (val) localStorage.setItem(DISCONNECTED_KEY, 'true');
    else localStorage.removeItem(DISCONNECTED_KEY);
  }

  async login(): Promise<boolean> {
    const alive = await this.checkSession?.();
    if (alive === 'ok') {
      this.setDisconnected(false);
      return true;
    }

    const code = await modalService.show<string>({
      title: 'Вход в Логии',
      message: 'Введите пароль (необязательно)',
      type: 'input',
      inputType: 'password',
    });

    if (code === null) return false;

    let ctx = 'common';
    let password = code;

    if (code.includes(':')) {
      const parts = code.split(':');
      ctx = parts[0] || 'common';
      password = parts[1] || '';
    }

    try {
      const res = await fetch(apiUrl(`${API_URL}/auth`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ctx, password }),
        credentials: 'include',
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));

        if (res.status === 401) {
          throw new Error(data.error || 'Неверный пароль');
        }

        throw new Error(data.error || 'Ошибка сервера при подключении');
      }

      const data = (await res.json().catch(() => ({}))) as { token?: string };
      if (typeof data.token === 'string') {
        saveSelfToken(data.token);
      }

      this.setDisconnected(false);
      return true;
    } catch (err) {
      if (err instanceof Error) throw err;
      throw new Error('Ошибка сети');
    }
  }

  async checkSession(): Promise<'ok' | 'expired' | 'unavailable'> {
    try {
      const res = await apiClient.fetch(`${API_URL}/auth/check`, {
        auth: this.id,
        method: 'GET',
        signal: AbortSignal.timeout(5000),
      });
      if (res.status === 401) return 'expired';
      if (!res.ok) return 'unavailable';
      return 'ok';
    } catch (err) {
      if (err instanceof AuthError) return 'expired';
      return 'unavailable';
    }
  }

  async logout(): Promise<void> {
    try {
      await fetch(apiUrl(`${API_URL}/logout`), {
        method: 'POST',
        credentials: 'include',
        headers: this.getAuthHeaders(),
      });
    } catch (err) {
      logger.warn('[yandex-self] logout failed', err);
    } finally {
      clearSelfToken();
      this.setDisconnected(true);
    }
  }

  async listResources(path: string): Promise<YandexResourcesResponse> {
    const clean = cleanDiskPath(path);
    const params = new URLSearchParams({ path: clean });

    const res = await apiClient.fetch(`${API_URL}/resources?${params.toString()}`, {
      auth: this.id,
      method: 'GET',
    });

    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Failed to fetch');
    }
    return res.json() as Promise<YandexResourcesResponse>;
  }

  buildDownloadUrl(path: string): string {
    const clean = cleanDiskPath(path);
    const params = new URLSearchParams({ path: clean });

    // Адрес становится `src` у `<audio>`, а теги заголовки не отправляют,
    // поэтому в APK токен передаётся параметром.
    const token = loadSelfToken();
    if (token) params.set('token', token);

    return apiUrl(`${API_URL}/download?${params.toString()}`);
  }

  async readTextFile(remotePath: string): Promise<YandexTextResponse | null> {
    const clean = cleanDiskPath(remotePath);
    const params = new URLSearchParams({ path: clean });

    const res = await apiClient.fetch(`${API_URL}/text?${params.toString()}`, {
      auth: this.id,
      method: 'GET',
    });

    if (!res.ok) return null;
    return res.json() as Promise<YandexTextResponse>;
  }

  async writeTextFile(remotePath: string, content: string): Promise<YandexWriteResponse> {
    const clean = cleanDiskPath(remotePath);
    const params = new URLSearchParams({ path: clean });

    const res = await apiClient.fetch(`${API_URL}/text?${params.toString()}`, {
      auth: this.id,
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });

    if (!res.ok) throw new Error('Failed to write');
    return res.json() as Promise<YandexWriteResponse>;
  }

  // --- Write API (0.17.2) ---------------------------------------------

  /**
   * Создаёт папку `name` внутри `parentPath`.
   * 400 — нет name, 403 — доступ запрещён, 409 — уже существует.
   * Возвращает { ok, path } (полный путь на Диске).
   */
  async createFolder(parentPath: string, name: string): Promise<{ ok: true; path: string }> {
    const cleanParent = cleanDiskPath(parentPath);

    const res = await apiClient.fetch(`${API_URL}/folder`, {
      auth: this.id,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: cleanParent, name }),
    });

    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Не удалось создать папку');
    }
    return res.json() as Promise<{ ok: true; path: string }>;
  }

  /**
   * Удаляет ресурс (файл или папку). Яндекс удаляет папки рекурсивно.
   * 404 — не найден, 403 — доступ запрещён.
   */
  async removeResource(path: string): Promise<{ ok: true }> {
    const clean = cleanDiskPath(path);
    const params = new URLSearchParams({ path: clean });

    const res = await apiClient.fetch(`${API_URL}/resource?${params.toString()}`, {
      auth: this.id,
      method: 'DELETE',
    });

    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Не удалось удалить');
    }
    return res.json() as Promise<{ ok: true }>;
  }

  /**
   * Переименовывает/перемещает ресурс.
   * 404 — не найден, 409 — цель уже существует, 403 — доступ запрещён.
   */
  async moveResource(fromPath: string, toPath: string): Promise<{ ok: true; fromPath: string; toPath: string }> {
    const cleanFrom = cleanDiskPath(fromPath);
    const cleanTo = cleanDiskPath(toPath);

    const res = await apiClient.fetch(`${API_URL}/move`, {
      auth: this.id,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromPath: cleanFrom, toPath: cleanTo }),
    });

    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Не удалось переименовать');
    }
    return res.json() as Promise<{ ok: true; fromPath: string; toPath: string }>;
  }

  /**
   * Загружает файл в `parentPath` с именем `fileName`.
   * Ограничение: 30 МБ (клиент + сервер).
   * 409 — файл уже существует и `overwrite` не запрошен,
   * 413 — слишком большой (сервер), 403 — доступ запрещён.
   */
  async uploadFile(
    parentPath: string,
    fileName: string,
    file: Blob,
    options?: { overwrite?: boolean },
  ): Promise<{ ok: true; path: string }> {
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error(`Файл «${fileName}» больше 30 МБ`);
    }

    const cleanParent = cleanDiskPath(parentPath);
    const params = new URLSearchParams({ path: cleanParent, name: fileName });
    if (options?.overwrite) params.set('overwrite', '1');

    const res = await apiClient.fetch(`${API_URL}/upload?${params.toString()}`, {
      auth: this.id,
      method: 'PUT',
      headers: { 'Content-Type': file.type || 'audio/mpeg' },
      body: file,
    });

    if (res.status === 413) {
      throw new Error(`Файл «${fileName}» больше 30 МБ`);
    }

    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string; exists?: boolean };
      if (res.status === 409 && err.exists) {
        throw new UploadConflictError(fileName);
      }
      throw new Error(err.error || 'Не удалось загрузить файл');
    }
    return res.json() as Promise<{ ok: true; path: string }>;
  }
}

export const yandexSelfService = YandexSelfService.getInstance();
