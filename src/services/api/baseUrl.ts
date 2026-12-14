// src/services/api/baseUrl.ts

/**
 * Базовый URL серверного API.
 *
 * В браузере переменная пуста и запросы идут на тот же origin (`/api/...`),
 * что сохраняет cookie-сессии и vite-proxy в dev-режиме.
 * В нативной сборке (APK) origin другой (`https://localhost`), поэтому
 * абсолютный адрес сервера задаётся через `VITE_API_BASE_URL`.
 */
export const API_BASE: string = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

/** Дополняет путь API базовым адресом сервера. */
export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

/**
 * Приводит URL источника к абсолютному.
 *
 * В библиотеке относительные пути (`/api/zvuk/stream?id=...`) хранятся как есть:
 * они не зависят от адреса сервера и переживают его смену. Абсолютный базовый
 * адрес подставляется только здесь, в момент выдачи ссылки на воспроизведение.
 * Схемы с префиксом (`http:`, `blob:`, `data:`) проходят без изменений.
 */
export function resolveUrl(url: string): string {
  if (!url || /^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  return apiUrl(url);
}
