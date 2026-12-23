/**
 * The two things the shell mounts once, so they are true for every screen and from the first paint:
 *
 *  - the stored font size, applied to the root element (every type size is in rem, so the whole app follows);
 *  - the screen lock, in front of the app, when the merchant has set a PIN;
 *  - which book the app is showing (business or personal), handed down as a parameter.
 *
 * `src/App.tsx` is a shared file; this component is the whole of what the shell needs from this feature.
 */

import { useEffect, type ReactNode } from 'react';
import { ModeProvider } from '../../i18n/mode';
import { applyFontScale } from './font';
import { useStored } from './hooks';
import { LockGate } from './lock';
import { prefsStore } from './store';

export function SettingsRuntime({ children }: { readonly children: ReactNode }) {
  const [prefs] = useStored(prefsStore);

  useEffect(() => {
    applyFontScale(prefs.fontScale);
  }, [prefs.fontScale]);

  return (
    <ModeProvider value={prefs.mode}>
      <LockGate>{children}</LockGate>
    </ModeProvider>
  );
}
