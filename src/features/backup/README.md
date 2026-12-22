# Backup and restore (النسخ الاحتياطي)

Owner: **Worker C: settings and backup**. This folder is theirs alone.

## What is built

- `container.ts`: the `.qyb` file. Magic, JSON header, AES-256-GCM chunks of 64 KiB, a data key wrapped under
  the password (PBKDF2-SHA256, 600,000 rounds) and under the recovery key (HKDF-SHA256). Every chunk is bound
  to its counter and to the header hash, and the payload carries its own SHA-256.
- `recovery.ts`: 32 random bytes plus 2 check bytes, shown as 11 groups of 5 (55 characters), validated on
  the way back in.
- `book.ts`: the book as the set of `qy.*` store envelopes it is on disk. `qy.backup.*` and `qy.prefs.*` are
  device state and are neither exported nor overwritten.
- `export.ts`: a CSV per table (Arabic headers, plain amounts, byte-order mark, formula guard) and the whole
  book as JSON.
- `download.ts`: save, share through the system sheet where the phone has one, and the file picker.
- `state.ts`: when the last backup was, and the 3-day / 7-day warning.
- `sections/`: the export, restore, tables and erase cards.

## Restore, in order

read the header → check the wraps → decrypt every chunk → check the payload digest → validate every store key
and envelope → show what is in the file → ask for the swap → keep the previous book in memory for undo.
A file that fails any step changes nothing.

## Known gaps

- **The Android app's own `.qyb` is refused, not half-read.** That container is a different producer, and a
  reader for it needs fixtures from the Kotlin app (REWRITE-PLAN §6.1, stage S7). The screen says so.
- **No automatic or scheduled backup.** The browser cannot write to a folder by itself; the state card warns
  when a backup is due instead of pretending one happened.
- **The lock and the store hook are imported from the settings folder.** Both folders are this worker's; the
  alternative was a second PIN implementation. They move to `src/components` when the contract allows it.

## Rules for this folder

Shared code is read-only. Every refusal is a typed `BackupRefusal` with a code the screen turns into a
sentence; nothing is written before the whole file has been checked.
