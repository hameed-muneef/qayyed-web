# Architecture

## Layers, and which way the arrows point

```
src/app        shell, router, route table          (shared)
src/features   one folder per feature area         (one owner each)
src/components shared UI primitives                (shared)
src/domain     money, currencies, types, ledger    (shared, pure)
src/lib        storage, dates, ids, theme          (shared)
src/styles     tokens and base styles              (shared)
```

- `src/domain` is pure: no React, no storage, no clock, no `window`. That is what makes it testable and what
  makes it the one place the ledger's arithmetic is allowed to live.
- `src/lib` is the platform: storage, dates, ids, theme. It may touch `window`; it never knows what a debt is.
- A feature imports from `domain`, `lib`, `components`, `i18n` and its own folder. **A feature does not reach
  into another feature's internals.** When two features need the same thing, it moves to `domain` (a rule) or
  `components` (a screen piece), and that move is a contract change.
- Edges between features are allowed, and only through one file: a feature may import
  **`src/features/<other>/public.ts`**, and only on an edge this contract registers. There are three today, all
  read-only:
  - `src/features/cashbook` and `src/features/ledger` → `src/features/debts/public.ts`. The ledger is the only
    writer of parties, entries and allocations, so a reader of those rows goes through the writer's own
    selectors instead of a second copy of the rules.
  - `src/features/budgets` → `src/features/cashbook/public.ts`. The cashbook is the only source of what was
    actually spent, so a budget reads its spending selector instead of counting cash rows itself.
  - `src/features/cashbook` → `src/features/settings/public.ts`. The book's default currency is a setting, and
    a cash entry has to start in it, so the cashbook reads it from the settings feature instead of a
    `qy.settings.*` key or a hard-coded currency.

  `public.ts` is the whole contract: what it does not export is not public, and no other file in that folder may
  be imported. No `public.ts` imports the feature that imports it, so the graph stays acyclic: those files are
  the only place an arrow turns, and none points back. Any new edge is a contract change, written here first.

- `src/app` owns the route table and the shell. A feature does not add a route; it fills the screen the route
  already points at.

## Data flow

```
screen  ->  feature write path  ->  domain rules (pure)  ->  defineStore (lib/storage)  ->  localStorage
                                          |
                                     throws a typed refusal
```

1. A screen reads its data from its own store and the shared selectors in `domain`.
2. A write is validated by the feature's own write path, using `domain` rules, before anything is stored.
3. Storage is a versioned envelope per key. A payload that fails its validator is treated as absent, never
   half-read.
4. A refused write returns a reason; the screen shows it. Nothing is silently dropped, and nothing is
   silently defaulted.

## Storage

`defineStore<T>(key, {version, initial, migrate?, validate?})` in `src/lib/storage.ts`:

- one key per store: `qy.<area>.<name>`;
- the envelope is `{"v": <version>, "data": ...}`;
- a lower version goes through `migrate`, a newer version is refused (treated as absent), a payload that
  fails `validate` is treated as absent;
- a refused `localStorage` (private mode, quota) falls back to memory so a screen never throws.

This is deliberately not a database yet. The book has to be exportable as one file for backup, and the
backup work decides between SQLite through Capacitor and IndexedDB. Until then every store is small and
self-contained.

## Why the numbers live where they do

- `domain/money.ts` is the only place an amount becomes text or comes back. It takes the currency's
  exponent, so a Kuwaiti fils is not read as a hundredth.
- `domain/ledger.ts` is the only place a balance is computed: a debt adds, a payment subtracts, a reversal
  mirrors the row it cancels. A reversal whose target is missing throws rather than returning zero, because
  a cancelled debt that reads as still owed is the one mistake a merchant cannot see.
- Allocation (which payment covers which debt) and the collection list are the debts feature's, built on
  those two.

## Decisions and their reasons

| Decision                                        | Why                                                                                 |
| ----------------------------------------------- | ----------------------------------------------------------------------------------- |
| Hash router                                     | the bundle is static and also runs in a WebView; a path segment 404s there          |
| No CSS framework, plain tokens in CSS variables | the Compose palette ports one-to-one, and the Android WebView stays cheap           |
| Tajawal bundled through `@fontsource`           | offline, no font download, the same face the Kotlin app shipped                     |
| Arabic only, forced RTL                         | v1 of the Kotlin app did the same; a second language is a later table in `src/i18n` |
| `appId` `app.qayyid.web`                        | the Kotlin app owns `app.qayyid` on the device and in the store during the rewrite  |
| Build target `chrome64`/`es2017`                | the same old-WebView floor the MRI-APP stack carries                                |

## Open, and where it is decided

- the database engine (SQLite vs IndexedDB) and the export shape: `docs/REWRITE-PLAN.md`, backup stage;
- the `.qyb` reader in the browser: `docs/REWRITE-PLAN.md`, risks;
- the PIN lock in a web app (it is a screen lock, not encryption): `docs/REWRITE-PLAN.md`, security stage;
- the final `appId` and store identity: a release decision, after the port replaces the Kotlin app.
