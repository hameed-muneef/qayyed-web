/** How large the app's text is. The palette is light only: there is no theme to choose. */

import { Type } from 'lucide-react';

import { Section } from '../fields';
import { applyFontScale } from '../font';
import { useStored } from '../hooks';
import { FONT_SCALES, checkFontScale } from '../rules';
import { prefsStore } from '../store';
import { s } from '../strings';

const FONT_LABELS: Record<number, string> = {
  1: s.fontNormal,
  1.15: s.fontLarge,
  1.3: s.fontLarger,
};

export function AppearanceSection() {
  const [prefs, writePrefs] = useStored(prefsStore);

  const setFont = (scale: number): void => {
    const checked = checkFontScale(scale);
    if (!checked.ok) return;
    writePrefs({ ...prefs, fontScale: checked.value });
    applyFontScale(checked.value);
  };

  return (
    <>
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
