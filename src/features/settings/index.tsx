/**
 * Settings: the shop's identity, its currencies and rates, how the app looks, the lock, the reminder, the
 * book's kind, and the way to the backup screens.
 *
 * Every card writes through a rule in rules.ts and shows the reason when it refuses; nothing here edits a
 * figure it did not compute.
 */

import { useEffect } from 'react';
import { applyFontScale } from './font';
import { useStored } from './hooks';
import { LockGate } from './lock';
import { AboutSection, BookSection } from './sections/book';
import { AppearanceSection } from './sections/appearance';
import { BusinessSection } from './sections/business';
import { CurrenciesSection } from './sections/currencies';
import { RatesSection } from './sections/rates';
import { ReminderSection } from './sections/reminder';
import { SecuritySection } from './sections/security';
import { prefsStore } from './store';
import { s } from './strings';

export default function SettingsScreen() {
  const [prefs] = useStored(prefsStore);

  useEffect(() => {
    applyFontScale(prefs.fontScale);
  }, [prefs.fontScale]);

  return (
    <LockGate>
      <div className="qy-stack qy-stack--loose" data-testid="settings-screen">
        <p className="qy-page-intro">{s.pageIntro}</p>
        <AppearanceSection />
        <BusinessSection />
        <CurrenciesSection />
        <RatesSection />
        <SecuritySection />
        <ReminderSection />
        <BookSection />
        <AboutSection />
      </div>
    </LockGate>
  );
}
