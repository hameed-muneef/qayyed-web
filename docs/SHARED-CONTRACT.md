# The shared contract

Three people write this app in parallel tonight. This file is the agreement that keeps them from colliding.
**If a file is listed here as shared, a feature worker does not edit it.** If it must change, that is a
conversation, not a commit.

## Who owns what

| Worker                  | Owns                                                                         | Does not touch                           |
| ----------------------- | ---------------------------------------------------------------------------- | ---------------------------------------- |
| A: cashbook and entries | `src/features/cashbook/`, `src/features/ledger/`                             | everything shared, and the other folders |
| B: budgets and debts    | `src/features/budgets/`, `src/features/debts/`                               | everything shared, and the other folders |
| C: settings and backup  | `src/features/settings/`, `src/features/backup/`, `src/features/onboarding/` | everything shared, and the other folders |

Each worker also owns `tests/e2e/<area>*.spec.ts` and the `*.test.ts` files inside their own folders.

### The allowed edges between features

A feature may import another feature **only** through that feature's `public.ts`, and only on an edge listed
here. `public.ts` is the whole contract: what it does not export is not public, and nothing else in that folder
may be imported.

| From                                           | To                                  | What crosses                                                                                                                                                 | Direction                            |
| ---------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| `src/features/cashbook`, `src/features/ledger` | `src/features/debts/public.ts`      | party selectors, entry selectors, allocation selectors, debtsReadState() (absent/ok/unreadable), and the write functions the debts feature chooses to expose | read-only for the caller             |
| `src/features/budgets`                         | `src/features/cashbook/public.ts`   | the spending selector (what was actually spent on a category over a period) and the category list, in the shape the cashbook defines                         | read-only for the caller             |
| `src/features/cashbook`                        | `src/features/settings/public.ts`   | the book currency a new cash entry starts in, and any other settings field the cashbook is granted                                                           | read-only for the caller             |
| `src/features/ledger`                          | `src/features/settings/public.ts`   | the book currency a new entry starts in (`bookCurrency()`), and nothing else                                                                                 | read-only for the caller             |
| `src/features/onboarding`                      | `src/features/settings/public.ts`   | book identity and the initial book mode                                                                                                                      | read and write only for these values |
| `src/features/debts`, `src/features/budgets`   | `src/features/settings/public.ts`   | `bookIdentity()`: the shop's name and its commercial registry, printed at the top of a statement or a budget report                                          | read-only for the caller             |
| `src/features/home`                            | `src/features/onboarding/public.ts` | `takeBookOpenedLine()`: the one short line the home screen shows when the first run has just opened the book, read once and cleared                          | read-only, once per open             |

The report sheet every document is drawn on lives in `src/components/report/` (`sheet.ts` for the PDF,
`ReportSheet.tsx` and `report.css` for the screen). It is shared presentation, which `src/components/**` already
covers: a feature passes it its own words and figures and never edits it for one report.

What comes with it:

- **Onboarding may read and write book identity and the initial book mode only through
  `src/features/settings/public.ts`.** It uses `setBookIdentity(input: ProfileInput, mode: Mode, now: number):
Decision<Business>`, the settings-owned wrapper over `buildProfile`, `businessStore` and `prefsStore`. The
  input and mode are validated before anything is written; the identity and `Prefs.mode` are written only when
  both are acceptable. A refusal writes neither, and a thrown write is surfaced to the caller. The separate
  storage keys have no cross-key rollback guarantee. Onboarding has no storage keys of its own.
- **Worker A never reads a `qy.debts.*` key and never writes to a debts store.** Every write goes through a
  function `src/features/debts/public.ts` exports.
- **Worker B never reads a `qy.cashbook.*` key and never writes to a cashbook store.** Spending comes from the
  selector `src/features/cashbook/public.ts` exports, never from a second count of cash rows.
- **Worker B is the only writer of the book:** parties, entries, allocations. If A needs a shape or a rule that
  is not exported yet, B adds it to `public.ts`; A does not copy the rule into its own folder.
- **The ledger reads one settings value: the book's currency.** `bookCurrency()` is the only export the home
  screen takes from settings, and it is the first choice of the currency a new entry starts in. The rest of
  the order (the currency this book used last, then the first the app knows) lives in
  `src/features/ledger/currency.ts`, not in settings, and the ledger writes no settings key.
- **Worker A never reads a `qy.settings.*` key and never writes to the settings store.** The book currency a
  new cash entry starts in comes from `src/features/settings/public.ts`; another field from settings is added
  there by C, not copied into the cashbook.
- **Worker A owns the shape of the spending selector.** If B needs another shape, A adds it to
  `cashbook/public.ts`; B does not re-derive the figure in its own folder.
- **Each `public.ts` is its owner's file and a contract for the importer.** `debts/public.ts` is B's contract
  for A; `cashbook/public.ts` is A's contract for B. Changing an exported name, parameter or return type is a
  contract change: say it in the pull request, do not do it quietly.
- **No `public.ts` imports the feature that imports it**, so there is no import cycle: those files are the only
  place an arrow turns, and none points back. Nothing else crosses, and a new edge is written here first.

## The shared files (do not edit)

**Build and configuration**

