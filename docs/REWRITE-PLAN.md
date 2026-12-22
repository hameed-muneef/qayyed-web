# The port: Qayyed from Kotlin/Compose to this stack

Source of truth: `github.com/hameed-muneef/Qayyed` at `main` (Android, Kotlin, Jetpack Compose, Room +
SQLCipher, no network permission). Target: this repository, Vite + React + TypeScript + Capacitor, the same
stack MRI-APP ships.

This document maps every screen and feature area of the Kotlin app onto a module here, gives the data model
each one needs, states the order to build them in, and lists the risks that are already visible. Where a
number is given, it was measured in the Kotlin repository, not guessed.

## 1. What is being ported, measured

|                      | Kotlin app                                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Production Kotlin    | 140 files, 36,191 lines                                                                                                             |
| Test Kotlin          | 305 files, 41,446 lines                                                                                                             |
| Arabic copy          | 840 strings in `Strings.kt`                                                                                                         |
| Screens (routes)     | 26 in `MainActivity.Route`                                                                                                          |
| Database             | Room, schema version 8, seven migrations (1→8)                                                                                      |
| Backup container     | `.qyb` format version 7 (personal) / 5 (business), AES-256-GCM, PBKDF2-HMAC-SHA256 600,000 rounds                                   |
| Cashbook file format | version 3 (soft cancellation, daily closings)                                                                                       |
| Other modules        | `core:domain` (money, ledger, budgets, licence, reminders, FX), `core:export` (CSV, xlsx), `tools/issuer` (offline licence signing) |

The app is offline-only and has no account, so **every** rule that matters lives in the client. That is why
this port is mostly a careful re-implementation of rules, not a screen rebuild.

## 2. Layer mapping

| Kotlin                                                      | Here                                                                                             | State                                           |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| `core:domain` (money, ledger)                               | `src/domain/money.ts`, `src/domain/ledger.ts`, `src/domain/currencies.ts`, `src/domain/types.ts` | **done** (money, currencies, effects, balances) |
| `core:domain` (budgets, reminders, licence, FX, shared box) | `src/features/budgets`, `src/features/settings`, `src/features/debts` (per area)                 | open                                            |
| `core:database` (Room, repository, audit chain, swap)       | feature store modules + the database decision (see §6)                                           | open                                            |
| `core:backup`                                               | `src/features/backup`                                                                            | open                                            |
| `core:export`                                               | `src/features/<area>/export.ts`                                                                  | open                                            |
| `app/ui/*.kt` (Compose screens)                             | `src/features/<area>/*.tsx`                                                                      | placeholders                                    |
| `app/data/*.kt` (stores, prefs, reminders)                  | `src/features/<area>/store.ts`, `src/lib/storage.ts`                                             | storage layer **done**                          |
| `ui/Theme.kt` (tokens, Tajawal)                             | `src/styles/tokens.css`, `src/styles/base.css`                                                   | **done**                                        |
| `Strings.kt`                                                | `src/i18n/ar.ts` (shell) + `src/features/<area>/strings.ts` (feature)                            | shell **done**                                  |
| `MainActivity` route stack                                  | `src/app/router.tsx`, `src/app/routes.ts`                                                        | **done** (7 routes of the 26)                   |

## 3. Screen map — all 26 Kotlin routes

