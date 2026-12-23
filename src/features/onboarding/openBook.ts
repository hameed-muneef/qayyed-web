/**
 * The one seam between the first-run screens and the settings write.
 *
 * The screens never touch a settings store and never import the rules: they hand a draft to `openBook()` and
 * show what it answers. The call is the confirmed `setBookIdentity(input, mode, now)` in
 * `src/features/settings/public.ts`: it validates the identity through `buildProfile` and the kind of book
 * through `checkMode`, and returns the refusal reason without writing on rejection. The kind of book travels
 * with the identity in the same call, because the two must be saved as one thing or not at all. This file is
 * the only place in the onboarding folder that names it.
 */

import {
  setBookIdentity,
  type Business,
  type Decision,
  type Mode,
  type ProfileInput,
} from '../settings/public';

/** Open the book with the identity and the kind of book the merchant just chose. */
export function openBook(input: ProfileInput, mode: Mode, now: number = Date.now()): Decision<Business> {
  return setBookIdentity(input, mode, now);
}
