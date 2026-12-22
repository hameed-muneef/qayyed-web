# قيّد — Qayyed (web)

The rewrite of **Qayyed**, the offline-first Arabic debt and cashbook app for small merchants, onto the
stack MRI-APP already ships: Vite + React 19 + TypeScript, design-system tokens, RTL-first, light and dark,
Capacitor for Android, Vitest for units and Playwright for browser journeys.

The Kotlin app (`hameed-muneef/Qayyed`, Jetpack Compose) is the source of truth for behaviour. This repo is
the port: same rules, same money, same Arabic copy, new platform. The port plan is
[docs/REWRITE-PLAN.md](docs/REWRITE-PLAN.md).

## Status: scaffold

What works today: the app shell (top bar, five destinations, hash router), the design tokens and RTL base,
the storage layer, the money and ledger domain, the theme switch in Settings, CI, and the Android wrapper.

What does not work yet, and says so on screen: cashbook, home summary, debts and parties, budgets, backup,
onboarding. **Nothing in this repo stores a real book yet.**

## Run it

```bash
npm ci
npm run dev            # http://localhost:3000
npm run typecheck      # tsc --noEmit
npm run lint           # eslint
npm run test:unit      # vitest
npm run test:e2e       # playwright (needs npx playwright install chromium once)
npm run build          # type-check + production bundle
npm run build:android  # bundle + cap sync into android/
```

## Where things are

| Path                   | What lives there                                            |
| ---------------------- | ----------------------------------------------------------- |
| `src/app/`             | shell, router, route table (shared)                         |
| `src/domain/`          | money, currencies, entity types, ledger arithmetic (shared) |
| `src/lib/`             | storage, dates, ids, theme (shared)                         |
| `src/i18n/`            | Arabic copy for the shell (shared)                          |
| `src/styles/`          | design tokens and base styles (shared)                      |
| `src/components/`      | components used by more than one feature (shared)           |
| `src/features/<area>/` | one folder per feature area, owned by one worker            |
| `docs/`                | architecture, the shared contract, the rewrite plan         |
| `.github/workflows/`   | CI and the Android emulator smoke run                       |

Three workers build the feature areas in parallel. **Read [docs/SHARED-CONTRACT.md](docs/SHARED-CONTRACT.md)
before your first commit**: it names the files nobody edits alone and the API every feature builds on.

## Platform decisions taken tonight

- Hash routing, not path routing: the bundle ships as a static app and inside a WebView, where a deep path 404s.
- Storage is one versioned `localStorage` key per store through `defineStore`. A real database (SQLite via
  Capacitor, or IndexedDB) comes with the backup work, because the book has to be exportable as one file.
- `appId` is `app.qayyid.web` for now: the Kotlin app owns `app.qayyid` on the phone and in the store.
- Arabic only, `dir="rtl"` on `<html>`, Tajawal bundled. No second language in v1, matching the Kotlin app.
