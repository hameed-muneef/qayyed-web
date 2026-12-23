/** How the app looks: light or dark, and how large the text is. */

import { Palette, Type } from 'lucide-react';
import { t, type StringKey } from '../../../i18n';
import { useTheme, type ThemePref } from '../../../lib/theme';
import { Section } from '../fields';
import { applyFontScale } from '../font';
import { useStored } from '../hooks';
import { FONT_SCALES, checkFontScale } from '../rules';
import { prefsStore } from '../store';
import { s } from '../strings';

const THEMES: readonly { readonly pref: ThemePref; readonly labelKey: StringKey }[] = [
  { pref: 'system', labelKey: 'settings.theme.system' },
  { pref: 'light', labelKey: 'settings.theme.light' },
  { pref: 'dark', labelKey: 'settings.theme.dark' },
];

const FONT_LABELS: Record<number, string> = {
  1: s.fontNormal,
  1.15: s.fontLarge,
  1.3: s.fontLarger,
};

export function AppearanceSection() {
  const { pref, resolved, setPref } = useTheme();
  const [prefs, writePrefs] = useStored(prefsStore);

  const setFont = (scale: number): void => {
    const checked = checkFontScale(scale);
    if (!checked.ok) return;
    writePrefs({ ...prefs, fontScale: checked.value });
    applyFontScale(checked.value);
  };

  // The applied theme is named in the app's own words: a merchant reads "داكن", not "dark".
  const applied = resolved === 'dark' ? t('settings.theme.dark') : t('settings.theme.light');

  return (
    <>
      <Section title={t('settings.theme')} icon={<Palette size={18} />} testId="theme-card">
        <div className="qy-segmented" role="group" aria-label={t('settings.theme')}>
          {THEMES.map((option) => (
            <button
              key={option.pref}
              type="button"
              aria-pressed={pref === option.pref}
              onClick={() => setPref(option.pref)}
            >
              {t(option.labelKey)}
            </button>
          ))}
        </div>
        <p className="qy-caption">
          {t('settings.themeApplied')}: <span data-testid="theme-resolved">{applied}</span>
        </p>
      </Section>

      <Section title={s.fontLabel} hint={s.fontApplied} icon={<Type size={18} />} testId="settings-font">
        <div className="qy-segmented" role="group" aria-label={s.fontLabel}>
          {FONT_SCALES.map((scale) => (
            <button
              key={scale}
              type="button"
              aria-pressed={prefs.fontScale === scale}
              data-testid={'settings-font-' + String(scale)}
              onClick={() => setFont(scale)}
            >
              {FONT_LABELS[scale] ?? String(scale)}
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}
