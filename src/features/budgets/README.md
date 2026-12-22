# Budgets (الميزانيات)

Owner: **Worker B: budgets and debts**. This folder is theirs alone.

## Scope

What the merchant means to spend on a category in a period, against what the cashbook says he actually
spent. The planning dialog that writes a budget, and the warnings that read it.

## What it will hold

- budget list and one budget's lines with their progress
- the planning dialog: add, edit, remove, rename a category, copy a budget
- the state of each line: not started, on pace, ahead, over, ended
- warnings when a line is passed, without ever blocking a write
- the budget statement export

## It builds on

- `domain/types.ts` (`Budget`, `BudgetLine`, `BudgetPeriod`, `BudgetState`)
- the cashbook's spending totals (Worker A owns the cashbook; agree on the selector, do not edit their folder)
- `lib/dates.ts` for periods

## Rules for this folder

- Everything here is yours: screens, local components, selectors, write paths, and its own strings
  (`src/features/budgets/strings.ts`, exported as a typed object). Nothing outside this folder reads them.
- Shared code is read-only for you. `src/domain`, `src/lib`, `src/app`, `src/styles`, `src/i18n` and the
  config files are the contract (`docs/SHARED-CONTRACT.md`). If one of them must change, say so in the pull
  request instead of changing it quietly.
- Your storage keys are `qy.budgets.<name>` through `defineStore`. No other feature reads them.
- Money is `Minor` integers with the currency's own exponent. Parse with `parseAmountIn`, print with
  `formatIn`. No `Number` arithmetic on an amount outside `src/domain/money.ts`, and no float anywhere.
- Calendar days are ISO strings through `src/lib/dates.ts`. Never build a day from `new Date()` inline.
- A screen that is not built yet says so. It never shows a figure that was not computed from a real book.
- Tests live beside the code (`*.test.ts`) and, for browser journeys, in `tests/e2e/budgets*.spec.ts`.
