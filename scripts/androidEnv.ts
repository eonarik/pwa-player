// scripts/androidEnv.ts
//
// Чтение env-файла режима сборки APK.
//
// Vite подхватывает `.env.<mode>` сам, но `capacitor.config.ts` загружается отдельно
// (CLI не передаёт ему mode), поэтому для нативного конфига файл читается вручную.
// Префикс пустой: нужны и `VITE_*` для бандла, и `CAP_*` для нативного конфига.

import { loadEnv } from 'vite';

export type AndroidMode = 'android.dev' | 'android.prod';

export function loadAndroidEnv(mode: AndroidMode): Record<string, string> {
  return loadEnv(mode, process.cwd(), '');
}