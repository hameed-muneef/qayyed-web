import { absAmount, formatDisplayIn, type Minor } from '../domain/money';
import type { Side } from '../domain/types';
import { currencyNameOf } from './compute';

/**
 * A payment or a new debt whose currency is not the one the party's open balance is kept in.
 *
 * Nothing is converted here, and nothing is summed: the two currencies are two balances, and the notice says so in one
 * line before the merchant saves. It returns null when the entry's currency is one the party already holds, so the
 * sentence only ever appears where it is true - a warning that shows up on every entry is noise and gets tapped through.
 */
export interface PartyCurrencyBalance {
  readonly side: Side;
  /** Positive on its own side, exactly as the ledger reports an account. */
  readonly balance: Minor;
  readonly currency: string;
}

export interface CrossCurrencyNotice {
  /** The one sentence the merchant reads: both figures, both currencies, and what happens to the old balance. */
  readonly line: string;
  /** The currency the entry being saved is in. */
  readonly currency: string;
  /** The balances that stay as they are, each in its own currency. */
  readonly others: readonly PartyCurrencyBalance[];
}

interface EntryAcrossCurrencies {
  readonly balances: readonly PartyCurrencyBalance[];
  readonly currency: string;
  readonly amountMinor: Minor;
}

/** «ريال يمني» -> «الريال اليمني», so the sentence can say «بالريال اليمني» without guessing an abbreviation. */
export function definiteName(code: string): string {
  const name = currencyNameOf(code).trim();
  if (name === '') return code;
  return name
    .split(/\s+/)
    .map((word) => (word.startsWith('ال') ? word : 'ال' + word))
    .join(' ');
}

function figure(amount: Minor, currency: string): string {
  return formatDisplayIn(currency, absAmount(amount)) + ' ' + currencyNameOf(currency);
}

/** Which way a balance points: the account's side and the figure's sign together, as the debts screen reads it. */
function pointsTo(balance: PartyCurrencyBalance): 'owedToYou' | 'owedByYou' {
  const positive = balance.side === 'RECEIVABLE' ? 'owedToYou' : 'owedByYou';
  const negative = balance.side === 'RECEIVABLE' ? 'owedByYou' : 'owedToYou';
  return balance.balance > 0 ? positive : negative;
}

/** «الدين عليه 20,000 جنيه مصري» or «الدين اللي له عليك 20,000 جنيه مصري», from the balance itself. */
function debtClause(balance: PartyCurrencyBalance): string {
  const amount = figure(balance.balance, balance.currency);
  return pointsTo(balance) === 'owedToYou' ? 'الدين عليه ' + amount : 'الدين اللي له عليك ' + amount;
}

function heldElsewhere(input: EntryAcrossCurrencies): readonly PartyCurrencyBalance[] {
  return input.balances.filter((row) => row.currency !== input.currency && row.balance !== 0);
}

/**
 * A payment in a currency other than the party's open balance: it does not reduce that balance, it opens its own.
 *
 * «الدين عليه 20,000 جنيه مصري. الدفعة دي 500 ريال يمني، فمش هتنقصه — هتتحسب رصيد بالريال اليمني لوحده.»
 */
export function paymentAcrossCurrencies(input: EntryAcrossCurrencies): CrossCurrencyNotice | null {
  const others = heldElsewhere(input);
  if (others.length === 0) return null;
  const held = others.map(debtClause).join('، و');
  const paid = figure(input.amountMinor, input.currency);
  const own = definiteName(input.currency);
  return {
    line: held + '. الدفعة دي ' + paid + '، فمش هتنقصه — هتتحسب رصيد بال' + own + ' لوحده.',
    currency: input.currency,
    others,
  };
}

/**
 * A new debt in a currency other than the one the party already has open: it joins a balance of its own.
 *
 * «الدين عليه 20,000 جنيه مصري. الدين الجديد ده 5,000 ريال يمني، فمش هيزيده — هيتحسب رصيد بالريال اليمني لوحده.»
 */
export function debtAcrossCurrencies(input: EntryAcrossCurrencies): CrossCurrencyNotice | null {
  const others = heldElsewhere(input);
  if (others.length === 0) return null;
  const held = others.map(debtClause).join('، و');
  const added = figure(input.amountMinor, input.currency);
  const own = definiteName(input.currency);
  return {
    line: held + '. الدين الجديد ده ' + added + '، فمش هيزيده — هيتحسب رصيد بال' + own + ' لوحده.',
    currency: input.currency,
    others,
  };
}

/**
 * The one decision every surface makes: a debt or a payment, in a currency the party's balance is not kept in.
 *
 * The cash sheet, the party's page, the debts screen, the voice sheet and the home form all ask this, so a currency that
 * matches shows nothing on every one of them, and the sentence a merchant reads is the same sentence everywhere.
 */
export function crossCurrencyGuard(
  type: 'DEBT' | 'PAYMENT',
  input: EntryAcrossCurrencies,
): CrossCurrencyNotice | null {
  return type === 'DEBT' ? debtAcrossCurrencies(input) : paymentAcrossCurrencies(input);
}
