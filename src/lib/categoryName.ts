/**
 * One spelling for a category name, so the same category is not two categories.
 *
 * Trim, collapse inner spaces, drop a leading «ال», unify the alef forms, «ى» with «ي», and «ة» with «ه», and strip
 * diacritics and tatweel. Two names that normalise the same are the same category; two that do not are left apart,
 * including two names that only share a beginning.
 */
const DIACRITICS = /[\u064B-\u0652\u0670\u0640]/g;

export function normalizeCategoryName(raw: string): string {
  let out = raw.replace(DIACRITICS, '');
  out = out.replace(/[\u0623\u0625\u0622]/g, '\u0627');
  out = out.replace(/\u0649/g, '\u064A');
  out = out.replace(/\u0629/g, '\u0647');
  out = out.replace(/\s+/g, ' ').trim();
  if (out.length > 3 && out.startsWith('\u0627\u0644')) out = out.slice(2);
  return out;
}