| Kotlin route                     | Module here                                              | What it becomes                                          |
| -------------------------------- | -------------------------------------------------------- | -------------------------------------------------------- |
| `Welcome`                        | `features/onboarding`                                    | first run: welcome, then mode choice                     |
| `ModeChoice`                     | `features/onboarding`                                    | business or personal book                                |
| `Profile`                        | `features/onboarding`                                    | shop name, country, currency, then into the book         |
| `Main`                           | `features/ledger`                                        | home: per-currency summary, collection list, recent rows |
| `NewTxType`                      | `features/ledger`                                        | the type chooser in front of the form                    |
| `NewTx`                          | `features/ledger`                                        | pick the person, then the amount                         |
| `AddEntry`                       | `features/ledger` (form) + `features/debts` (write path) | record a debt or a payment                               |
| `Details`                        | `features/debts`                                         | one entry, its allocations, cancel with a reversal       |
| `Allocate`                       | `features/debts`                                         | place a payment on the debts it covers                   |
| `AddParty`                       | `features/debts`                                         | add a customer or supplier                               |
| `Party`                          | `features/debts`                                         | party profile: balance, rows, statement                  |
| `Search`                         | `features/debts`                                         | search people and entries                                |
| `EditLog`                        | `features/debts`                                         | the hash-chained audit rows                              |
| `Cashbook`                       | `features/cashbook`                                      | the feed, the filters, the totals                        |
| `AddCash`                        | `features/cashbook`                                      | income or expense entry                                  |
| `Budgets`                        | `features/budgets`                                       | budgets and the planning dialog                          |
| `Settings`                       | `features/settings`                                      | the book's settings                                      |
| `Currencies`                     | `features/settings`                                      | which currencies are on                                  |
| `Rates`                          | `features/settings`                                      | the display currency's rates                             |
| `Security`                       | `features/settings`                                      | PIN, biometric, secure screen                            |
| `Backup`                         | `features/backup`                                        | export, and the way into restore                         |
| `Restore`                        | `features/backup`                                        | restore into staging, verify, swap                       |
| `License`                        | `features/settings`                                      | the Pro token                                            |
| `About`                          | `features/settings`                                      | about, version, the recovery-key screen                  |
| `SharedBox`                      | `features/debts` (later)                                 | the shared book exchanged as files                       |
| `ProfileCardBalance`-style cards | `features/ledger`                                        | summary components                                       |

Routes this repo does not have yet, and that the plan adds when their feature lands: `/debts/party/:id`,
`/debts/entry/:id`, `/debts/new`, `/debts/allocate/:paymentId`, `/cashbook/new`, `/settings/security`,
`/settings/rates`, `/settings/currencies`, `/settings/license`, `/settings/about`. Adding a route is a change
to `src/app/routes.ts`, which is shared: coordinate it, do not slip it in.

## 4. Data model per module

The Kotlin tables, with the fields the port keeps. `Minor` means an integer count of the currency's own
minor unit (see `src/domain/money.ts`).

### Ledger (worker B) — `features/debts`

- `Party`: id, name, phone, isCustomer, isSupplier, archivedAt, createdAt.
- `LedgerEntry`: id, reference (`D-000016`), type (DEBT | PAYMENT | REVERSAL), partyId, side
  (RECEIVABLE | PAYABLE), currency, amountMinor, entryDate (ISO), dueDate, description, createdAt,
  reversesEntryId, correctionOfId, actor, purpose (`''` | `wallet_deposit`).
- `Allocation`: id, paymentEntryId, debtEntryId, amountMinor, createdAt, voidedAt, origin
  (manual | wallet | auto).
- `ReferenceCounter`: kind → next value.
- `AuditLog`: seq, at, actor, action, entityType, entityId, beforeJson, afterJson, reason, prevHash, hash.
  The hash is `SHA-256(prev_hash ‖ canonical(fields))` where canonical joins `len:value` with U+001F and
  includes `reason` **only when it is present**. A port that serialises differently breaks every existing
  chain: copy `AuditChain.kt` exactly and test against a fixture.
- Rules the write path must enforce (from `LedgerError`): amount > 0 and within range; no future date;
  currency enabled; party needs a role; name not blank/control/duplicate/too long; reversal once only, never
  of a reversal; allocation never exceeds its payment or its debt; a party with a balance cannot be deleted;
  free plan caps at 30 customers but never blocks an existing one.
- Proposed keys: `qy.debts.parties`, `qy.debts.entries`, `qy.debts.allocations`, `qy.debts.audit`,
  `qy.debts.counters`.

### Home and entry forms (worker A) — `features/ledger`

Reads the ledger through `domain/ledger.ts`; no data of its own except UI state. The collection list is a
selector over entries + parties, ordered by the age of the oldest open debt, and it never sums two
currencies. Key: `qy.ledger.ui` (filters and the last opened tab only).

