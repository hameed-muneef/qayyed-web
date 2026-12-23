/**
 * What the settings feature lets the rest of the app use.
 *
 * The contract allows a feature to reach another feature only through its `public.ts`
 * (docs/SHARED-CONTRACT.md, "The allowed edges between features"). The backup screens are the one caller
 * today: they mount the screen lock, and they use the same store hook and the same small fields the settings
 * cards use, so a PIN is checked in one place and a refusal looks the same on both screens. The cashbook
 * reads the book's currency through `bookCurrency()` below; an unreadable settings store returns `null`.
 *
 * Nothing else in this folder is public. No store is exported except through the hook, and the hook only
 * reads the store the caller passes it.
 */

import { baseCurrencyOf } from './rules';
import { businessStore } from './store';

export function bookCurrency(): string | null {
  if (businessStore.readState() !== 'ok') return null;
  return baseCurrencyOf(businessStore.get());
}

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
