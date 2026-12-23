import { describe, expect, it } from 'vitest';
import { actionLabel } from './strings';

describe('actionLabel', () => {
  it('names the three party actions for the commercial book', () => {
    expect(actionLabel('partyAdded', false)).toBe('+ عميل جديد');
    expect(actionLabel('partyUpdated', false)).toBe('تعديل بيانات العميل');
    expect(actionLabel('partyArchived', false)).toBe('حذف العميل');
  });

  it('changes only those three in the personal book', () => {
    expect(actionLabel('partyAdded', true)).toBe('شخص جديد');
    expect(actionLabel('partyUpdated', true)).toBe('تعديل بيانات الشخص');
    expect(actionLabel('partyArchived', true)).toBe('حذف الشخص');
    // Everything else is one shared label in both books.
    for (const action of ['entryAdded', 'allocationSaved', 'allocationVoided', 'restored']) {
      expect(actionLabel(action, true)).toBe(actionLabel(action, false));
    }
  });

  it('prints an action it does not know as it was stored', () => {
    expect(actionLabel('somethingNew', false)).toBe('somethingNew');
    expect(actionLabel('somethingNew', true)).toBe('somethingNew');
  });
});
