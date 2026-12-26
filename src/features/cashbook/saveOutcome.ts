/**
 * What one save did, from the two failures the stores report once the writes have settled.
 *
 * A movement and its receipt photo are two writes, and either can be refused on its own. The sheet must never call a
 * movement unsaved because its photo failed: the merchant would record it a second time. This is the whole decision,
 * kept pure so it can be pinned without a device and without inducing a failure.
 */
export type SaveOutcome = 'saved' | 'movement-refused' | 'photo-refused';

export function saveOutcome(movementFailure: Error | null, photoFailure: Error | null): SaveOutcome {
  if (movementFailure !== null) return 'movement-refused';
  if (photoFailure !== null) return 'photo-refused';
  return 'saved';
}
