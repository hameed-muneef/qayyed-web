# Debts and parties (الديون)

Owner: **Worker B: budgets and debts**. This folder is theirs alone.

## Scope

People and the ledger itself: adding a customer or a supplier, recording a debt or a payment, placing a
payment on the debts it covers, cancelling a row with a reversal, and the audit trail of every change.

## What it will hold

- party list, party profile, add and archive
- the write path: validation, reference numbering, reversal, allocation caps
- allocations: which payment covers which debt, voided allocations, the wallet deposit
- the edit log: hash-chained audit rows with a before and after
- search across parties and entries

## It builds on

- `domain/ledger.ts` and `domain/types.ts`
- `domain/money.ts`
- `lib/storage.ts` and `lib/ids.ts`
- nothing from the cashbook folder except its published types in `domain/types.ts`

## Rules for this folder

- Everything here is yours: screens, local components, selectors, write paths, and its own strings
  (`src/features/debts/strings.ts`, exported as a typed object). Nothing outside this folder reads them.
- Shared code is read-only for you. `src/domain`, `src/lib`, `src/app`, `src/styles`, `src/i18n` and the
  config files are the contract (`docs/SHARED-CONTRACT.md`). If one of them must change, say so in the pull
  request instead of changing it quietly.
- Your storage keys are `qy.debts.<name>` through `defineStore`. No other feature reads them.
- Money is `Minor` integers with the currency's own exponent. Parse with `parseAmountIn`, print with
  `formatIn`. No `Number` arithmetic on an amount outside `src/domain/money.ts`, and no float anywhere.
- Calendar days are ISO strings through `src/lib/dates.ts`. Never build a day from `new Date()` inline.
- A screen that is not built yet says so. It never shows a figure that was not computed from a real book.
- Tests live beside the code (`*.test.ts`) and, for browser journeys, in `tests/e2e/debts*.spec.ts`.
