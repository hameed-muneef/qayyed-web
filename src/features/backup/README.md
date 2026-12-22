# Backup and restore (النسخ الاحتياطي)

Owner: **Worker C: settings and backup**. This folder is theirs alone.

## Scope

The encrypted `.qyb` file: export with a password and a recovery key, restore into a staging book, verify
it, then swap it in. Until it exists, the screen says so.

## What it will hold

- export with the password and the recovery key, and the key shown once
- restore: read, decrypt, load into staging, check, summarise, swap
- the automatic backup to a chosen folder and its last status
- importing a backup written by the Kotlin app (the migration path off Android)

## It builds on

- `lib/storage.ts` for the book it exports
- `docs/REWRITE-PLAN.md` for the container format and the crypto
- the Web Crypto API, which is available in the browser and in the WebView

## Rules for this folder

- Everything here is yours: screens, local components, selectors, write paths, and its own strings
  (`src/features/backup/strings.ts`, exported as a typed object). Nothing outside this folder reads them.
- Shared code is read-only for you. `src/domain`, `src/lib`, `src/app`, `src/styles`, `src/i18n` and the
  config files are the contract (`docs/SHARED-CONTRACT.md`). If one of them must change, say so in the pull
  request instead of changing it quietly.
- Your storage keys are `qy.backup.<name>` through `defineStore`. No other feature reads them.
- Money is `Minor` integers with the currency's own exponent. Parse with `parseAmountIn`, print with
  `formatIn`. No `Number` arithmetic on an amount outside `src/domain/money.ts`, and no float anywhere.
- Calendar days are ISO strings through `src/lib/dates.ts`. Never build a day from `new Date()` inline.
- A screen that is not built yet says so. It never shows a figure that was not computed from a real book.
- Tests live beside the code (`*.test.ts`) and, for browser journeys, in `tests/e2e/backup*.spec.ts`.
