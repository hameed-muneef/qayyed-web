import { allAmountsLabel, currencyName, formatDay } from './format';
import { type Minor, formatDisplayIn } from '../../domain/money';
import { csvCell } from '../../components/report/files';
import { S } from './strings';
import {
  Sheet,
  type SheetBand,
  type SheetCard,
  type SheetColumn,
  type SheetFact,
} from '../../components/report/sheet';

/**
 * A party's statement as files: the six columns the screen draws, in the order it draws them.
 *
 * The PDF is a document, not a dump: the sheet module draws the header, the cards, the table and the footer
 * that every report in the app shares, and this file supplies the statement's own words and figures. The CSV and
 * the text file carry the same columns, so the paper and the spreadsheet never disagree.
 */

export interface StatementTotal {
  readonly currency: string;
  readonly label: string;
  readonly debt: string;
  readonly paid: string;
  readonly balance: string;
  /**
   * This row's own state, because one chip cannot be true for two accounts at once.
   *
   * The summary chip belongs to the net: on a statement with a receivable and a payable, printing «مستحق لك» beside a
   * balance the shop owes says the opposite of the row it sits on.
   */
  readonly state: string;
  readonly stateTone: 'ok' | 'due';
}

/** The three figures the reader wants before the rows: what was charged, what was paid, what is left. */
export interface StatementSummary {
  readonly debt: string;
  readonly paid: string;
  readonly balance: string;
  readonly state: string;
  readonly settled: boolean;
  readonly stateTone: 'ok' | 'due';
}

export interface StatementFile {
  readonly heading: string;
  readonly shopName: string;
  readonly registry: string | null;
  readonly reference: string;
  readonly referenceLabel: string;
  /** The code's own words: the reference, the issue date and the app, and nothing else. */
  readonly qrCaption: string;
  readonly partyName: string;
  readonly customerLabel: string;
  readonly partyPhone: string | null;
  readonly phoneLabel: string;
  readonly periodLabel: string;
  readonly period: string;
  readonly issuedLabel: string;
  readonly issued: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly summary: StatementSummary;
  /** What the account stood at before the first row, and the arithmetic that carries it to the closing figure. */
  readonly opening: string;
  readonly reconciliation: readonly { readonly label: string; readonly value: string }[];
  /** What was cancelled: money that is no longer owed, kept off the totals and named on its own line. */
  readonly cancelledDebt: number;
  readonly cancelledPayment: number;
  readonly cancelledDebtLabel: string;
  readonly cancelledPaymentLabel: string;
  readonly summaryLabels: readonly [string, string, string];
  readonly totals: readonly StatementTotal[];
  readonly pageLabel: string;
  readonly pageOf: string;
  readonly activeWord: string;
  readonly cancelledWord: string;
  readonly reversalWord: string;
  /** The cancelled entries, one line each: what went away and why. Context, so it never touches the totals. */
  readonly audit: readonly { readonly label: string; readonly value: string }[];
  readonly auditTitle: string;
  /** The label the reconciliation block wears, the way the screen writes it. */
  readonly reconciliationTitle: string;
  /** The same figures over the window before this one, so the reader has a yardstick. */
  readonly previousPeriod: { readonly label: string; readonly value: string } | null;
  readonly signature: string;
  /** Formal Arabic Tafqeet string for the closing balance. */
  readonly balanceInWords?: string;
  /** Optional scheduled installments for this customer in the primary currency. */
  readonly installments?: readonly {
    readonly label: string;
    readonly dueDateIso: string;
    readonly amountText: string;
    readonly statusLabel: string;
  }[];
  /** Optional payment details / custom footer note. */
  readonly footerNote?: string;
  /** Optional business branding assets. */
  readonly customLogoDataUrl?: string | null;
  readonly stampDataUrl?: string | null;
  readonly signatureDataUrl?: string | null;
  /** Optional customer balance confirmation signature box. */
  readonly showBalanceConfirmation?: boolean;
}

