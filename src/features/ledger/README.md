# Home and entries (الرئيسية)

Owner: **Worker A: cashbook and entries**. This folder is theirs alone.

## Scope

The home summary and the entry screens: what is owed to me and by me per currency, the collection list,
the recent movements, and the forms that record a debt, a payment, or a cancellation.

## What it holds

- summary cards per currency, never two currencies summed, with both sides and the net (`summary.ts`)
- the collection list: one row per person per currency, ordered by the age of the oldest debt
- the recent movements, with a row a reversal cancelled named as cancelled rather than hidden
- the new-transaction flow, in the screen and not on a route of its own: the kind, the person (or a new
  one), the amount, the currency, the day, the due date and the description
- the ten-second undo after a save, which writes a reversal rather than deleting the row

Not here yet: the reminder state per row, and a route that opens one entry from the home. Both wait for the
debts screens to expose them through `debts/public.ts`.

## It builds on

- `domain/ledger.ts` for effects and balances
- `domain/types.ts` for `Party`, `LedgerEntry`, `Allocation`
- `domain/money.ts` for every amount
- the debts and parties folder for the write path (Worker B)

## Rules for this folder

- Everything here is yours: screens, local components, selectors, write paths, and its own strings
  (`src/features/ledger/strings.ts`, exported as a typed object). Nothing outside this folder reads them.
- Shared code is read-only for you. `src/domain`, `src/lib`, `src/app`, `src/styles`, `src/i18n` and the
  config files are the contract (`docs/SHARED-CONTRACT.md`). If one of them must change, say so in the pull
  request instead of changing it quietly.
- Your storage keys are `qy.ledger.<name>` through `defineStore`. No other feature reads them.
- Money is `Minor` integers with the currency's own exponent. Parse with `parseAmountIn`, print with
  `formatIn`. No `Number` arithmetic on an amount outside `src/domain/money.ts`, and no float anywhere.
- Calendar days are ISO strings through `src/lib/dates.ts`. Never build a day from `new Date()` inline.
- A screen that is not built yet says so. It never shows a figure that was not computed from a real book.
- Tests live beside the code (`*.test.ts`) and, for browser journeys, in `tests/e2e/ledger*.spec.ts`.
