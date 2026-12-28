/* eslint-disable no-undef -- a Node script run by CI, not app code. */
// Build the web bundle and copy it into the Android project.
// Mirrors the MRI-APP stack: `npm run build:android` is what CI and the APK build call.
import { execFileSync } from 'node:child_process';

const run = (cmd, args, options = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...options });

// No service worker in the packaged app: a WebView serving a precached older shell is an app that ignores the build the
// merchant just installed. See the VitePWA note in vite.config.ts.
run('npx', ['vite', 'build'], { env: { ...process.env, QY_NO_PWA: '1' } });
run('npx', ['cap', 'sync', 'android']);
