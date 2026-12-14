// vite.config.ts

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

import vueJsx from '@vitejs/plugin-vue-jsx';

import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';

import pkg from './package.json' with { type: 'json' };

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const appVersion = pkg.version;
const buildHash = process.env.GIT_HASH ?? 'dev';
const shortHash = buildHash.slice(0, 7);

function injectVersion() {
  return {
    name: 'inject-version',
    transformIndexHtml(html: string) {
      return html.replaceAll('%APP_VERSION%', appVersion).replaceAll('%BUILD_HASH%', shortHash);
    },
  };
}

/**
 * Сертификат dev-сервера.
 *
 * Яндекс принимает только https-redirect_uri, поэтому фронт в dev-режиме
 * поднимается по https на том же самоподписанном сертификате, что и API.
 * Только так callback OAuth попадает на origin фронта (через прокси), и cookie
 * сессии остаётся на том же хосте, что и приложение.
 */
function readTls(dir: string) {
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  if (!fs.existsSync(key) || !fs.existsSync(cert)) return undefined;
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

export default defineConfig(({ mode }) => {
  // process.env здесь ещё пуст: .env.local Vite подгружает сам, после вычисления
  // конфига. Значит для proxy нужно читать env-файлы явно.
  const env = loadEnv(mode, __dirname, 'VITE_');
  const https = readTls(path.resolve(__dirname, 'server/certs'));

  return {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __BUILD_HASH__: JSON.stringify(process.env.GIT_HASH ?? 'dev'),
      'process.env': {},
    },
    plugins: [
      vue(),
      vueJsx(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        injectRegister: 'auto',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png'],
        manifest: {
          name: 'CUEI Media Player',
          short_name: 'cuei',
          description: 'Офлайн PWA-плеер для локальной музыкальной библиотеки',
          theme_color: '#091227',
          background_color: '#091227',
          display: 'standalone',
          orientation: 'any',
          scope: '/',
          start_url: '/',
          lang: 'ru',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          navigateFallbackDenylist: [/^\/api\//],
        },
      }),
      injectVersion(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      chunkSizeWarningLimit: 1500,
    },
    // Vite проксирует /api/* на localhost:3000 (иначе cookie не будут работать в dev-режиме)
    server: {
      https,
      // redirect_uri веб-входа прибит к порту 5173: на другом порту вход сломается.
      strictPort: true,
      watch: {
        ignored: ['**/.telemetry/**'],
      },
      proxy: {
        '/api': {
          target: env.VITE_DISK_PROXY_URL,
          changeOrigin: false,
          // Сертификат self-signed, доверенный браузеру вручную
          secure: false,
        },
      },
    },
  };
});
