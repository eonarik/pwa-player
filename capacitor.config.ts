// capacitor.config.ts

import type { CapacitorConfig } from '@capacitor/cli';

import { loadAndroidEnv, type AndroidMode } from './scripts/androidEnv';

// Режим сборки задаёт `CAP_MODE` в скриптах package.json. Без него конфиг берётся
// как есть: браузерная сборка и `cap sync` вручную не должны менять нативные настройки.
const mode = process.env.CAP_MODE;
const env = mode ? loadAndroidEnv(mode as AndroidMode) : {};

// Dev-режим ходит на сервер по http, а origin WebView это https://localhost: WebView
// режет такой запрос как mixed content ещё до отправки. В release адрес публичный
// и по https, поэтому флаг выключен.
const allowMixedContent = env.CAP_ALLOW_MIXED_CONTENT === 'true';

const config: CapacitorConfig = {
  appId: 'ru.cuei.player',
  appName: 'CUEI',
  webDir: 'dist',
  android: {
    // https://localhost — secure context, нужен для cookie SameSite=None и Web Crypto.
    allowMixedContent,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
