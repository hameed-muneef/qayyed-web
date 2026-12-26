import { describe, expect, it } from 'vitest';
import { saveOutcome } from './saveOutcome';

/**
 * The decision the entry sheet makes after its writes settle. Benign: the "failures" are values the test passes in,
 * so nothing is written and no device is involved.
 */
describe('what a save is called', () => {
  const refused = new Error('the device refused the write');

  it('is saved when both writes landed', () => {
    expect(saveOutcome(null, null)).toBe('saved');
  });

  it('is a refused movement when the row did not land, whatever the photo did', () => {
    expect(saveOutcome(refused, null)).toBe('movement-refused');
    expect(saveOutcome(refused, refused)).toBe('movement-refused');
  });

  it('is a refused photo, not a refused movement, when only the photo did not land', () => {
    expect(saveOutcome(null, refused)).toBe('photo-refused');
  });
});