- `package.json`, `package-lock.json`
- `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`
- `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `.gitignore`
- `index.html`
- `capacitor.config.ts`, `android/**`
- `scripts/**`, `.github/workflows/**`

**The shell**

- `src/main.tsx`, `src/App.tsx`
- `src/app/router.tsx`, `src/app/routes.ts`, `src/app/AppShell.tsx`, `src/app/shell.css`

**The domain (pure)**

- `src/domain/money.ts`, `src/domain/currencies.ts`, `src/domain/types.ts`, `src/domain/ledger.ts`

**Platform and presentation**

- `src/lib/storage.ts`, `src/lib/dates.ts`, `src/lib/ids.ts`, `src/lib/theme.ts`
- `src/i18n/ar.ts`, `src/i18n/index.ts` (shell copy only; your own copy goes in your folder)
- `src/styles/tokens.css`, `src/styles/base.css`
- `src/components/**`
- `docs/**`, `README.md`, `AGENTS.md`

## The API you build on

### Money — `src/domain/money.ts`

```ts
type Minor = number & { readonly __brand: 'Minor' };   // an integer count of the currency's minor unit

minor(n: number): Minor                                  // wrap a whole number, throws if not an integer
parseAmount(text: string, exponent: number): Minor | null
parseAmountIn(currency: string, text: string): Minor | null
formatAmount(amount: Minor, exponent: number): string     // "12,345.75"
formatIn(currency: string, amount: Minor): string
amountTextPlain(amount: Minor, exponent: number): string  // "12345.75", for CSV cells
addAmounts(a, b): Minor      subtractAmounts(a, b): Minor
negateAmount(a): Minor       absAmount(a): Minor
sumAmounts(list: readonly Minor[]): Minor
compareAmounts(a, b): -1 | 0 | 1
hasFraction(amount, exponent): boolean
scaleOf(exponent): number
```

Rules: never a float, never `+` on an amount outside this file, never assume two decimals. More decimals
than the currency has is a refusal (`null`), never a rounding.

### Currencies — `src/domain/currencies.ts`

`CURRENCIES`, `isKnown(code)`, `currencyOf(code)`, `exponentOf(code)`, `DEFAULT_EXPONENT`, `MAX_EXPONENT`.

### Entity types — `src/domain/types.ts`

`Mode`, `Side`, `EntryType`, `EntryPurpose`, `Business`, `CurrencyRow`, `FxRate`, `Party`, `LedgerEntry`,
`Allocation`, `CashKind`, `CashSource`, `CashEntry`, `CashItem`, `BudgetPeriod`, `BudgetLine`, `Budget`,
`BudgetState`. Field names match the Kotlin app's tables.

### Ledger arithmetic — `src/domain/ledger.ts`

```ts
accountKeyOf(entry): AccountKey          sameAccount(a, b): boolean
indexEntries(entries): EntryIndex
effectOf(entry, index): Minor             // DEBT +, PAYMENT -, REVERSAL mirrors its target
balanceOf(entries, account): Minor
balancesOf(entries): readonly AccountBalance[]
reversedEntryIds(entries): ReadonlySet<string>
liveEntries(entries): readonly LedgerEntry[]
```

`effectOf` throws when a reversal's target is missing or when a reversal reverses a reversal. Do not catch
that to show a zero.

### Storage — `src/lib/storage.ts`

```ts
defineStore<T>(key, {version, initial, migrate?, validate?}, backend?): Store<T>
Store<T>: { key, get(), set(value), update(fn), subscribe(fn), clear() }
```

- Key: `qy.<your area>.<name>`. Nobody else reads your keys.
- Bump `version` when the shape changes and add `migrate`. A newer payload is refused, not guessed at.
- Pass `validate` for anything a person could hand-edit.
- `readState()` is the report and `get()` is the safe value: `'absent'` (no key yet), `'ok'` (read and
  validated), `'unreadable'` (the key is there but is not JSON, is not an envelope, is a version this build
  cannot migrate, or fails `validate`). **A screen that shows a money figure asks `readState()` before it shows
  a zero**, because "no book yet" and "the book is damaged" are different sentences to a merchant, and a silent
  zero on damaged data is a wrong figure. `get()` keeps returning `initial()` in every case so a screen never
  crashes; it is the report, not `get()`, that tells the two apart.

### Dates — `src/lib/dates.ts`

`isIsoDate`, `todayIso`, `addDays`, `daysBetween`, `weekdayOf`, `WEEK_START` (Saturday), `startOfWeek`,
`monthPeriod`, `periodContains`, `isFuture`. Days are ISO strings; the book's week starts on Saturday.

### Router — `src/app/router.tsx`, `src/app/routes.ts`

`useRouter()` gives `{path, navigate}`; `Link` renders an anchor. The route table is fixed: five nav
destinations plus `/settings/backup` and `/onboarding`. A sub-screen inside your area is your own component
with your own local state, not a new route.

### Copy — `src/i18n/ar.ts`

Shell copy (`nav.*`, `common.*`) is shared and typed. **Your own copy goes in
`src/features/<area>/strings.ts`** as a typed object, so two workers never edit one file.

## Rules that hold for every worker

1. Money is `Minor` integers, parsed and printed through `domain/money.ts`.
2. A feature imports another feature only through its `public.ts`, only on the edge above, and never its stores.
3. Calendar days are ISO strings through `lib/dates.ts`.
4. Every write validates and returns a refusal the merchant can act on. No silent default, no half-written row.
5. The ledger is append-only: a mistake is cancelled by a reversal, never edited or deleted.
6. A screen that is not finished says so. It never shows a figure it did not compute.
7. No new dependency without telling the group.
8. Green before push: `typecheck`, `lint`, `format:check`, `test:unit`, `build`.
9. Arabic, RTL, plain words, and never colour alone as a signal.
