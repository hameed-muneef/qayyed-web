// Build the web bundle and copy it into the Android project.
// Mirrors the MRI-APP stack: `npm run build:android` is what CI and the APK build call.
import { execFileSync } from 'node:child_process';

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });

run('npx', ['vite', 'build']);
run('npx', ['cap', 'sync', 'android']);
