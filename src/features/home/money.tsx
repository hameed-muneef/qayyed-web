import { createContext, useContext } from 'react';
import { type Minor, formatDisplayIn } from '../../domain/money';
import { HIDDEN_AMOUNT } from '../../lib/privacy';

/**
 * The one way a home card prints a figure.
 *
 * With the figures hidden it prints the same placeholder everywhere, so the privacy toggle cannot be defeated by a
 * card that forgot to ask. The layout keeps its shape because the placeholder is a figure's width.
 */
export type Money = (currency: string, amount: Minor | number) => string;

const MoneyContext = createContext<Money>((currency, amount) => formatDisplayIn(currency, amount as Minor));

export const MoneyProvider = MoneyContext.Provider;

export function useMoney(): Money {
  return useContext(MoneyContext);
}

export function moneyFormatter(hidden: boolean): Money {
  return hidden ? () => HIDDEN_AMOUNT : (currency, amount) => formatDisplayIn(currency, amount as Minor);
}
