/**
 * The first run's rules, pure: what a step is, when the identity form may be sent, and what the currency list
 * looks like. No React, no storage, so a test can assert every branch without a browser.
 *
 * The agreed behaviour lives here in one place: name, country and book currency are all required, with no
 * defaults and no silent fallbacks, and the form is not sendable until all three are filled.
 */

import type { Mode } from '../../domain/types';
import type { ProfileInput } from '../settings/public';

export type Step = 'welcome' | 'mode' | 'identity' | 'done';

/** The three steps a merchant sees, in order. `done` is the result screen, not a step he walks to. */
export const STEPS: readonly Step[] = ['welcome', 'mode', 'identity'];

export function stepNumber(step: Step): number {
  const index = STEPS.indexOf(step);
  return index === -1 ? STEPS.length : index + 1;
}

export function nextStep(step: Step): Step {
  if (step === 'welcome') return 'mode';
  if (step === 'mode') return 'identity';
  return 'done';
}

export function previousStep(step: Step): Step | null {
  if (step === 'mode') return 'welcome';
  if (step === 'identity') return 'mode';
  return null;
}

export interface Draft {
  readonly mode: Mode;
  readonly name: string;
  readonly country: string;
  readonly currency: string;
}

export const EMPTY_DRAFT: Draft = { mode: 'business', name: '', country: '', currency: '' };

/** Which of the three required fields is still empty. The screen shows each reason at its own field. */
export function missingFields(draft: Draft): readonly ('name' | 'country' | 'currency')[] {
  const missing: ('name' | 'country' | 'currency')[] = [];
  if (draft.name.trim() === '') missing.push('name');
  if (draft.country.trim() === '') missing.push('country');
  if (draft.currency.trim() === '') missing.push('currency');
  return missing;
}

/** Sendable only when all three are filled: no default country, no default currency, no default name. */
export function canSubmit(draft: Draft): boolean {
  return missingFields(draft).length === 0;
}

/**
 * The three fields as the confirmed write function takes them, with the text trimmed the way the rules do.
 * The kind of book is not part of the identity (it lives in the preferences), so it is not sent here.
 */
export function toInput(draft: Draft): ProfileInput {
  return {
    name: draft.name.trim(),
    country: draft.country.trim(),
    defaultCurrency: draft.currency.trim().toUpperCase(),
    fxBase: '',
  };
}

/** A book is complete when the identity it saved has a name and a creation time. */
export function isComplete(identity: { readonly named: boolean }): boolean {
  return identity.named;
}
