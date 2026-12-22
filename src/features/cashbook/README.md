# Cashbook (الصندوق)

Owner: **Worker A: cashbook and entries**. This folder is theirs alone.

## Scope

The daily cash in and out: income and expense entries with a category, a currency and a note; the period
filters (day, week starting Saturday, month, year); the day closing that compares what was expected with
what was counted; and the CSV / Excel / PDF statement of the cashbook.

## What it will hold

- entry form with the numeric amount field and the category chips
- the feed of typed rows and of ledger payments seen through the cashbook
- filters: kind, category, currency, source, status, date range, text, amount
- daily closing: expected balance, counted cash, shortage or surplus, revisions
- the non-cash payment list, which decides what the closing counts

## It builds on

- `domain/types.ts` (`CashEntry`, `CashItem`, `CashKind`, `CashSource`)
- `domain/money.ts` and `domain/currencies.ts`
- `lib/dates.ts` for periods and the Saturday week
- `lib/storage.ts` for the store
- the ledger's payment rows (Worker B owns them; agree on the shape, do not edit their folder)

## Rules for this folder

- Everything here is yours: screens, local components, selectors, write paths, and its own strings
  (`src/features/cashbook/strings.ts`, exported as a typed object). Nothing outside this folder reads them.
- Shared code is read-only for you. `src/domain`, `src/lib`, `src/app`, `src/styles`, `src/i18n` and the
  config files are the contract (`docs/SHARED-CONTRACT.md`). If one of them must change, say so in the pull
  request instead of changing it quietly.
- Your storage keys are `qy.cashbook.<name>` through `defineStore`. No other feature reads them.
- Money is `Minor` integers with the currency's own exponent. Parse with `parseAmountIn`, print with
  `formatIn`. No `Number` arithmetic on an amount outside `src/domain/money.ts`, and no float anywhere.
- Calendar days are ISO strings through `src/lib/dates.ts`. Never build a day from `new Date()` inline.
- A screen that is not built yet says so. It never shows a figure that was not computed from a real book.
- Tests live beside the code (`*.test.ts`) and, for browser journeys, in `tests/e2e/cashbook*.spec.ts`.