### Cashbook (worker A) — `features/cashbook`

- `CashEntry`: id, kind (INCOME | EXPENSE), category, currency, amountMinor, dateIso, note, cancelled,
  cancelledAt.
- `CashItem`: the feed row: the above plus source (MANUAL | AUTO_CUSTOMER | AUTO_SUPPLIER), partyName,
  linkedEntryId, reference, transactionType.
- Category lists: `incomeCats`, `expenseCats`; `nonCashPaymentIds`.
- Daily closing: dateIso, currency, and append-only `revisions[]` each with revision, closedAt,
  expectedBalanceMinor, incomeMinor, expenseMinor, customerCollectionsMinor, supplierPaymentsMinor,
  countedMinor, differenceMinor, status (BALANCED | SHORTAGE | SURPLUS), note, correctionReason,
  transactionFingerprint.
- Filters: kind, category, currency, source, status, from, to, text, exact amount, transaction type.
- The week starts **Saturday** (`lib/dates.ts`, `WEEK_START`).
- Keys: `qy.cashbook.entries`, `qy.cashbook.categories`, `qy.cashbook.closings`.

### Budgets (worker B) — `features/budgets`

- `Budget`: id, name, currency, period {start, end}, lines[]; `BudgetLine`: category, budgetedMinor,
  responsible, partyId.
- `BudgetState`: NOT_STARTED | ON_PACE | AHEAD | OVER | ENDED, read against today's date and the cashbook's
  own category totals, so the two can never disagree about the same money.
- Key: `qy.budgets.books`.

### Settings (worker C) — `features/settings`

- `Business`: name, country, createdAt, defaultCurrency, fxBase.
- `CurrencyRow`: code, minorExponent, displayDecimals, enabled. `FxRate`: code, scaledRate, rateDate.
- Preferences: theme, mode (business | personal), PIN (salt, hash, length), lockout state, reminder
  schedule and per-account reminder state, auto-backup target and last status.
- Keys: `qy.settings.business`, `qy.settings.prefs`, `qy.settings.currencies`, `qy.settings.rates`.
- The theme preference stays a raw string at `qy.prefs.theme` (not an envelope): `index.html` reads it before
  the first paint.

### Backup (worker C) — `features/backup`

- The `.qyb` container (format 1..7): `magic(8) | header_len(4) | header(JSON) | chunks`; each chunk is
  `length(4) | AES-256-GCM(ciphertext+tag)`, nonce = `prefix(4) | counter(8)`, AAD =
  `SHA-256(header) | counter(8) | lastFlag(1)`. The data key is wrapped once under the password (PBKDF2,
  600,000 rounds, salt in the header) and always once under the recovery key (HKDF-SHA256 of 32 random
  bytes). Recovery key: 32 bytes + 2 check bytes, shown as 11 groups of 5 base32 characters.
- Restore: read with size limits → decrypt → load into a staging book → check row counts, per-account
  balances, the audit head hash and a content digest → summarise to the merchant → swap.
- Keys: `qy.backup.state`, and the book itself.

## 5. Build order

Each stage ends with something a merchant could hold, and with its own tests.

