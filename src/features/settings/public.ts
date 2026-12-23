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
import { baseCurrencyOf, buildProfile, checkMode, type ProfileInput } from './rules';
import { businessStore, isBookNamed, prefsStore } from './store';

export function bookCurrency(): string | null {
  if (businessStore.readState() !== 'ok') return null;
  return baseCurrencyOf(businessStore.get());
}

/**
 * Open or edit the book's identity: name, country, the book's own currency, the display currency, and the kind
 * of book.
 *
 * Validation is `buildProfile`'s and `checkMode`'s, not a second copy of either, and both run before anything
 * is written: a refusal comes back with its reason and neither store is touched. When both pass, the identity
 * is written to `qy.settings.business` and the kind of book to `qy.settings.prefs`, and the accepted decision
 * is returned. `createdAt` is preserved for a book that already has one.
 *
 * Two limitations, stated plainly because they are the contract we have:
 * - The two writes are two keys, not one unit. There is no transaction in `src/lib/storage.ts`, so if the first
 *   write succeeds and the second throws, the identity stays written with the old kind of book. Nothing here
 *   rolls it back.
 * - A write can succeed without surviving a reload: the browser backend in `src/lib/storage.ts` falls back to
 *   session memory when localStorage refuses a write (private mode, quota), so an accepted decision means the
 *   value is in the app, not that it is on disk.
 */
export function setBookIdentity(input: ProfileInput, mode: Mode, now: number): Decision<Business> {
  const profile = buildProfile(businessStore.get(), input, now);
  if (!profile.ok) return profile;
  const checkedMode = checkMode(mode);
  if (!checkedMode.ok) return checkedMode;
  const prefs = prefsStore.get();
  businessStore.set(profile.value);
  prefsStore.set({ ...prefs, mode: checkedMode.value });
  return profile;
}

/**
 * The kind of book: 'business' or 'personal'.
 *
 * Null only when the preferences are there but cannot be read, which is the case where a guess would put the
 * wrong words on a merchant's screen. A book that has never written its preferences is a fresh book, and a
 * fresh book is the default kind, so 'absent' answers with the default rather than null.
 */
export function bookMode(): Mode | null {
  if (prefsStore.readState() === 'unreadable') return null;
  return prefsStore.get().mode;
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
