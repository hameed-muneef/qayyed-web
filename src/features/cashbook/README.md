# Cashbook (الصندوق)

Owner: **Worker A: cashbook and entries**. This folder is theirs alone.

## Scope

The daily cash in and out: income and expense entries with a category, a currency and a note; the ledger's payments
seen through the cashbook; the filters (kind, category, currency, source, status, period, date range, text, amount);
the day closing that compares what was expected with what was counted; and the CSV statement.

## What is built

- entry form with the numeric amount field and the category chips, opening in the book's currency from settings,
  and the payment method on every row: cash, transfer, card, cheque or wallet
- the feed of typed rows and of the ledger's payments, read only through `src/features/debts/public.ts`
- filters: kind, category, currency, source, status, day / Saturday week / month / year, a date range on top of
  those, free text and an amount range read in each row's own currency; the totals are computed over what the
  filter kept
- daily closing: opening, income, expense, collections, supplier payments, expected, counted, difference, and
  append-only revisions — a correction is a new revision with a reason
- the non-cash rows of a day are in the book and out of the drawer: the closing counts only cash, and reports the
  non-cash total and how many rows it left out
- the CSV export: Arabic headers, plain amounts, a byte-order mark, the rows and the order of the feed
- the ten-second undo after a cancel, and no edit path anywhere: a correction is a cancel and a new row

Not built here yet: PDF and Excel (CSV only, by the owner's decision).

## The rules this folder keeps

- A ledger payment is income with source `AUTO_CUSTOMER` when its side is receivable, and expense with source
  `AUTO_SUPPLIER` when it is payable. Every payment counts in the book, there is no cash-only flag, and a reversed
  payment stays visible as cancelled while leaving every total.
- The ledger records no payment method, so a mirrored payment cannot be counted in the drawer: the day it sits on
  cannot be closed until the debts feature records the method (README, gaps). A typed row states its own method,
  and a row written before the field existed is read as cash, which is what it counted as.
- Its category is one of the reserved names (`reserved.ts`), and a typed row may not take one.
- A ledger row is read-only here: no cancel, no edit, no delete, because the ledger owns it.
- Money is `Minor` integers with the currency's own exponent, parsed and printed through `domain/money.ts`, and
  every figure is its own left-to-right island with the currency outside it.
- A screen that shows a figure asks `readState()` first: an unreadable book shows an alert and no figures, and the
  save path and the closing refuse to write over it.
- A filter the app cannot read (a malformed date, a bound the row currency cannot hold) says so and shows nothing,
  instead of quietly showing the whole book.

## It builds on

- `domain/types.ts` (`CashEntry`, `CashItem`, `CashKind`, `CashSource`)
- `domain/money.ts` and `domain/currencies.ts`
- `lib/dates.ts` for periods and the Saturday week
- `lib/storage.ts` for the stores: `qy.cashbook.entries`, `qy.cashbook.closings`, `qy.cashbook.lastCurrency`
- `src/features/debts/public.ts` for the ledger's payments and parties
- `src/features/settings/public.ts` for the book currency a new row starts in

## Known gaps, and who closes them

- The book's **mode** (business or personal) is not exported by `settings/public.ts`, so the mirrored rows carry the
  business pair («تحصيل عملاء» / «سداد موردين»). Both pairs are reserved either way. The personal pair needs that
  one export from worker C.
- The **ledger's payment method** is not recorded: `LedgerEntry` has no method field, so a day with a reflected
  payment cannot be closed. Needs a field in `domain/types.ts` and the debts write path.
- The **ledger's read state** comes from `debtsReadState()`; an unreadable ledger is a failed read here, so its rows
  are not shown and no total or closing is computed from the rest of the book.
- There is no subscription to the debts store in the contract, so the ledger's rows are re-read on mount, on focus
  and on a storage event rather than live.

## Rules for this folder

- Everything here is yours: screens, local components, selectors, write paths, and its own strings
  (`src/features/cashbook/strings.ts`, exported as a typed object). Nothing outside this folder reads them.
- Shared code is read-only for you. `src/domain`, `src/lib`, `src/app`, `src/styles`, `src/i18n` and the
  config files are the contract (`docs/SHARED-CONTRACT.md`). If one of them must change, say so in the pull
  request instead of changing it quietly.
- Your storage keys are `qy.cashbook.<name>` through `defineStore`. No other feature reads them.
- Money is `Minor` integers with the currency's own exponent. Parse with `parseAmountIn`, print with `formatIn`. No
  `Number` arithmetic on an amount outside `src/domain/money.ts`, and no float anywhere.
- Calendar days are ISO strings through `src/lib/dates.ts`. Never build a day from `new Date()` inline.
- A screen that is not built yet says so. It never shows a figure that was not computed from a real book.
- Tests live beside the code (`*.test.ts`) and, for browser journeys, in `tests/e2e/cashbook*.spec.ts`.

## How a spoken batch reaches the book

A spoken sentence can be several rows. Writing them one at a time leaves a book that holds half a batch, and every
total then shows a figure the device may not have, so the batch goes through `stagedBatch.ts` instead:

1. every row is checked first (`readDraft` through `commitVoiceBatch`), so a bad third row writes nothing;
2. the rows are staged under `qy.cashbook.stagedBatch`, and the commit stops if the device refused that write;
3. the book is written once, built from the book as it is _at that moment_, so a row written in between is kept;
4. only a device-confirmed book write is called committed. The staged copy is then cleared.

A refused book write puts the book back to the snapshot it had before the batch, so no total moves, and the batch
stays staged with the ids `planBatchIds` already minted: the retry replaces the rows instead of adding a second copy
of each. `saveOutcome.ts` answers what a single save was, and never calls a movement unsaved because its photo failed.

What the staged copy is not: it is never read for a total, a balance or a report, and nothing offers it back to the
merchant yet. It is book-scoped (`isBookScopedKey` is true for `qy.cashbook.stagedBatch`), so a batch staged in one
book cannot appear in another. Closing the review without saving clears it (`closeBatch` in the voice dock); a
relaunch in the middle of a refused batch leaves it in that book's storage, unread, until the next batch replaces it
or a commit clears it. Lifting it back into a reopened sheet is not built, and that is deliberate for now: closing the review discards the
unsaved draft, and a draft interrupted by a restart is not offered back. The staged copy stays in the book's storage
until the next batch replaces it or a commit clears it, and no total, balance or report is computed from it. Offering
it back is a recovery feature, tracked as such, not a gap to fill silently.

The rules above are pinned by tests beside the code, and the cross-book rule by a browser journey:
`tests/e2e/voice-batch-books.spec.ts` stages a refused batch in one book, creates a second book, and checks that
nothing is offered, counted or committed there, that an ordinary save in the second book stays there, and that the
first book is unchanged.
