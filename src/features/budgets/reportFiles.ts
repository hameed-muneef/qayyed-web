import { Sheet, type SheetBand, type SheetCard, type SheetColumn } from '../reports/sheet';
import { S } from './strings';
import type { BudgetReport } from './report';

/**
 * The budget report as a PDF. The sheet module draws the header, the cards, the table and the footer that the
 * statement also uses; this file supplies the report's own figures and the pace bar.
 */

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
    { title: report.columns[0] ?? '', width: 140, align: 'right' },
    { title: report.columns[1] ?? '', width: 90 },
    { title: report.columns[2] ?? '', unit, width: 105 },
    { title: report.columns[3] ?? '', unit, width: 105 },
    { title: report.columns[4] ?? '', unit, width: 95 },
    { title: report.columns[5] ?? '', unit, width: 85 },
    { title: report.columns[6] ?? '', width: 60 },
    { title: report.columns[7] ?? '', width: 85 },
  ];
  const figure = (text: string): string => text.replace(' ' + report.currencyLabel, '');
  const rows = report.rows.map((row) => [
    row.category,
    row.responsible,
    figure(row.planned),
    figure(row.spent),
    figure(row.remaining),
    figure(row.over),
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
        2: figure(report.totals.planned),
        3: figure(report.totals.spent),
        4: figure(report.totals.remaining),
        5: report.totals.over === '—' ? '—' : figure(report.totals.over),
        6: report.totals.percent,
      },
      chip: { text: report.totals.state, tone: report.totals.tone },
    },
  ];
  sheet.bands(bands);
  // The three lines that took the most money, in one quiet box under the totals.
  if (report.top.length > 0) {
    sheet.info([
      {
        label: S.topLines,
        value: report.top.map((line) => line.category + ' ' + line.amount).join('  •  '),
      },
    ]);
  }
  // The box is context, and context that pushes the report onto a second page is not worth its lines.
  sheet.infoBox(report.info, S.infoPrefix);
  return sheet.finish();
}

/** The sheet's own captions, kept beside the layout they label. */

const S_SPENT_CAPTION = S.spentCaption;
