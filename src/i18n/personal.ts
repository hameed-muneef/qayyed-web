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

  // P.statisticsTitle (Strings.kt:1458): the personal home's own statistics block.
  'home.statsTitle': 'إحصائيات',
  'home.statsCashOut': 'المصروف',
  'home.statsCashIn': 'المدخولات',
  'home.statsDebtMine': 'ديون لي',
  'home.statsDebtOnMe': 'ديون علي',
  'home.statsWeek': 'أسبوع',
  'home.statsMonth': 'شهر',
  'home.statsYear': 'سنة',
  'home.periodWeek': 'هذا الأسبوع',
  'home.periodMonth': 'هذا الشهر',
  'home.periodYear': 'هذه السنة',

  // P.agingTitle (Strings.kt:1488).
  'home.agingTitle': 'عمر ديون الأشخاص',

  // P.debtsTab names the personal book's screen; the bar shows the same word as the tab.
  'debts.title': 'الديون',

  // P.cashClosingCollections (Strings.kt:1430): the strip is named for the debt in the personal book.
  'home.collectToday': 'تحصيل دين',

  // The counts name people, not customers and suppliers (P: شخص واحد عليه دين / أشخاص لهم دين).
  'home.openOne': 'شخص واحد عليه دين',
  'home.openTwo': 'شخصان عليهما دين',
  'home.openMany': 'أشخاص عليهم دين',
  'home.noneOpen': 'لا أشخاص عليهم دين',
  'home.openOnePayable': 'شخص واحد له دين',
  'home.openTwoPayable': 'شخصان لهما دين',
  'home.openManyPayable': 'أشخاص لهم دين',
  'home.noneOpenPayable': 'لا أشخاص لهم دين',

  // P.emptyHome / P.addFirstPerson.
  // The first-run invitation says the same thing in both books: a person, a debt, and the screen is a book.
  'home.emptyTitle': 'ابدأ بأول شخص',
  'home.emptyBody':
    'سجّل عميلًا لك أو موردًا لك عليه دين. كل رقم في هذه الشاشة يُحسب من دفترك، ولا يظهر رقم لم يُحسب.',
  'home.addPerson': 'إضافة شخص',
};
