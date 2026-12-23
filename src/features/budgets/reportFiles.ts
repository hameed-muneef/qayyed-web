import { Sheet, type SheetBand, type SheetCard, type SheetColumn } from '../reports/sheet';
import { S } from './strings';
import type { BudgetReport } from './report';

/**
 * The budget report as a PDF. The sheet module draws the header, the cards, the table and the footer that the
 * statement also uses; this file supplies the report's own figures and the pace bar.
 */

/** The columns the blocks under the table sit on, by the order the table declares them in. */
const GUIDES = { label: 0, value: 3 };

export async function budgetReportPdf(
  report: BudgetReport,
  brand: string,
  brandLine: string | null,
): Promise<Uint8Array> {
  const sheet = await Sheet.create(
    {
      brand,
      brandLine,
      title: report.title,
      subtitle: report.name,
      facts: report.facts,
    },
    { line: report.footerLine, pageLabel: report.pageLabel, signature: report.signature, issue: report.facts[2]?.value ?? '' },
  );

  // The figure stands alone in the card and the currency's whole name sits beside it, smaller.
  const moneyUnit = report.currencyLabel;
  const bare = (text: string): string => text.replace(' ' + moneyUnit, '');
  const cards: SheetCard[] = [
    { label: report.labels.planned, value: bare(report.cards.planned), unit: moneyUnit, accent: 'ink' },
    { label: report.labels.spent, value: bare(report.cards.spent), unit: moneyUnit, accent: 'ink' },
    {
      label: report.labels.remaining,
      value: bare(report.cards.remaining),
      unit: moneyUnit,
      accent: 'ink',
      // The state is a dot and its word: the card itself stays the same white panel as its two neighbours.
      chip: { text: report.cards.chipText, tone: report.cards.chipTone },
    },
  ];
  sheet.start(cards);

  // The bar carries its share and nothing else: the figures under it live in the reference box, once.
  sheet.bar(S_SPENT_CAPTION, report.pace.spentPercent, report.underBar);

  // The currency's whole name is long, so a narrow table carries it in the column's own heading and leaves the
  // cells to their figures: a figure that wraps is a figure nobody can read.
  const unit = report.currencyLabel;
  const columns: SheetColumn[] = [
    { title: report.columns[0] ?? '', width: 128, align: 'right' },
    { title: report.columns[1] ?? '', width: 82 },
    { title: report.columns[2] ?? '', unit, width: 98, numeric: true },
    { title: report.columns[3] ?? '', unit, width: 98, numeric: true },
    { title: report.columns[4] ?? '', unit, width: 92, numeric: true },
    { title: report.columns[5] ?? '', unit, width: 78, numeric: true },
    { title: report.columns[6] ?? '', width: 58, numeric: true },
    // The state word is the longest cell on the page and the last column: it gets the room it needs.
    { title: report.columns[7] ?? '', width: 106 },
  ];
  // The cell keeps the currency: the sheet draws it on a second line under the figure, small and grey, the
  // way the reference does.
  const rows = report.rows.map((row) => [
    row.category,
    row.responsible,
    row.planned,
    row.spent,
    row.remaining,
    row.over,
    row.percent,
    row.state,
  ]);
  sheet.table(
    columns,
    rows,
    report.rows.map((row) => row.tone),
  );

  const bands: SheetBand[] = [
    {
      label: report.totals.label,
      cells: {
        2: report.totals.planned,
        3: report.totals.spent,
        4: report.totals.remaining,
        5: report.totals.over,
        6: report.totals.percent,
      },
      chip: { text: report.totals.state, tone: report.totals.tone },
    },
  ];
  sheet.bands(bands);
  // The three lines that took the most money, as a block of their own: the item on the right, its figure on the left.
  if (report.top.length > 0) {
    // The blocks continue the table's grid: the name on «البند», the figure on «المصروف الفعلي».
    sheet.block(
      S.topLines + ':',
      report.top.map((line) => ({ label: line.category, value: line.amount })),
      GUIDES,
    );
  }
  // The block is context, and context that pushes the report onto a second page is not worth its lines.
  sheet.block(S.infoPrefix, report.info, GUIDES);
  return sheet.finish();
}

/** The sheet's own captions, kept beside the layout they label. */

const S_SPENT_CAPTION = S.spentCaption;
