import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The single source of the app version is package.json. It is injected at build time and
// read back by the Android build script and the smoke test.
const appVersion = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')).version as string;

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [react()],
  build: {
    // The Android WebView on the oldest supported phones (Chrome 64+) must parse the bundle.
    // Vite's default target emits ?? and ?. which WebView below 80 cannot parse and shows a blank screen.
    target: ['chrome64', 'es2017'],
    chunkSizeWarningLimit: 700,
  },
  server: { host: '0.0.0.0', port: 3000 },
});