| #   | Stage                                                                                              | Depends on | Done when                                                                                                              |
| --- | -------------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------- |
| S0  | Scaffold, tokens, storage, money, ledger arithmetic, shell, CI                                     | —          | **done tonight**                                                                                                       |
| S1  | Ledger write path: parties, entries, reversal, allocations, audit chain, search                    | S0         | a debt and a payment can be recorded and the balance is right, proven by unit tests on the rules and a browser journey |
| S2  | Home: per-currency summary, collection list, recent rows, the new-transaction flow, 10-second undo | S1         | a merchant can do his whole day's work: record, see who owes what, cancel a mistake                                    |
| S3  | Cashbook: entries, filters, categories, day closing                                                | S2         | the cashbook and the ledger never disagree about the same payment                                                      |
| S4  | Budgets: budgets, the planning dialog, progress and warnings                                       | S3         | a budget reads the cashbook's own totals and says over/under                                                           |
| S5  | Settings: business, currencies, display currency, mode switch, font scale                          | S1         | the book's identity and currencies are editable                                                                        |
| S6  | Backup and restore: `.qyb` writer, reader, staging verify, swap, auto-backup                       | S5         | a book can leave the device and come back, and a corrupt file is refused rather than half-restored                     |
| S7  | **Import from the Kotlin app** (the migration path)                                                | S6         | a `.qyb` written by the Android app opens here with every row, the audit chain intact                                  |
| S8  | Security: PIN, biometric, secure screen                                                            | S5         | the lock behaves as it does on Android, or the owner's new rule does                                                   |
| S9  | Export: CSV, then xlsx, then PDF                                                                   | S3, S4     | a statement prints the same figures as the screen, in Arabic, right to left                                            |
| S10 | FX rates and multi-currency display                                                                | S5         | two currencies are shown side by side and never added together                                                         |
| S11 | Reminders: daily collection reminder                                                               | S2         | one notification a day, at the merchant's time, on Android                                                             |
| S12 | Shared box: the book exchanged with another phone as files                                         | S1, S6     | two phones can hand a day to each other and neither loses a row                                                        |
| S13 | Licence (Pro)                                                                                      | S5         | the free plan caps at 30 customers; a valid token lifts it offline                                                     |
| S14 | Onboarding polish, old-WebView polyfills, store build                                              | all        | the APK installs on Android 8 and opens a book                                                                         |

S1–S6 are the spine: they are what makes the app useful, and everything else is a layer on top. S7 is what
makes it _safe to switch_: without it a merchant loses his books.

## 6. Risks, in the order they would hurt

1. **Reading a `.qyb` file written by the Kotlin app (S7).** The browser cannot open the SQLCipher database;
   the encrypted `.qyb` export is the only way off Android. A reader that is _almost_ right is worse than
   none: it must match the header layout, the PBKDF2 parameters, the HKDF info string (`qyb1-recovery`), the
   wrap AAD (`qyb1-wrap|<type>|<backupId>`), the chunk AAD and the 64 KiB chunking byte for byte.
   _Mitigation:_ commit fixture files produced by the Kotlin app (a known password, a known recovery key, a
   small book) and make the reader pass on them before it is used on a real book. Until such a fixture exists
   the reader is unproven, and the plan says so.
2. **PBKDF2 at 600,000 rounds in a browser.** Correct but slow: expect one to three seconds on a mid-range
   phone, and it must not block the UI. Run it in a Web Worker with a progress line, and keep the 1,200,000
   cap the Kotlin reader has.
3. **The PDF statement.** The Kotlin PDF is drawn with the Android text engine, which shapes Arabic
   properly. In JavaScript there is no shaping in `pdf-lib` or `pdfkit`, so Arabic in a generated PDF comes
   out as disconnected letters unless something shapes it. Options, cheapest first: (a) a print stylesheet and
   the browser's own print-to-PDF, which shapes correctly and keeps the owner's layout in CSS; (b) render each
   page to a canvas and embed the image (correct shaping, no selectable text, bigger files); (c) a shaping
   engine in wasm (harfbuzz) — most work. Recommendation: (a) for v1, and ask the owner, because his statement
   brief is a layout he has already approved.
4. **A PIN that does not encrypt is not protection.** On Android the database key lives in the Keystore and
   the PIN is only a screen lock. In a browser, anything in `localStorage` is readable by anyone with the
   device or a devtools window. Two honest choices: derive the book's key from the PIN (real protection, and
   a forgotten PIN means the book is gone unless the recovery key exists), or keep the PIN as a screen lock
   and say so. **This is the owner's decision, not the implementer's.**
5. **Storage size.** `localStorage` gives roughly 5 MB. A shop with years of entries and a cashbook can
   approach that. The database decision (SQLite through a Capacitor plugin, or IndexedDB) cannot wait past
   S6, and it must be made with the backup format in view: the export is what makes a switch safe.
6. **Audit chain compatibility.** The hash is over a canonical serialisation (`len:field` joined by U+001F,
   `reason` only when present). One different separator or a missing length prefix and every restored row
   fails its own hash, which the app would report as tampering. Port `AuditChain.kt` literally and test it
   against a row written by the Kotlin app.
