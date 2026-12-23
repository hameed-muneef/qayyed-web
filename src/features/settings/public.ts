/**
 * What the settings feature lets the rest of the app use.
 *
 * The contract allows a feature to reach another feature only through its `public.ts`
 * (docs/SHARED-CONTRACT.md, "The allowed edges between features"). The backup screens mount the screen lock and
 * use the same store hook and the same small fields the settings cards use, so a PIN is checked in one place and
 * a refusal looks the same on both screens. The cashbook reads the book's currency through `bookCurrency()`; an
 * unreadable settings store returns `null`.
 *
 * `setBookIdentity` is the one write function another feature may call: the first-run screens use it to open the
 * book. It writes the identity and nothing else, through the same rule the settings card uses.
 */

import type { Business, Mode } from '../../domain/types';
import { COUNTRIES, countryName } from './countries';
import type { Decision } from './decision';
import { baseCurrencyOf, buildProfile, type ProfileInput } from './rules';
import { businessStore, isBookNamed, prefsStore } from './store';

export function bookCurrency(): string | null {
  if (businessStore.readState() !== 'ok') return null;
  return baseCurrencyOf(businessStore.get());
}

/**
 * Open or edit the book's identity: name, country, the book's own currency and the display currency.
 *
 * Validation is `buildProfile`'s, not a second copy of it: a refusal comes back with its reason and nothing is
 * written, an acceptance is written once and returned. `createdAt` is preserved for a book that already has one,
 * so this is also how an existing book's identity is edited.
 */
export function setBookIdentity(input: ProfileInput, now: number): Decision<Business> {
  const result = buildProfile(businessStore.get(), input, now);
  if (!result.ok) return result;
  businessStore.set(result.value);
  return result;
}

/** The book as it stands: its identity, its kind, and whether it has been named yet. */
export function bookIdentity(): { readonly profile: Business; readonly mode: Mode; readonly named: boolean } {
  const profile = businessStore.get();
  return { profile, mode: prefsStore.get().mode, named: isBookNamed(profile) };
}

/** The countries a book can be opened in, with the currency each one starts in. */
export function countryList(): readonly {
  readonly code: string;
  readonly nameAr: string;
  readonly currency: string;
}[] {
  return COUNTRIES;
}

export function countryLabel(code: string): string {
  return countryName(code);
}

export type { Decision, SettingsRefusal } from './decision';
export type { ProfileInput } from './rules';
export type { Business, Mode } from '../../domain/types';

export {
  Button,
  CheckboxField,
  EmptyState,
  MessageLine,
  Note,
  Section,
  SelectField,
  TextField,
  type Message,
} from './fields';
export { useNow, useStored } from './hooks';
export { LockGate } from './lock';
export { lockNow, markUnlocked } from './session';
