# Release notes

What changed for the merchant, and what is deliberately not there yet. One section per batch, newest first.

## Cashbook save and spoken batches (unreleased)

- A movement that reached the device is never called unsaved because its receipt photo did not. The photo's own
  notice says the movement is saved, that the photo is not, and that the movement must not be recorded again.
- A spoken sentence that becomes several movements is written in one staged step: the rows are staged first, the book
  is written once from the book as it stands, and nothing is called saved until the device confirms it. A refused
  write leaves the book exactly as it was and keeps the batch on screen for one retry, with the same row ids, so a
  retry cannot duplicate a movement.
- Deliberate limit, not a defect: **closing the voice review discards the unsaved draft.** A draft interrupted by a
  restart is **not offered back** after the app reopens; the staged copy stays in that book's storage, unread, and no
  total, balance or report is computed from it. Offering it back is a recovery feature and is not part of this batch.
