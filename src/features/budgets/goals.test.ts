import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryBackend, setStorageBackend } from '../../lib/storage';
import {
  addSavingsGoal,
  contributeSavingsGoal,
  deleteSavingsGoal,
  goalPercent,
  goalRemaining,
  goalsStore,
} from './goals';

describe('savings goals', () => {
  beforeEach(() => {
    setStorageBackend(createMemoryBackend());
  });

  it('validates inputs and refuses empty names, unknown currencies, or zero targets', () => {
    expect(addSavingsGoal({ name: '', currency: 'SAR', targetText: '1000' })).toEqual({
      ok: false,
      code: 'nameEmpty',
    });
    expect(addSavingsGoal({ name: 'طوارئ', currency: 'XXX', targetText: '1000' })).toEqual({
      ok: false,
      code: 'currencyUnknown',
    });
    expect(addSavingsGoal({ name: 'طوارئ', currency: 'SAR', targetText: '0' })).toEqual({
      ok: false,
      code: 'targetZero',
    });
  });

  it('creates a goal, tracks contributions in integer Minor, and computes percentage and remaining', () => {
    const created = addSavingsGoal({
      name: 'صندوق الطوارئ',
      currency: 'SAR',
      targetText: '1000',
      initialText: '250',
      targetDate: '2026-12-31',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(created.value.targetMinor).toBe(100000);
    expect(created.value.savedMinor).toBe(25000);
    expect(goalPercent(created.value)).toBe(25);
    expect(goalRemaining(created.value)).toBe(75000);

    const added = contributeSavingsGoal(created.value.id, '500');
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.value.savedMinor).toBe(75000);
    expect(goalPercent(added.value)).toBe(75);
    expect(goalRemaining(added.value)).toBe(25000);

    // Over-contributing clamps percent to 100 and remaining to 0
    const finished = contributeSavingsGoal(created.value.id, '500');
    expect(finished.ok).toBe(true);
    if (!finished.ok) return;
    expect(goalPercent(finished.value)).toBe(100);
    expect(goalRemaining(finished.value)).toBe(0);

    deleteSavingsGoal(created.value.id);
    expect(goalsStore.get()).toHaveLength(0);
  });
});
