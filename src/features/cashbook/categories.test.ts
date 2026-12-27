/**
 * One list of categories, and the guard that keeps it one list.
 *
 * The rules here are the ones a merchant would state: «وقود» and «الوقود» are the same category, «بنزين» and «بِنزين»
 * are the same category, and «بضاعة» and «بضاعة ومخزون» are not - they only share a beginning. A name the app already
 * offers is never added a second time, and a near miss is not added silently at all.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import {
  addCustomCategory,
  classifyCategory,
  customCategoriesStore,
  mergedCategoriesFor,
  normalizeCategoryName,
  rememberCategory,
  removeCustomCategory,
} from './categories';

describe('normalizeCategoryName', () => {
  it('treats the alef forms, ta marbuta, ya, diacritics and tatweel as one letter', () => {
    expect(normalizeCategoryName('أجرة')).toBe(normalizeCategoryName('اجره'));
    expect(normalizeCategoryName('وقود')).toBe(normalizeCategoryName('وَقُود'));
    expect(normalizeCategoryName('صيانة')).toBe(normalizeCategoryName('صيانه'));
    expect(normalizeCategoryName('بِنـزين')).toBe(normalizeCategoryName('بنزين'));
  });

  it('drops a leading «ال» and collapses inner spaces', () => {
    expect(normalizeCategoryName('  الوقود ')).toBe('وقود');
    expect(normalizeCategoryName('بضاعة    ومخزون')).toBe('بضاعه ومخزون');
  });

  it('keeps two names that only share a beginning apart', () => {
    expect(normalizeCategoryName('بضاعة')).not.toBe(normalizeCategoryName('بضاعة ومخزون'));
  });
});

describe('classifyCategory', () => {
  beforeEach(() => {
    customCategoriesStore.set([]);
  });

  it("recognises the app's own categories under another spelling", () => {
    expect(classifyCategory('المواصلات', 'EXPENSE', 'business').kind).toBe('preset');
    const match = classifyCategory('بضاعه', 'EXPENSE', 'business');
    expect(match.kind === 'preset' ? match.name : '').toBe('بضاعة');
  });

  it('recognises his own category under another spelling', () => {
    addCustomCategory({ name: 'وقود', kind: 'EXPENSE', color: '#6D28D9' });
    const match = classifyCategory('الوقود', 'EXPENSE', 'business');
    expect(match.kind).toBe('own');
    expect(match.kind === 'own' ? match.name : '').toBe('وقود');
  });

  it('calls a one-letter slip a near miss, not a new category', () => {
    addCustomCategory({ name: 'وقود', kind: 'EXPENSE', color: '#6D28D9' });
    const match = classifyCategory('وقودد', 'EXPENSE', 'business');
    expect(match.kind).toBe('near');
    expect(match.kind === 'near' ? match.name : '').toBe('وقود');
  });

  it('does not call two different categories a slip of each other', () => {
    // «بقالة» and «بضاعة» are two letters apart and mean different things: the e2e save test caught this being merged.
    expect(classifyCategory('بقالة', 'EXPENSE', 'business').kind).toBe('new');
    expect(classifyCategory('بقالة', 'EXPENSE', 'personal').kind).not.toBe('near');
  });

  it('does not merge two different names that share a beginning', () => {
    addCustomCategory({ name: 'بضاعة', kind: 'EXPENSE', color: '#6D28D9' });
    expect(classifyCategory('بضاعة ومخزون', 'EXPENSE', 'business').kind).toBe('new');
  });
});

describe('rememberCategory', () => {
  beforeEach(() => {
    customCategoriesStore.set([]);
  });

  it('adds a new name once and never a second spelling of it', () => {
    expect(rememberCategory('وقود', 'EXPENSE', 'business').kind).toBe('own');
    expect(rememberCategory('الوقود', 'EXPENSE', 'business').kind).toBe('own');
    expect(rememberCategory('وَقود', 'EXPENSE', 'business').kind).toBe('own');
    expect(customCategoriesStore.get()).toHaveLength(1);
  });

  it("leaves the app's own categories out of his list", () => {
    expect(rememberCategory('بضاعة', 'EXPENSE', 'business').kind).toBe('preset');
    expect(customCategoriesStore.get()).toHaveLength(0);
  });

  it('does not add a near miss silently', () => {
    rememberCategory('وقود', 'EXPENSE', 'business');
    expect(rememberCategory('وقودد', 'EXPENSE', 'business').kind).toBe('near');
    expect(customCategoriesStore.get()).toHaveLength(1);
  });

  it("keeps his categories in front of the app's in the list the sheets read", () => {
    rememberCategory('وقود', 'EXPENSE', 'business');
    const merged = mergedCategoriesFor('business', 'EXPENSE', customCategoriesStore.get());
    expect(merged[0]).toBe('وقود');
    expect(merged).toContain('مواصلات');
  });

  it('removing one stops it being suggested without touching a row that used it', () => {
    const created = rememberCategory('وقود', 'EXPENSE', 'business');
    const id = customCategoriesStore.get()[0]!.id;
    removeCustomCategory(id);
    expect(created.kind).toBe('own');
    expect(mergedCategoriesFor('business', 'EXPENSE', customCategoriesStore.get())).not.toContain('وقود');
  });
});
