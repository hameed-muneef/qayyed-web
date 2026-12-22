import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Android wrapper around the same Vite build, the way the MRI-APP stack ships.
 *
 * appId is app.qayyid.web, not app.qayyid: the Kotlin app already owns app.qayyid on the phone and in
 * the store listing, and two apps with one id cannot both be installed during the rewrite. The final id
 * is a release decision, recorded in docs/REWRITE-PLAN.md.
 */
const config: CapacitorConfig = {
  appId: 'app.qayyid.web',
  appName: 'قيّد',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#1C2D3A',
  },
};

export default config;
