import { describe, expect, it } from 'vitest';
import { isBookScopedKey } from '../../lib/storage';
import { stagedBatchStore } from './stagedStore';

/**
 * The staged copy is a book's own business. If its key were device-wide, a batch staged while book A was open could be
 * offered back in book B, which is the one thing a half-saved batch must never do.
 */
describe('the staged copy of a batch', () => {
  it('is book-scoped, so a batch staged in one book cannot appear in another', () => {
    expect(stagedBatchStore.key).toBe('qy.cashbook.stagedBatch');
    expect(isBookScopedKey(stagedBatchStore.key)).toBe(true);
  });

  it('starts empty, so nothing is offered before a batch has been staged', () => {
    expect(stagedBatchStore.get()).toBeNull();
  });
});
