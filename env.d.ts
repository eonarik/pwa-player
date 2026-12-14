// vite-env.d.ts

/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Базовый URL серверного API. Пусто в браузере, абсолютный адрес в APK. */
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_DISK_PROXY_URL?: string;
  readonly VITE_TELEMETRY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
