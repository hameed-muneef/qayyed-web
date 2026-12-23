import { Construction, Info } from 'lucide-react';
import { Icon } from './icon';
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
 *
 * The page title already sits in the app bar, so this screen does not repeat it: it starts with what the
 * screen is for, then the one thing a person needs to know.
 */
export function ModulePlaceholder({ titleKey: _titleKey, purposeKey, items, owner, warningKey }: Props) {
  return (
    <div className="qy-stack qy-stack--loose" data-testid="module-placeholder">
      <div className="qy-card qy-stack">
        <p className="qy-page-intro">{t(purposeKey)}</p>
      </div>

      <div className="qy-card qy-stack" role="note">
        <div className="qy-empty">
          <span className="qy-empty__icon" aria-hidden="true">
            <Icon glyph={Construction} size="xl" />
          </span>
          <p className="qy-empty__title">{t('common.notBuiltTitle')}</p>
          <p className="qy-empty__body">{t('common.notBuiltBody')}</p>
        </div>
        <p className="qy-caption qy-inline">
          <Icon glyph={Info} size="xs" />
          {t('common.owner')}: <code className="qy-code">{owner}</code>
        </p>
        {warningKey === undefined ? null : (
          <div className="qy-notice qy-notice--warning">
            <Info aria-hidden="true" />
            <div>{t(warningKey)}</div>
          </div>
        )}
      </div>

      <div className="qy-card qy-stack">
        <h2 className="qy-section__title">{t('common.willContain')}</h2>
        <ul className="qy-list">
          {items.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
