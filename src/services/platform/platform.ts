// src/services/platform/platform.ts

/**
 * Минимальный срез нативного моста Capacitor, который нужен ядру.
 * Пакет `@capacitor/core` в браузере не подключается, поэтому читаем global.
 */
interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

declare global {
  interface Window {
    Capacitor?: CapacitorBridge;
  }
}

export type PlatformName = 'web' | 'android' | 'ios';

function bridge(): CapacitorBridge | null {
  if (typeof window === 'undefined') return null;
  return window.Capacitor ?? null;
}

/**
 * Ядро не знает о конкретных плагинах, но обязано знать, что запущено внутри
 * нативной оболочки: service worker, доступ к файлам и медиа-сессия там
 * устроены иначе.
 */
export function isNativePlatform(): boolean {
  const native = bridge();
  if (!native) return false;
  return native.isNativePlatform?.() ?? false;
}

/** Текущая платформа: `web` в браузере, иначе имя из нативного моста. */
export function getPlatform(): PlatformName {
  const native = bridge();
  if (!native) return 'web';

  const name = native.getPlatform?.();
  return name === 'android' || name === 'ios' ? name : 'web';
}