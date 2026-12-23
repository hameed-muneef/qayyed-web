import { Link } from '../../app/router';
import type { StringKey } from '../../i18n';
import type { ReactNode } from 'react';

/**
 * One card in the home grid: a label, one figure, and the line that explains it.
 *
 * The whole card is the way in — a merchant taps the figure they want explained, not a chevron. The grid holds two
 * cards a row while they fit and one when the text is doubled; nothing here decides that, the stylesheet does.
 */
export function Kpi({
  label,
  value,
  unit,
  note,
  to,
  tone = 'plain',
  wide = false,
  ring,
  testId,
}: {
  readonly label: string;
  readonly value: string;
  readonly unit?: string;
  readonly note?: ReactNode;
  readonly to: '/debts' | '/cashbook' | '/budgets' | '/settings' | '/';
  readonly tone?: 'plain' | 'teal' | 'rust' | 'amber';
  readonly wide?: boolean;
  readonly ring?: ReactNode;
  readonly testId: string;
}) {
  return (
    <Link
      to={to}
      className={'qy-kpi qy-kpi--' + tone + (wide ? ' qy-kpi--wide' : '')}
      data-testid={testId}
    >
      <span className="qy-kpi__label">{label}</span>
      <span className="qy-kpi__body">
        {ring === undefined ? null : <span className="qy-kpi__ring">{ring}</span>}
        <span className="qy-kpi__figure">
          <span className="qy-figure__value">{value}</span>
          {unit === undefined ? null : <small className="qy-figure__cur">{unit}</small>}
        </span>
      </span>
      {note === undefined ? null : <span className="qy-kpi__note">{note}</span>}
    </Link>
  );
}

/** A budget's spent share as a ring: the number in the middle, the arc around it. */
export function Ring({ percent, label }: { readonly percent: number; readonly label: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <span
      className="qy-ring"
      role="img"
      aria-label={label}
      style={{ background: 'conic-gradient(var(--qy-primary) ' + clamped * 3.6 + 'deg, var(--qy-border) 0deg)' }}
    >
      <span className="qy-ring__hole">{clamped + '%'}</span>
    </span>
  );
}

export type { StringKey };
