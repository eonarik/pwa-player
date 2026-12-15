// src/plugins/local/connection.ts

/**
 * Флаг подключения локального плагина.
 *
 * Вынесен отдельным модулем: его читают и сам плагин (`isDisconnected`),
 * и настройки плагина (состав действий, отметка после добавления или
 * удаления папки). Один ключ и одна запись вместо копий строки в двух файлах.
 */

const CONNECTED_KEY = 'local-connected';

/** Подключён ли локальный источник (у пользователя есть хотя бы одна папка). */
export function isLocalConnected(): boolean {
  return localStorage.getItem(CONNECTED_KEY) === 'true';
}

/** Единственная точка записи флага: ядро узнаёт о смене через реестр. */
export function setLocalConnected(connected: boolean): void {
  if (connected) {
    localStorage.setItem(CONNECTED_KEY, 'true');
    return;
  }
  localStorage.removeItem(CONNECTED_KEY);
}
