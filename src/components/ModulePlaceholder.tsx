import { Info } from 'lucide-react';
import { t, type StringKey } from '../i18n';

interface Props {
  readonly titleKey: StringKey;
  readonly purposeKey: StringKey;
  readonly items: readonly StringKey[];
  /** The module folder that will replace this placeholder, e.g. src/features/cashbook. */
  readonly owner: string;
  /** An extra warning the screen must show as it stands. */
  readonly warningKey?: StringKey;
}

/**
 * An honest placeholder: it names what the screen will do, who owns it, and says plainly that nothing here
 * works yet. It shows no figures, because a figure that is not computed from a real book is a lie a merchant
 * would act on.
 */
export function ModulePlaceholder({ titleKey, purposeKey, items, owner, warningKey }: Props) {
  return (
    <section className="qy-stack" data-testid="module-placeholder">
      <div className="qy-card qy-stack">
        <h2>{t(titleKey)}</h2>
        <p className="qy-muted">{t(purposeKey)}</p>
      </div>

      <div className="qy-card qy-stack" role="note">
        <div className="qy-notice">
          <Info size={20} aria-hidden="true" />
          <div className="qy-stack">
            <strong>{t('common.notBuiltTitle')}</strong>
            <p className="qy-muted">{t('common.notBuiltBody')}</p>
            <p className="qy-caption">
              {t('common.owner')}: <code dir="ltr">{owner}</code>
            </p>
          </div>
        </div>
        {warningKey === undefined ? null : <p className="qy-warning">{t(warningKey)}</p>}
      </div>

      <div className="qy-card qy-stack">
        <h3>{t('common.willContain')}</h3>
        <ul className="qy-list">
          {items.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
