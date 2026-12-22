# Home and entries (الرئيسية)

Owner: **Worker A: cashbook and entries**. This folder is theirs alone.

## Scope

The home summary and the entry screens: what is owed to me and by me per currency, the collection list,
the recent movements, and the forms that record a debt, a payment, or a cancellation.

## What it will hold

- summary cards per currency, never two currencies summed
- collection list by age of debt, with the reminder state
- recent movements and the row that opens an entry
- the new-transaction flow: pick the person, the side, the currency, the amount, the date
- the amount field and the ten-second undo after a save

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
