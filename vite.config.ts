/* eslint-disable no-undef -- this config runs in Node, where `process` is the build's environment. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// The single source of the app version is package.json. It is injected at build time and
// read back by the Android build script and the smoke test.
const appVersion = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')).version as string;

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [
    react(),
    VitePWA({
      // The packaged app has no service worker: inside the Android WebView a service worker precaches the app shell, so a
      // phone that updated the app could keep running the previous build's CSS and JS from cache - a rule that is in the
      // APK but not in the page the merchant is looking at. QY_NO_PWA is set by scripts/build-android.mjs, and the
      // browser build (the dev server and the Playwright runs) keeps its PWA.
      disable: globalThis.process?.env?.['QY_NO_PWA'] === '1',
      registerType: 'autoUpdate',
      includeAssets: [
        'favicon.svg',
        'favicon-32.png',
        'apple-touch-icon.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/icon-maskable-512.png',
      ],
      manifest: {
        id: '/',
        name: 'قيّد — Qayyed',
        short_name: 'قيّد',
        description: 'دفتر الحسابات والمصروفات والديون والميزانيات الذكي يعمل محلياً بدون إنترنت',
        lang: 'ar',
        dir: 'rtl',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#F3F5FB',
        theme_color: '#6D28D9',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,ttf}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api\//],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  build: {
    // The Android WebView on the oldest supported phones (Chrome 64+) must parse the bundle.
    // Vite's default target emits ?? and ?. which WebView below 80 cannot parse and shows a blank screen.
    target: ['chrome64', 'es2017'],
    chunkSizeWarningLimit: 700,
  },
  server: { host: '0.0.0.0', port: 3000, hmr: false, ws: false },
});