7. **The licence, on the web.** The token is ES256 over a payload that includes a device id derived from
   `ANDROID_ID`. A browser has no such id, and a web app is copyable in a way an APK is not. Either the web
   app gets a new device identity (a random id stored with the book, bound at first activation) or Pro is not
   enforced on the web. Owner decision.
8. **Reminders.** Browser notifications do not fire from a backgrounded WebView. This needs Capacitor's
   local-notifications plugin, the Android 13 permission, and a boot receiver for the alarm to survive a
   restart, the same shape the Kotlin app has.
9. **The shared box over WhatsApp.** On Android it hands a file to WhatsApp and reads one back. On the web
   that becomes the Web Share API (where it exists) or a downloaded file the merchant sends himself, plus
   device identity and a merge rule (429 lines in `domain/SharedBox.kt`). It is the feature most likely to
   behave differently on the web, and it is the last one in the order for that reason.
10. **Old Android WebViews.** The APK must parse on Chrome 64 (the stack's floor). Vite's `target` covers
    syntax; built-ins still need the MRI-APP polyfills (`Object.fromEntries`, `Promise.allSettled`,
    `crypto.randomUUID`) before the store build.
11. **840 Arabic strings.** Copy is the owner's, already reviewed. Port them as they are; do not reword.
    Western digits and the LTR isolate around amounts are already in `src/styles/base.css`.
12. **Multi-currency.** Three-decimal currencies (KWD, BHD, OMR, JOD, IQD, LYD, TND) and zero-decimal ones
    (JPY, KRW, DJF, KMF) are the reason nothing may assume two decimals. `domain/money.ts` handles it; every
    new screen must use it.

## 7. Size, honestly

| Area                                                    | Kotlin source | Expected TypeScript                                     |
| ------------------------------------------------------- | ------------- | ------------------------------------------------------- |
| Domain (money, ledger, budgets, FX, reminders, licence) | ~3,200 lines  | 2,000–2,500                                             |
| Stores, prefs, write paths, audit                       | ~3,600 lines  | 2,500–3,000                                             |
| Backup, restore, swap                                   | ~1,800 lines  | 1,500–2,000                                             |
| Export (CSV, xlsx, PDF)                                 | ~4,000 lines  | 3,000–3,500                                             |
| Screens and shell                                       | ~19,000 lines | 15,000–18,000                                           |
| Strings                                                 | 840 entries   | 840 entries                                             |
| **Total**                                               | **36,191**    | **≈26,000–32,000**, plus roughly as much again in tests |

With three people working in parallel on the areas in §5, S1–S6 is a few weeks of focused work and S7–S14
another few. That is an estimate, not a promise: the two items that can move it most are the `.qyb` reader
and the PDF.

## 8. What this repo already has, and what a worker must not touch

Built tonight (S0): the shell with five destinations and a hash router, the design tokens ported from
`Theme.kt` (light and dark), the RTL base, the Tajawal font, the storage layer with versioned envelopes and
migrations, the money and ledger domain with tests, the theme switch, CI (type-check, lint, format, unit,
build, Capacitor sync), the Android project, the emulator smoke workflow, and the browser journeys.

The shared contract, with the exact file list and the API, is
[SHARED-CONTRACT.md](SHARED-CONTRACT.md). In one line: `src/domain`, `src/lib`, `src/app`, `src/styles`,
`src/i18n`, `src/components`, the config files and `docs/` are shared; a feature worker owns
`src/features/<area>/` and nothing else.

## 9. Decisions the owner has to make

1. The database engine (SQLite through Capacitor, or IndexedDB) — before S6.
2. What the PIN means on the web: encryption, or a screen lock that says it is one.
3. The PDF: print stylesheet, or a drawn page.
4. Whether Pro is enforced on the web at all, and if so what identifies a device.
5. The final `appId` and whether this build replaces the Kotlin app in the Play listing.
6. Whether the shared box ships on the web, or stays an Android feature.
