/**
 * Whether the figures are hidden.
 *
 * A merchant shows the book to a customer, or hands the phone over: the toggle in the top bar masks every amount on
 * the screen without touching a single stored value. It is a display state, not data, so nothing is written to the
 * book and nothing is lost when it is switched back.
 */

import { defineStore } from './storage';

export const privacyStore = defineStore<boolean>('qy.prefs.hideAmounts', {
  version: 1,
  initial: () => false,
  validate: (value: unknown): value is boolean => typeof value === 'boolean',
});

/** What a hidden amount looks like: a figure's width, so the layout does not jump when it is switched. */
export const HIDDEN_AMOUNT = '••••';