/** The statement as a spreadsheet: the columns, then one closing row per currency. */
export function statementCsv(file: StatementFile): string {
  const rows: string[] = [file.columns.map(csvCell).join(',')];
  for (const row of file.rows) rows.push(row.map(csvCell).join(','));
  for (const total of file.totals) {
    rows.push([total.label, '', total.debt, total.paid, total.balance, ''].map(csvCell).join(','));
  }
  return rows.join('\r\n') + '\r\n';
}

/** The same statement as plain text: the same cells, separated by a bar so the columns stay readable. */
export function statementText(file: StatementFile): string {
  const lines: string[] = [file.columns.join(' | ')];
  for (const row of file.rows) lines.push(row.join(' | '));
  for (const total of file.totals) {
    lines.push([total.label, '', total.debt, total.paid, total.balance, ''].join(' | '));
  }
  return lines.join('\r\n') + '\r\n';
}

export async function statementPdf(file: StatementFile): Promise<Uint8Array> {
  // The customer opens the facts, the way the reference sheet sets them; the number follows the phone.
  const facts: SheetFact[] = [{ label: file.customerLabel, value: file.partyName }];
  if (file.partyPhone !== null && file.partyPhone.trim() !== '') {
    facts.push({ label: file.phoneLabel, value: file.partyPhone });
  }
  facts.push(
    { label: file.referenceLabel, value: file.reference },
    { label: file.periodLabel, value: file.period },
    { label: file.issuedLabel, value: formatDay(file.issued) },
    { label: allAmountsLabel(file.totals[0]?.currency ?? 'YER'), value: '' },
  );

  // The paper wears the report design: the product's banner carrying the statement's own number, then the shop
  // and the customer in one card, the title, the section headings and the figures.
  const moneyName = currencyName(file.totals[0]?.currency ?? 'YER');
  const sheet = await Sheet.create(
    {
      brand: file.shopName,
      brandLine: file.registry,
      title: file.heading,
      subtitle: S.stmt.sheetSubtitle,
      facts,
      design: 'a4',
      meta: [
        { label: file.referenceLabel, value: file.reference },
        { label: file.issuedLabel, value: formatDay(file.issued) },
        { label: file.periodLabel, value: file.period },
        { label: S.stmt.currencyColumn, value: moneyName },
      ],
      party: {
        heading: S.stmt.customerHeading,
        columns: [
          // A book with no name has no shop column: a section label in its place would be a false name on paper.
          ...(file.shopName.trim() === ''
            ? []
            : [
                {
                  icon: 'shop' as const,
                  facts: [
                    { label: S.stmt.shopLabel, value: file.shopName },
                    ...(file.registry === null || file.registry.trim() === ''
                      ? []
                      : [{ label: S.stmt.registryLabel, value: file.registry }]),
                  ],
                },
              ]),
          {
            icon: 'user' as const,
            facts: [
              { label: file.customerLabel, value: file.partyName },
              ...(file.partyPhone === null || file.partyPhone.trim() === ''
                ? []
                : [{ label: file.phoneLabel, value: file.partyPhone }]),
            ],
          },
        ],
      },
      headings: { summary: S.stmt.summaryHeading, table: S.stmt.movementsHeading },
      qr: { payload: 'QAYYED|STATEMENT|' + file.reference + '|' + file.issued, caption: file.qrCaption },
      customLogoDataUrl: file.customLogoDataUrl ?? null,
    },
    { pageLabel: file.pageLabel, signature: file.signature, issue: file.issued },
  );

  // The currency's whole name is written beside every figure, smaller: the number is what the card is for.
  const money = currencyName(file.totals[0]?.currency ?? 'YER');
  const bare = (text: string): string => text.replace(' ' + money, '');
  const cards: SheetCard[] = [
    // The opening balance leads the row: the four figures together are the whole arithmetic, and no block under
    // the table repeats them.
    { label: S.stmt.opening, value: bare(file.opening), unit: money, accent: 'ink' },
    { label: file.summaryLabels[0], value: bare(file.summary.debt), unit: money, accent: 'ink' },
    { label: file.summaryLabels[1], value: bare(file.summary.paid), unit: money, accent: 'ink' },
    {
      label: file.summaryLabels[2],
      value: bare(file.summary.balance),
      unit: money,
      accent: 'ink',
      chip:
        file.summary.state === '' ? undefined : { text: file.summary.state, tone: file.summary.stateTone },
    },
  ];
  sheet.start(cards);
  if (file.balanceInWords !== undefined && file.balanceInWords.trim() !== '') {
    sheet.tafqeetBar(file.balanceInWords);
  }

  // The currency's whole name is long: it is written once, in the money columns' headings, and the cells keep
  // their figures alone.
  const columns: SheetColumn[] = [
    { title: file.columns[0] ?? '', width: 62 },
    { title: file.columns[1] ?? '', width: 205, align: 'right' },
    { title: file.columns[2] ?? '', width: 100, numeric: true },
    { title: file.columns[3] ?? '', width: 100, numeric: true },
    { title: file.columns[4] ?? '', width: 110, numeric: true },
    { title: file.columns[5] ?? '', width: 100 },
  ];
  // The cells are figures alone: the currency is named once, in the header, instead of on every row.
  const rows = file.rows;
  // A cancelled entry keeps its figure but wears the cancelled colour and a strike; a reversal is its own state.
  const tones = file.rows.map((row) => {
    const state = row[5] ?? '';
    // Only the words the sheet knows carry a dot: an opening line, or a dash, is not a state.
    if (state.trim() === '' || state === '—') return null;
    if (state === file.cancelledWord) return 'due' as const;
    if (state === file.reversalWord) return 'warn' as const;
    return null;
  });
  const struck = file.rows.map((row) => (row[5] ?? '') === file.cancelledWord);
  const tail = 40 + file.totals.length * 30;
  // A cancellation is drawn through the description and the two money columns, and nothing else: the date and the
  // state word are not what went away, and the running balance did not move.
  sheet.sectionHead(S.stmt.movementsHeading);
  sheet.table(columns, rows, tones, tail + (file.reconciliation.length > 0 ? 34 : 0), struck, [1, 2, 3]);

  const amount = (minor: number): string =>
    formatDisplayIn(file.totals[0]?.currency ?? 'YER', Math.abs(minor) as Minor);
  // One label on the closing row, and nothing written in the middle of it: the row is a single sentence.
  const bands: SheetBand[] = file.totals.map((total) => ({
    label: total.label,
    cells: { 2: total.debt, 3: total.paid, 4: total.balance },
    chip: total.state === '' ? undefined : { text: total.state, tone: total.stateTone },
  }));
  sheet.bands(bands);
  // A cancelled entry is already on the table, struck, with its reversal row beside it: it is not listed again
  // in a block of its own. What it took away is context, not a row of the ledger, so it keeps one quiet block.
  const cancelledNotes: { readonly label: string; readonly value: string }[] = [];
  if (file.cancelledDebt > 0)
    cancelledNotes.push({ label: file.cancelledDebtLabel, value: amount(file.cancelledDebt) + ' ' + money });
  if (file.cancelledPayment > 0) {
    cancelledNotes.push({
      label: file.cancelledPaymentLabel,
      value: amount(file.cancelledPayment) + ' ' + money,
    });
  }
  if (cancelledNotes.length > 0) {
    sheet.sectionHead(file.auditTitle);
    sheet.block(
      '',
      cancelledNotes.map((line) => ({ label: line.label, value: bare(line.value) })),
      { label: 1, value: 2 },
    );
  }
  if (file.installments !== undefined && file.installments.length > 0) {
    sheet.sectionHead('جدول الأقساط المجدولة');
    sheet.block(
      '',
      file.installments.map((inst) => ({
        label: `${inst.label} (${formatDay(inst.dueDateIso)})`,
        value: `${inst.amountText} · ${inst.statusLabel}`,
      })),
    );
  }
  sheet.confirmationBlock({
    footerNote: file.footerNote,
    showConfirmation: file.showBalanceConfirmation,
    stampDataUrl: file.stampDataUrl,
    signatureDataUrl: file.signatureDataUrl,
  });
  return sheet.finish();
}
