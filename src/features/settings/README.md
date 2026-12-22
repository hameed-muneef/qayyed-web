# Settings (الإعدادات)

Owner: **Worker C: settings and backup**. This folder is theirs alone.

## Scope

The book's own settings: the shop name, country, default and display currency, the currencies that are on,
the lock, the reminder, the mode (business or personal), and the way into backup.

## What it will hold

- shop name, country, default currency, display currency, the currency list
- theme (already working here), font scale, and the language note
- the PIN lock, the fingerprint toggle, and the lockout after wrong tries
- the daily collection reminder and its time
- erase everything, and switching between the business and personal book

## It builds on

- `lib/theme.ts` and `lib/storage.ts`
- `domain/currencies.ts` for the currency table
- `domain/types.ts` for `Business`, `CurrencyRow`, `Mode`

## Rules for this folder

- Everything here is yours: screens, local components, selectors, write paths, and its own strings
  (`src/features/settings/strings.ts`, exported as a typed object). Nothing outside this folder reads them.
- Shared code is read-only for you. `src/domain`, `src/lib`, `src/app`, `src/styles`, `src/i18n` and the
  config files are the contract (`docs/SHARED-CONTRACT.md`). If one of them must change, say so in the pull
  request instead of changing it quietly.
- Your storage keys are `qy.settings.<name>` through `defineStore`. No other feature reads them.
- Money is `Minor` integers with the currency's own exponent. Parse with `parseAmountIn`, print with
  `formatIn`. No `Number` arithmetic on an amount outside `src/domain/money.ts`, and no float anywhere.
- Calendar days are ISO strings through `src/lib/dates.ts`. Never build a day from `new Date()` inline.
- A screen that is not built yet says so. It never shows a figure that was not computed from a real book.
- Tests live beside the code (`*.test.ts`) and, for browser journeys, in `tests/e2e/settings*.spec.ts`.
