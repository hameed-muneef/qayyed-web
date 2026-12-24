/**
 * The small word beside a balance or a net that can go either way: «فائض» when it is in surplus, «عجز» when it is
 * short. One label, in the app's own words and type.
 *
 * The figure itself stays a neutral figure: a negative balance is information, not an error, so it must not be
 * dressed as one. The word carries the direction instead of a sign, which the owner does not want anywhere.
 */
import type { Minor } from '../domain/money';
import './balanceWord.css';

export interface BalanceWordProps {
  readonly amount: Minor;
  /** A screen's own test id, so a journey can read the word it is looking at. */
  readonly testId?: string;
}

export function BalanceWord({ amount, testId }: BalanceWordProps) {
  // Nothing to say about zero: it is neither a surplus nor a deficit.
  if (amount === 0) return null;
  return (
    <span
      className="qy-balance-word"
      data-direction={amount < 0 ? 'deficit' : 'surplus'}
      data-testid={testId}
    >
      {amount < 0 ? 'عجز' : 'فائض'}
    </span>
  );
}
