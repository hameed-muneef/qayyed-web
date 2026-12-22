# Settings (الإعدادات)

Owner: **Worker C: settings and backup**. This folder is theirs alone.

## What is built

- the shop's identity: name, country, the book's currency, the display currency (`rules.ts`, `store.ts`)
- the currencies that are on, and how many decimals each one prints (`rules.ts`)
- the rates against the display currency, with exact integer conversion (`fx.ts`, `fixed.ts`)
- theme (shared `lib/theme.ts`) and font size, which scales the rem-based type tokens (`font.ts`)
- the screen lock: PIN hashed with PBKDF2-SHA256, lockout after five wrong tries (`pin.ts`, `lock.tsx`)
- the daily reminder preference, the kind of book, and the way into backup
- the lock screen itself, in front of this screen and the backup screen

## The shell mount

`src/App.tsx` renders `SettingsRuntime` (this folder) around the shell: it applies the stored font size at
launch and puts the lock in front of the app. That is a shared file, changed with the manager's approval on
23 Dec 2026, and the change is the mount alone.

## What is public

`public.ts` is the only door into this folder: the small fields, the store hook, and the lock. The backup
screens are the one caller (`docs/SHARED-CONTRACT.md`, "The allowed edges between features").

## Known gaps, and why

- **The reminder stores a time; the notification is not wired.** Browser notifications from a backgrounded
  WebView need Capacitor's local-notifications plugin and the Android 13 permission (REWRITE-PLAN §6.8).
- **The mode (business/personal) is a label, not a second book.** The stores are not per-mode yet, so the
  mode is fixed once the shop is named rather than pretending two books exist.
- **The PIN is a screen lock, not encryption** (REWRITE-PLAN §6.4, an owner decision).

## Keys

`qy.settings.business`, `qy.settings.prefs`, `qy.settings.currencies`, `qy.settings.rates`.
The theme stays at `qy.prefs.theme` (a plain string index.html reads before the first paint).

## Rules for this folder

Shared code is read-only: `src/domain`, `src/lib`, `src/app`, `src/styles`, `src/i18n`, `src/components` and
the config files (`docs/SHARED-CONTRACT.md`). Money is `Minor` integers, days are ISO strings, and a screen
that is not built says so.
