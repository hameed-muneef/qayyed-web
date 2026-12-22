/**
 * Settings: the shop's identity, its currencies and rates, how the app looks, the lock, the reminder, the
 * book's kind, and the way to the backup screens.
 *
 * Every card writes through a rule in rules.ts and shows the reason when it refuses; nothing here edits a
 * figure it did not compute.
 */

import { useEffect } from 'react';
import { t } from '../../i18n';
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
      <div className="qy-stack" data-testid="settings-screen">
        <div className="qy-stack" style={{ gap: 4 }}>
          <h2>{t('settings.title')}</h2>
          <p className="qy-caption">{s.pageIntro}</p>
        </div>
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
