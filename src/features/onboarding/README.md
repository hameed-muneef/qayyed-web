# First run (البداية)

Owner: **Worker C: settings and backup**. This folder is theirs alone.

## Scope

The first launch: welcome, choose business or personal, name the shop, pick the country and the currency,
or restore a backup instead of starting empty.

## What it will hold

- welcome and mode choice
- shop name, country, currency
- restore instead of a fresh book
- the recovery key generated and shown once

## It builds on

- `lib/storage.ts`, `domain/currencies.ts`, `domain/types.ts`
- the settings folder for the same fields, agreed between the two

## Rules for this folder

- Everything here is yours: screens, local components, selectors, and its own strings
  (`src/features/onboarding/strings.ts`, exported as a typed object). Nothing outside this folder reads them.
- Shared code is read-only for you. `src/domain`, `src/lib`, `src/app`, `src/styles`, `src/i18n` and the
  config files are the contract (`docs/SHARED-CONTRACT.md`). If one of them must change, say so in the pull
  request instead of changing it quietly.
- First run writes the book identity through `src/features/settings/public.ts` using
  `setBookIdentity(input: ProfileInput, now: number): Decision<Business>` and creates no keys of its own.
- Money is `Minor` integers with the currency's own exponent. Parse with `parseAmountIn`, print with
  `formatIn`. No `Number` arithmetic on an amount outside `src/domain/money.ts`, and no float anywhere.
- Calendar days are ISO strings through `src/lib/dates.ts`. Never build a day from `new Date()` inline.
- A screen that is not built yet says so. It never shows a figure that was not computed from a real book.
- Tests live beside the code (`*.test.ts`) and, for browser journeys, in `tests/e2e/onboarding*.spec.ts`.
