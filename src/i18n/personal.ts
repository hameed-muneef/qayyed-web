/**
 * What the personal book says differently, taken word for word from the Compose app's own table
 * (app/src/main/kotlin/app/qayyid/Strings.kt, object P, lines 1423–1520) so the two apps cannot drift.
 *
 * Only the words live here: every feature stays in both books (P's own note: «only the names change in the
 * personal book, every feature stays»). A key that is not here keeps the business line, which is what the
 * Compose app does for the tab labels that read the same in both books.
 *
 * Approved wording: the owner signed these off (2026-12-07 / 12 Dec 2026) and they are not to be reworded.
 */

import type { StringKey } from './ar';

export const personalAr: Partial<Record<StringKey, string>> = {
  // P.receivableTitle / P.payableTitle (19 Dec 2026): the block names the debt, not a customer or a supplier.
  'home.owedToMe': 'ديون لي',
  'home.iOwe': 'ديون علي',

  // P.emptyHome / P.addFirstPerson.
  'home.emptyTitle': 'لا توجد حركات بعد.',
  'home.emptyBody': 'أضف أول شخص وابدأ.',
  'home.addPerson': 'أضف أول شخص',
};
