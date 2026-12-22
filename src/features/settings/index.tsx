import { ModulePlaceholder } from '../../components/ModulePlaceholder';
import { useTheme, type ThemePref } from '../../lib/theme';
import { t, type StringKey } from '../../i18n';

const OPTIONS: readonly { pref: ThemePref; labelKey: StringKey }[] = [
  { pref: 'system', labelKey: 'settings.theme.system' },
  { pref: 'light', labelKey: 'settings.theme.light' },
  { pref: 'dark', labelKey: 'settings.theme.dark' },
];

/**
 * Settings. The theme control is real and works; everything else is the placeholder below it.
 * Owned by the settings and backup worker.
 */
export default function SettingsScreen() {
  const { pref, resolved, setPref } = useTheme();

  return (
    <div className="qy-stack">
      <section className="qy-card qy-stack" data-testid="theme-card">
        <h2>{t('settings.theme')}</h2>
        <div className="qy-segmented" role="group" aria-label={t('settings.theme')}>
          {OPTIONS.map((option) => (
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
          {t('settings.themeApplied')}: <span data-testid="theme-resolved">{resolved}</span>
        </p>
      </section>

      <ModulePlaceholder
        titleKey="settings.title"
        purposeKey="settings.purpose"
        items={['settings.items.0', 'settings.items.1', 'settings.items.2', 'settings.items.3']}
        owner="src/features/settings"
      />
    </div>
  );
}
