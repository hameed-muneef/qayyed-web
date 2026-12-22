# Working rules for this repo

This repository is being written by three workers in parallel on the same stack, in one night.

1. **Read `docs/SHARED-CONTRACT.md` first.** It lists the files that are shared and must not be edited by a
   feature worker, and the API your feature builds on.
2. **Stay in your folder.** Your work lives in `src/features/<area>/` and your own
   `tests/e2e/<area>*.spec.ts`. Another worker's folder is read-only for you.
3. **No new dependencies.** `package.json` is shared. If you need a package, say so in the pull request and
   use the platform first (Web Crypto, Intl, localStorage).
4. **Money is integers.** `Minor` with the currency's exponent, through `src/domain/money.ts`. No float, no
   `Number` arithmetic on amounts outside that file, no assuming two decimals.
5. **Never show a number you did not compute** from a real book, and never a placeholder that returns a
   plausible value. A screen that is not built says so, in the app's own words.
6. **Every write path validates** and refuses with a reason the merchant can act on. Nothing is edited or
   deleted in the ledger: a mistake is cancelled by a reversal.
7. **Green before you push**: `npm run typecheck && npm run lint && npm run format:check && npm run test:unit
&& npm run build`. Add a unit test for every rule you write and a Playwright test for every journey you
   finish.
8. **Arabic, right to left, plain words.** No accounting jargon. Colour is never the only signal.
