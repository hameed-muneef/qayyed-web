/**
 * Three books with a month of real activity in them, and the shapes the ask screen answers from.
 *
 * Each book is a whole month of a merchant's or a household's life, written as the rows the app stores: cash rows the
 * merchant typed, and ledger rows a debt and a payment left behind. Nothing here is generated at test time, because a
 * fixture that is computed from the code under test cannot catch the code under test: every figure in these books is
 * a number a person could add up by hand.
 *
 * The books are deliberately different from each other. A shop takes money daily and pays a salary once; a wholesaler
 * holds two currencies, a reversed row and customers who pay in instalments; a household has one salary and spends it
 * on food, rent and the children's school.
 */

import { minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import type { AskCashRow, AskData } from '../ask';

export interface FixtureBook {
  /** The book's name, in the merchant's words. */
  readonly name: string;
  /** A short key, for a test name and a table row. */
  readonly key: string;
  /** The day the merchant asks his questions on. Every span in the scenarios is read against it. */
  readonly today: string;
  /** The currency the screen shows first. */
  readonly displayCurrency: string;
  readonly parties: readonly Party[];
  readonly entries: readonly LedgerEntry[];
  readonly cashRows: readonly AskCashRow[];
  /** What this book is, in one line, for the report. */
  readonly about: string;
}

let seq = 0;

function nextId(prefix: string): string {
  seq += 1;
  return prefix + '-' + String(seq).padStart(4, '0');
}

/** A cash row as the merchant typed it: an amount in the currency's minor unit, on a day, in a category. */
function cash(
  kind: 'INCOME' | 'EXPENSE',
  category: string,
  amountMinor: number,
  dateIso: string,
  note: string | null = null,
  party: string | null = null,
  cancelled = false,
): AskCashRow {
  return {
    kind,
    category,
    currency: 'YER',
    amountMinor: minor(amountMinor),
    dateIso,
    note,
    party,
    cancelled,
  };
}

/** The same, in a second currency: the wholesaler sells some goods in dollars. */
function cashUsd(
  kind: 'INCOME' | 'EXPENSE',
  category: string,
  amountMinor: number,
  dateIso: string,
  note: string | null = null,
): AskCashRow {
  return { ...cash(kind, category, amountMinor, dateIso, note), currency: 'USD' };
}

function party(id: string, name: string, customer = true, supplier = false): Party {
  return {
    id,
    name,
    phone: null,
    isCustomer: customer,
    isSupplier: supplier,
    archivedAt: null,
    createdAt: 1,
  };
}

interface EntryInput {
  readonly partyId: string;
  readonly side: 'RECEIVABLE' | 'PAYABLE';
  readonly type?: 'DEBT' | 'PAYMENT' | 'REVERSAL';
  readonly amountMinor: number;
  readonly entryDate: string;
  readonly currency?: string;
  readonly description?: string | null;
  readonly reversesEntryId?: string | null;
  readonly dueDate?: string | null;
}

/** One row of the ledger, with a reference the merchant would recognise on a statement. */
function entry(input: EntryInput): LedgerEntry {
  const id = nextId('e');
  return {
    id,
    reference: 'D-' + id.slice(2),
    type: input.type ?? 'DEBT',
    partyId: input.partyId,
    side: input.side,
    currency: input.currency ?? 'YER',
    amountMinor: minor(input.amountMinor),
    entryDate: input.entryDate,
    dueDate: input.dueDate ?? null,
    description: input.description ?? null,
    createdAt: 1,
    reversesEntryId: input.reversesEntryId ?? null,
    correctionOfId: null,
    actor: 'user',
    purpose: '',
  };
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Book one: a small shop in Sana'a. One currency, money over the counter every day, a salary once a month.      */
/* ------------------------------------------------------------------------------------------------------------ */

const shopParties: readonly Party[] = [
  party('shop-p1', 'أحمد الحميري'),
  party('shop-p2', 'سالم بن علي'),
  party('shop-p3', 'أبو أحمد', false, true),
  party('shop-p4', 'مؤسسة النور', false, true),
];

const shopEntries: readonly LedgerEntry[] = [
  // Ahmed took 1,200 of goods on the 3rd and paid 500 on the 20th: 700 still on him.
  entry({ partyId: 'shop-p1', side: 'RECEIVABLE', amountMinor: 120_000, entryDate: '2026-12-03' }),
  entry({
    partyId: 'shop-p1',
    side: 'RECEIVABLE',
    type: 'PAYMENT',
    amountMinor: 50_000,
    entryDate: '2026-12-20',
  }),
  // Salem took 600 of goods on the 10th and has paid nothing.
  entry({ partyId: 'shop-p2', side: 'RECEIVABLE', amountMinor: 60_000, entryDate: '2026-12-10' }),
  // The shop owes Abu Ahmed 2,000 for the month's stock, and has paid him 800.
  entry({ partyId: 'shop-p3', side: 'PAYABLE', amountMinor: 200_000, entryDate: '2026-12-01' }),
  entry({
    partyId: 'shop-p3',
    side: 'PAYABLE',
    type: 'PAYMENT',
    amountMinor: 80_000,
    entryDate: '2026-12-18',
  }),
  // And 900 to the printer for the shop's bags and receipts.
  entry({ partyId: 'shop-p4', side: 'PAYABLE', amountMinor: 90_000, entryDate: '2026-12-05' }),
];

const shopCash: readonly AskCashRow[] = [
  cash('EXPENSE', 'إيجار ومرافق', 60_000, '2026-12-01', 'إيجار ديسمبر'),
  cash('EXPENSE', 'بضاعة ومخزون', 180_000, '2026-12-01', 'بضاعة من أبو أحمد', 'أبو أحمد'),
  cash('INCOME', 'مبيعات', 42_000, '2026-12-02'),
  cash('EXPENSE', 'مواصلات', 3_500, '2026-12-02', 'أجرة النقل'),
  cash('INCOME', 'مبيعات', 38_000, '2026-12-03'),
  cash('EXPENSE', 'بضاعة ومخزون', 55_000, '2026-12-04', 'بضاعة من السوق'),
  cash('INCOME', 'مبيعات', 51_000, '2026-12-05'),
  cash('EXPENSE', 'طعام وشراب', 4_200, '2026-12-06', 'غداء'),
  cash('INCOME', 'مبيعات', 47_500, '2026-12-07'),
  cash('EXPENSE', 'رواتب وأجور', 90_000, '2026-12-08', 'راتب العامل'),
  cash('INCOME', 'مبيعات', 33_000, '2026-12-09'),
  cash('EXPENSE', 'إيجار ومرافق', 12_000, '2026-12-10', 'كهرباء'),
  cash('INCOME', 'مبيعات', 60_000, '2026-12-11'),
  cash('EXPENSE', 'مواصلات', 4_000, '2026-12-12', 'بنزين'),
  cash('INCOME', 'مبيعات', 44_000, '2026-12-13'),
  cash('EXPENSE', 'بضاعة ومخزون', 70_000, '2026-12-14', 'بضاعة من أبو أحمد', 'أبو أحمد'),
  cash('INCOME', 'مبيعات', 58_000, '2026-12-15'),
  cash('EXPENSE', 'طعام وشراب', 5_000, '2026-12-16', 'عشاء'),
  cash('INCOME', 'مبيعات', 39_000, '2026-12-17'),
  // Typed twice, so the merchant cancelled the second copy: it must count nowhere.
  cash('EXPENSE', 'بضاعة ومخزون', 25_000, '2026-12-18', 'قيد مكرر', null, true),
  cash('INCOME', 'مبيعات', 66_000, '2026-12-19'),
  cash('EXPENSE', 'مواصلات', 3_000, '2026-12-20', 'أجرة النقل'),
  cash('INCOME', 'مبيعات', 41_000, '2026-12-21'),
  cash('EXPENSE', 'إيجار ومرافق', 8_500, '2026-12-22', 'مياه'),
  cash('INCOME', 'مبيعات', 52_000, '2026-12-23'),
  cash('EXPENSE', 'بضاعة ومخزون', 48_000, '2026-12-24', 'بضاعة من السوق'),
  cash('INCOME', 'مبيعات', 71_000, '2026-12-25'),
  cash('EXPENSE', 'طعام وشراب', 6_300, '2026-12-26', 'غداء'),
  cash('INCOME', 'مبيعات', 35_000, '2026-12-26'),
  // November, a whole month of it, so «الشهر الماضي» has a real month behind it and not two rows.
  cash('EXPENSE', 'إيجار ومرافق', 60_000, '2026-11-01', 'إيجار نوفمبر'),
  cash('INCOME', 'مبيعات', 39_000, '2026-11-02'),
  cash('EXPENSE', 'بضاعة ومخزون', 150_000, '2026-11-03', 'بضاعة من أبو أحمد', 'أبو أحمد'),
  cash('INCOME', 'مبيعات', 44_000, '2026-11-04'),
  cash('EXPENSE', 'مواصلات', 3_000, '2026-11-05', 'أجرة النقل'),
  cash('INCOME', 'مبيعات', 51_000, '2026-11-06'),
  cash('EXPENSE', 'طعام وشراب', 4_500, '2026-11-07', 'غداء'),
  cash('EXPENSE', 'رواتب وأجور', 90_000, '2026-11-08', 'راتب العامل'),
  cash('INCOME', 'مبيعات', 36_000, '2026-11-09'),
  cash('EXPENSE', 'إيجار ومرافق', 11_000, '2026-11-10', 'كهرباء'),
  cash('INCOME', 'مبيعات', 58_000, '2026-11-11'),
  cash('EXPENSE', 'بضاعة ومخزون', 62_000, '2026-11-12', 'بضاعة من السوق'),
  cash('INCOME', 'مبيعات', 42_000, '2026-11-13'),
  cash('EXPENSE', 'مواصلات', 4_200, '2026-11-14', 'بنزين'),
  cash('INCOME', 'مبيعات', 49_000, '2026-11-15'),
  cash('EXPENSE', 'طعام وشراب', 5_200, '2026-11-16', 'عشاء'),
  cash('INCOME', 'مبيعات', 37_000, '2026-11-17'),
  cash('EXPENSE', 'بضاعة ومخزون', 45_000, '2026-11-18', 'بضاعة من السوق'),
  cash('INCOME', 'مبيعات', 63_000, '2026-11-19'),
  cash('EXPENSE', 'إيجار ومرافق', 7_800, '2026-11-20', 'مياه'),
  cash('INCOME', 'مبيعات', 40_000, '2026-11-21'),
  cash('EXPENSE', 'طعام وشراب', 6_000, '2026-11-22', 'غداء'),
  cash('INCOME', 'مبيعات', 55_000, '2026-11-23'),
  cash('EXPENSE', 'مواصلات', 3_400, '2026-11-24', 'أجرة النقل'),
  cash('INCOME', 'مبيعات', 46_000, '2026-11-25'),
  cash('EXPENSE', 'بضاعة ومخزون', 30_000, '2026-11-26', 'قيد مكرر', null, true),
  cash('INCOME', 'مبيعات', 52_000, '2026-11-27'),
  cash('EXPENSE', 'طعام وشراب', 4_900, '2026-11-28', 'عشاء'),
  cash('INCOME', 'مبيعات', 33_000, '2026-11-29'),
];

/* ------------------------------------------------------------------------------------------------------------ */
/* Book two: a wholesaler who sells in riyals and in dollars, with a reversed row and a customer on instalments. */
/* ------------------------------------------------------------------------------------------------------------ */

const wholesaleParties: readonly Party[] = [
  party('ws-p1', 'محمد صالح'),
  party('ws-p2', 'شركة اليمن للتجارة'),
  party('ws-p3', 'علي عبدالله'),
  party('ws-p4', 'مصنع الحديدة', false, true),
  party('ws-p5', 'مورد دبي', false, true),
];

// The 900,000 debt to Ali on the 6th was a typo for 90,000, and it was cancelled by a reversal the same day.
const aliTypo = entry({
  partyId: 'ws-p3',
  side: 'RECEIVABLE',
  amountMinor: 900_000,
  entryDate: '2026-12-06',
  currency: 'YER',
});

const wholesaleEntries: readonly LedgerEntry[] = [
  entry({
    partyId: 'ws-p1',
    side: 'RECEIVABLE',
    amountMinor: 900_000,
    entryDate: '2026-12-02',
    currency: 'YER',
  }),
  entry({
    partyId: 'ws-p1',
    side: 'RECEIVABLE',
    type: 'PAYMENT',
    amountMinor: 400_000,
    entryDate: '2026-12-15',
    currency: 'YER',
  }),
  entry({
    partyId: 'ws-p2',
    side: 'RECEIVABLE',
    amountMinor: 150_000,
    entryDate: '2026-12-04',
    currency: 'USD',
  }),
  entry({
    partyId: 'ws-p2',
    side: 'RECEIVABLE',
    type: 'PAYMENT',
    amountMinor: 50_000,
    entryDate: '2026-12-21',
    currency: 'USD',
  }),
  aliTypo,
  entry({
    partyId: 'ws-p3',
    side: 'RECEIVABLE',
    type: 'REVERSAL',
    amountMinor: 900_000,
    entryDate: '2026-12-06',
    currency: 'YER',
    reversesEntryId: aliTypo.id,
  }),
  entry({
    partyId: 'ws-p3',
    side: 'RECEIVABLE',
    amountMinor: 90_000,
    entryDate: '2026-12-06',
    currency: 'YER',
  }),
  entry({
    partyId: 'ws-p4',
    side: 'PAYABLE',
    amountMinor: 1_200_000,
    entryDate: '2026-12-03',
    currency: 'YER',
  }),
  entry({
    partyId: 'ws-p4',
    side: 'PAYABLE',
    type: 'PAYMENT',
    amountMinor: 500_000,
    entryDate: '2026-12-19',
    currency: 'YER',
  }),
  entry({ partyId: 'ws-p5', side: 'PAYABLE', amountMinor: 80_000, entryDate: '2026-12-08', currency: 'USD' }),
];

const wholesaleCash: readonly AskCashRow[] = [
  cash('INCOME', 'مبيعات', 450_000, '2026-12-01', 'بيع جملة لمحمد صالح', 'محمد صالح'),
  cash('EXPENSE', 'بضاعة ومخزون', 300_000, '2026-12-02', 'بضاعة من مصنع الحديدة', 'مصنع الحديدة'),
  cashUsd('INCOME', 'مبيعات', 150_000, '2026-12-04', 'فاتورة دولارية'),
  cash('EXPENSE', 'مواصلات', 25_000, '2026-12-05', 'نقل بضاعة'),
  cash('INCOME', 'مبيعات', 380_000, '2026-12-06'),
  cash('EXPENSE', 'رواتب وأجور', 240_000, '2026-12-07', 'رواتب'),
  cash('INCOME', 'مبيعات', 520_000, '2026-12-08'),
  cash('EXPENSE', 'إيجار ومرافق', 120_000, '2026-12-09', 'إيجار المخزن'),
  cash('INCOME', 'مبيعات', 275_000, '2026-12-10'),
  cash('EXPENSE', 'بضاعة ومخزون', 640_000, '2026-12-11', 'بضاعة من مصنع الحديدة', 'مصنع الحديدة'),
  cash('INCOME', 'مبيعات', 610_000, '2026-12-12'),
  cash('EXPENSE', 'مواصلات', 18_000, '2026-12-13'),
  cash('INCOME', 'مبيعات', 340_000, '2026-12-14'),
  cash('INCOME', 'مبيعات', 700_000, '2026-12-15'),
  cashUsd('EXPENSE', 'بضاعة ومخزون', 90_000, '2026-12-16', 'بضاعة من مورد دبي'),
  cash('INCOME', 'مبيعات', 480_000, '2026-12-17'),
  cash('EXPENSE', 'إيجار ومرافق', 60_000, '2026-12-18', 'كهرباء المخزن'),
  cash('INCOME', 'مبيعات', 390_000, '2026-12-19'),
  cash('EXPENSE', 'بضاعة ومخزون', 210_000, '2026-12-20'),
  cash('INCOME', 'مبيعات', 560_000, '2026-12-21'),
  cash('EXPENSE', 'طعام وشراب', 30_000, '2026-12-22', 'ضيافة العملاء'),
  cash('INCOME', 'مبيعات', 320_000, '2026-12-23'),
  cash('INCOME', 'مبيعات', 640_000, '2026-12-24'),
  cash('EXPENSE', 'رواتب وأجور', 80_000, '2026-12-25', 'أجر عامل إضافي'),
  cash('INCOME', 'مبيعات', 410_000, '2026-12-26'),
  // A return that was never spent: cancelled before it left the shop.
  cash('EXPENSE', 'بضاعة ومخزون', 150_000, '2026-12-23', 'مرتجع', null, true),
  // November, the month before it: two currencies, and a big stock purchase.
  cash('INCOME', 'مبيعات', 380_000, '2026-11-01'),
  cash('EXPENSE', 'بضاعة ومخزون', 520_000, '2026-11-02', 'بضاعة من مصنع الحديدة', 'مصنع الحديدة'),
  cash('INCOME', 'مبيعات', 420_000, '2026-11-03'),
  cashUsd('INCOME', 'مبيعات', 95_000, '2026-11-04', 'فاتورة دولارية'),
  cash('EXPENSE', 'مواصلات', 22_000, '2026-11-05', 'نقل بضاعة'),
  cash('INCOME', 'مبيعات', 310_000, '2026-11-06'),
  cash('EXPENSE', 'رواتب وأجور', 240_000, '2026-11-07', 'رواتب'),
  cash('INCOME', 'مبيعات', 470_000, '2026-11-08'),
  cash('EXPENSE', 'إيجار ومرافق', 120_000, '2026-11-09', 'إيجار المخزن'),
  cash('INCOME', 'مبيعات', 290_000, '2026-11-10'),
  cash('EXPENSE', 'بضاعة ومخزون', 430_000, '2026-11-11', 'بضاعة من مصنع الحديدة', 'مصنع الحديدة'),
  cash('INCOME', 'مبيعات', 505_000, '2026-11-12'),
  cash('EXPENSE', 'مواصلات', 17_000, '2026-11-13'),
  cash('INCOME', 'مبيعات', 360_000, '2026-11-14'),
  cash('INCOME', 'مبيعات', 610_000, '2026-11-15'),
  cashUsd('EXPENSE', 'بضاعة ومخزون', 70_000, '2026-11-16', 'بضاعة من مورد دبي'),
  cash('INCOME', 'مبيعات', 440_000, '2026-11-17'),
  cash('EXPENSE', 'إيجار ومرافق', 55_000, '2026-11-18', 'كهرباء المخزن'),
  cash('INCOME', 'مبيعات', 330_000, '2026-11-19'),
  cash('EXPENSE', 'بضاعة ومخزون', 240_000, '2026-11-20'),
  cash('INCOME', 'مبيعات', 495_000, '2026-11-21'),
  cash('EXPENSE', 'طعام وشراب', 26_000, '2026-11-22', 'ضيافة العملاء'),
  cash('INCOME', 'مبيعات', 300_000, '2026-11-23'),
  cash('INCOME', 'مبيعات', 560_000, '2026-11-24'),
  cash('EXPENSE', 'رواتب وأجور', 75_000, '2026-11-25', 'أجر عامل إضافي'),
  cash('INCOME', 'مبيعات', 385_000, '2026-11-26'),
  cash('EXPENSE', 'بضاعة ومخزون', 500_000, '2026-11-27', 'بضاعة نوفمبر'),
  cash('INCOME', 'مبيعات', 350_000, '2026-11-30'),
];

/* ------------------------------------------------------------------------------------------------------------ */
/* Book three: a household. One salary, food every week, the rent once, the children's school once.              */
/* ------------------------------------------------------------------------------------------------------------ */

const householdParties: readonly Party[] = [
  party('hh-p1', 'بقالة الحي', false, true),
  party('hh-p2', 'صاحب الشقة', false, true),
  party('hh-p3', 'خالد (أخي)'),
];

const householdEntries: readonly LedgerEntry[] = [
  // The grocer is owed 45 for the month's tab, the landlord 600 for the rent, and my brother borrowed 200.
  entry({
    partyId: 'hh-p1',
    side: 'PAYABLE',
    amountMinor: 4_500,
    entryDate: '2026-12-08',
    description: 'حساب البقالة',
  }),
  entry({
    partyId: 'hh-p2',
    side: 'PAYABLE',
    amountMinor: 60_000,
    entryDate: '2026-12-01',
    description: 'إيجار الشقة',
  }),
  entry({ partyId: 'hh-p2', side: 'PAYABLE', type: 'PAYMENT', amountMinor: 60_000, entryDate: '2026-12-02' }),
  entry({
    partyId: 'hh-p3',
    side: 'RECEIVABLE',
    amountMinor: 20_000,
    entryDate: '2026-12-11',
    description: 'سلفة',
  }),
];

const householdCash: readonly AskCashRow[] = [
  cash('INCOME', 'الراتب', 320_000, '2026-12-01', 'راتب ديسمبر'),
  cash('EXPENSE', 'إيجار ومرافق', 60_000, '2026-12-02', 'إيجار الشقة', 'صاحب الشقة'),
  cash('EXPENSE', 'طعام وشراب', 12_500, '2026-12-03', 'بقالة الأسبوع'),
  cash('EXPENSE', 'مواصلات', 6_000, '2026-12-04', 'مواصلات العمل'),
  cash('EXPENSE', 'صحة', 8_000, '2026-12-05', 'دواء'),
  cash('EXPENSE', 'طعام وشراب', 9_800, '2026-12-07', 'خضار وفاكهة'),
  cash('EXPENSE', 'مدرسة', 45_000, '2026-12-08', 'قسط المدرسة'),
  cash('EXPENSE', 'طعام وشراب', 11_200, '2026-12-10', 'بقالة الأسبوع'),
  cash('EXPENSE', 'مواصلات', 5_500, '2026-12-11'),
  cash('EXPENSE', 'طعام وشراب', 14_000, '2026-12-12', 'عزيمة'),
  cash('EXPENSE', 'إيجار ومرافق', 9_500, '2026-12-13', 'كهرباء'),
  cash('EXPENSE', 'طعام وشراب', 10_400, '2026-12-15', 'بقالة الأسبوع'),
  cash('EXPENSE', 'مدرسة', 7_000, '2026-12-16', 'كتب ودفاتر'),
  cash('EXPENSE', 'مواصلات', 6_000, '2026-12-17'),
  cash('EXPENSE', 'طعام وشراب', 13_000, '2026-12-18', 'لحم'),
  cash('INCOME', 'هدية', 25_000, '2026-12-19', 'عيدية'),
  cash('EXPENSE', 'طعام وشراب', 9_600, '2026-12-20', 'بقالة الأسبوع'),
  cash('EXPENSE', 'صحة', 15_000, '2026-12-21', 'عيادة'),
  cash('EXPENSE', 'مواصلات', 5_500, '2026-12-22'),
  cash('EXPENSE', 'طعام وشراب', 12_000, '2026-12-23'),
  cash('EXPENSE', 'إيجار ومرافق', 6_200, '2026-12-24', 'غاز'),
  cash('EXPENSE', 'طعام وشراب', 11_500, '2026-12-25', 'بقالة الأسبوع'),
  cash('EXPENSE', 'طعام وشراب', 8_000, '2026-12-26', 'فطور'),
  // A purchase that was called off: the shop refunded it, so the row was cancelled.
  cash('EXPENSE', 'طعام وشراب', 30_000, '2026-12-14', 'طلب ألغي', null, true),
  // November: the same shape of month, so a comparison has two real months behind it.
  cash('INCOME', 'الراتب', 320_000, '2026-11-01', 'راتب نوفمبر'),
  cash('EXPENSE', 'إيجار ومرافق', 60_000, '2026-11-02', 'إيجار الشقة', 'صاحب الشقة'),
  cash('EXPENSE', 'طعام وشراب', 13_000, '2026-11-03', 'بقالة الأسبوع'),
  cash('EXPENSE', 'مواصلات', 6_000, '2026-11-04', 'مواصلات العمل'),
  cash('EXPENSE', 'صحة', 9_500, '2026-11-05', 'دواء'),
  cash('EXPENSE', 'طعام وشراب', 10_200, '2026-11-07', 'خضار وفاكهة'),
  cash('EXPENSE', 'مدرسة', 45_000, '2026-11-08', 'قسط المدرسة'),
  cash('EXPENSE', 'طعام وشراب', 11_800, '2026-11-10', 'بقالة الأسبوع'),
  cash('EXPENSE', 'مواصلات', 5_500, '2026-11-11'),
  cash('EXPENSE', 'طعام وشراب', 14_500, '2026-11-12', 'عزيمة'),
  cash('EXPENSE', 'إيجار ومرافق', 9_000, '2026-11-13', 'كهرباء'),
  cash('EXPENSE', 'طعام وشراب', 10_900, '2026-11-15', 'بقالة الأسبوع'),
  cash('EXPENSE', 'مدرسة', 6_500, '2026-11-16', 'كتب ودفاتر'),
  cash('EXPENSE', 'مواصلات', 6_000, '2026-11-17'),
  cash('EXPENSE', 'طعام وشراب', 12_500, '2026-11-18', 'لحم'),
  cash('INCOME', 'هدية', 20_000, '2026-11-19', 'مساعدة من الأهل'),
  cash('EXPENSE', 'طعام وشراب', 9_900, '2026-11-20', 'بقالة الأسبوع'),
  cash('EXPENSE', 'صحة', 14_000, '2026-11-21', 'عيادة'),
  cash('EXPENSE', 'مواصلات', 5_500, '2026-11-22'),
  cash('EXPENSE', 'طعام وشراب', 11_700, '2026-11-23'),
  cash('EXPENSE', 'إيجار ومرافق', 6_000, '2026-11-24', 'غاز'),
  cash('EXPENSE', 'إيجار ومرافق', 55_000, '2026-11-25', 'إيجار نوفمبر', 'صاحب الشقة'),
  cash('EXPENSE', 'طعام وشراب', 12_000, '2026-11-27', 'بقالة الأسبوع'),
  cash('EXPENSE', 'طعام وشراب', 8_500, '2026-11-29', 'فطور'),
  cash('EXPENSE', 'طعام وشراب', 42_000, '2026-11-30', 'بقالة نوفمبر'),
];

export const SHOP: FixtureBook = {
  name: 'متجر صغير',
  key: 'shop',
  today: '2026-12-26',
  displayCurrency: 'YER',
  parties: shopParties,
  entries: shopEntries,
  cashRows: shopCash,
  about: 'دكان في صنعاء: بيع نقدي كل يوم، راتب مرة في الشهر، أربعة حسابات في الدفتر.',
};

export const WHOLESALE: FixtureBook = {
  name: 'تاجر جملة',
  key: 'wholesale',
  today: '2026-12-26',
  displayCurrency: 'YER',
  parties: wholesaleParties,
  entries: wholesaleEntries,
  cashRows: wholesaleCash,
  about: 'جملة بريالين ودولار: قيد عُكس في نفس اليوم، وعميل يدفع على دفعات.',
};

export const HOUSEHOLD: FixtureBook = {
  name: 'بيت',
  key: 'household',
  today: '2026-12-26',
  displayCurrency: 'YER',
  parties: householdParties,
  entries: householdEntries,
  cashRows: householdCash,
  about: 'بيت: راتب واحد، بقالة كل أسبوع، إيجار ومدرسة مرة في الشهر.',
};

export const BOOKS: readonly FixtureBook[] = [SHOP, WHOLESALE, HOUSEHOLD];

/** A book as the ask screen holds it: the same rows, in the shape the pure answerer reads. */
export function askDataOf(book: FixtureBook): AskData {
  return {
    today: book.today,
    cashRows: book.cashRows,
    entries: book.entries,
    parties: book.parties,
    displayCurrency: book.displayCurrency,
  };
}
