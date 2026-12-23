import { useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus, X } from 'lucide-react';
import { Link } from '../../app/router';
import type { HomeKey } from './strings';

/**
 * The one way into a new row: a button that is always in the same corner, and four choices under it.
 *
 * Each choice opens the screen that already owns that kind of row — the debts screen for a debt and for a payment,
 * the cashbook for an income or an expense. Nothing is written here.
 */
export function QuickAdd({ tx }: { readonly tx: (key: HomeKey) => string }) {
  const [open, setOpen] = useState(false);
  const choices: readonly {
    readonly key: HomeKey;
    readonly to: '/debts' | '/cashbook';
    readonly icon: ReactNode;
    readonly tone: string;
  }[] = [
    {
      key: 'home.quickDebtMine',
      to: '/debts',
      icon: <ArrowDownLeft size={20} aria-hidden="true" />,
      tone: 'teal',
    },
    {
      key: 'home.quickDebtOnMe',
      to: '/debts',
      icon: <ArrowUpRight size={20} aria-hidden="true" />,
      tone: 'rust',
    },
    { key: 'home.quickIncome', to: '/cashbook', icon: <Plus size={20} aria-hidden="true" />, tone: 'teal' },
    { key: 'home.quickExpense', to: '/cashbook', icon: <Plus size={20} aria-hidden="true" />, tone: 'amber' },
  ];

  return (
    <>
      <button
        type="button"
        className="qy-fab"
        data-testid="home-quick-add"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Plus size={20} aria-hidden="true" />
        <span>{tx('home.quickAdd')}</span>
      </button>
      {open ? (
        <div
          className="qy-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={tx('home.quickAdd')}
          data-testid="home-quick-sheet"
        >
          <div className="qy-sheet__panel">
            <div className="qy-sheet__head">
              <h2 className="qy-card__title">{tx('home.quickAdd')}</h2>
              <button
                type="button"
                className="qy-homebar__icon"
                aria-label={tx('home.close')}
                data-testid="home-quick-close"
                onClick={() => setOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="qy-quick">
              {choices.map((choice) => (
                <Link
                  key={choice.key}
                  to={choice.to}
                  className={'qy-quick__tile qy-quick__tile--' + choice.tone}
                  data-testid={'quick-' + choice.key.split('.')[1]}
                  onClick={() => setOpen(false)}
                >
                  <span className="qy-quick__icon">{choice.icon}</span>
                  <span className="qy-quick__label">{tx(choice.key)}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
