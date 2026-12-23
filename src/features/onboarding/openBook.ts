/**
 * The one seam between the first-run screens and the settings write.
 *
 * The screens never touch a settings store and never import the rules: they hand a draft to `openBook()` and
 * show what it answers. The call is the confirmed `setBookIdentity(input, now)` in
 * `src/features/settings/public.ts`: it validates through `buildProfile`, writes the business record once on
 * acceptance, and returns the refusal reason without writing on rejection. This file is the only place in the
 * onboarding folder that names it.
 */

import { setBookIdentity, type Business, type Decision, type ProfileInput } from '../settings/public';

/** Open the book with the identity the merchant just typed. Nothing is written when this refuses. */
export function openBook(input: ProfileInput, now: number = Date.now()): Decision<Business> {
  return setBookIdentity(input, now);
}
