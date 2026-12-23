import { useEffect, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import './report.css';

/**
 * The report, drawn on screen the way the PDF draws it: the same header, the same cards, the same table, the
 * same footer. One component per part, used by every report the app shows, so a merchant who prints the sheet
 * recognises the screen and the screen recognises the sheet.
 */

export type ReportTone = 'ok' | 'due' | 'info' | 'grey' | 'teal' | 'warn' | 'near';

export interface ReportFact {
  readonly label: string;
  readonly value: string;
}

export interface ReportCard {
  readonly label: string;
  /** The figure alone: the currency's whole name is drawn beside it, smaller and quieter. */
  readonly value: string;
  readonly unit?: string;
  readonly chip?: { readonly text: string; readonly tone: ReportTone };
}

export interface ReportRow {
  readonly cells: readonly string[];
  readonly tone?: ReportTone;
  /** The row's last cell is a word, not a state: it is written plainly instead of wearing a pill. */
  readonly plain?: boolean;
  /** A cancelled entry is written through, the way a ledger strikes it. */
  readonly struck?: boolean;
  /** A line rather than an entry: an opening balance is not a movement, so it does not wear a card. */
  readonly note?: boolean;
}

/** A quiet box under the table: a label on top and one row per line, drawn as wide as its content. */
export interface ReportBox {
  readonly title?: string;
  readonly items: readonly { readonly label: string; readonly value: string }[];
}

export interface ReportSheetProps {
  readonly brand: string;
  readonly brandLine: string | null;
  readonly title: string;
  readonly subtitle: string | null;
  readonly facts: readonly ReportFact[];
  readonly cards: readonly ReportCard[];
  readonly bar?: { readonly caption: string; readonly percent: number; readonly subline: string };
  readonly columns: readonly string[];
  /** The unit under a money column's heading, the way the PDF sets it on the navy band. */
  readonly columnUnits?: readonly (string | null | undefined)[];
  readonly rows: readonly ReportRow[];
  readonly totals: {
    readonly label: string;
    readonly cells: readonly (string | null)[];
    /** How many leading columns the label covers. */
    readonly span?: number;
    readonly chip?: { readonly text: string; readonly tone: ReportTone };
  };
  readonly info?: ReportBox;
  /** The report's own aside: one full-width line under the totals, the way the sheet draws it. */
  readonly infoExtra?: { readonly label: string; readonly value: string };
  /** The cancelled entries, one line each: the same quiet box the PDF draws above the reference box. */
  readonly audit?: readonly { readonly label: string; readonly value: string }[];
  readonly auditTitle?: string;
  /** The one footer both sheets wear: where the sheet came from, and the page it is. */
  readonly footer: { readonly line: string; readonly page: string };
  /** The reference code in the sheet's corner: the same mark the PDF prints there. */
  readonly qr?: { readonly payload: string };
  readonly actions?: ReactNode;
  /** Rows are striped unless the report asks for plain hairlines. */
  readonly zebra?: boolean;
  readonly rowTestId?: string;
  /** Which cell reads as the row's title on a phone; the rest become labelled facts. */
  readonly titleIndex?: number;
  /** Kept for the callers that used to choose a quiet head: every report now wears the navy band. */
  readonly headTone?: 'plain' | 'teal';
}

export function ReportHeader({
  brand,
  brandLine,
  title,
  subtitle,
  facts,
}: Omit<ReportSheetProps, 'cards' | 'columns' | 'rows' | 'totals' | 'footer'>) {
  return (
    <header className="qy-report__head">
      <div className="qy-report__brand">
        <img className="qy-report__mark" src="/assets/logo_mark.png" alt="" width={40} height={40} />
        <div>
          <p className="qy-report__shop">{brand}</p>
          {brandLine === null ? null : <p className="qy-report__registry">{brandLine}</p>}
        </div>
      </div>
      <div className="qy-report__identity">
        <h2 className="qy-report__title">{title}</h2>
        {subtitle === null ? null : <p className="qy-report__subtitle">{subtitle}</p>}
        <dl className="qy-report__facts">
          {facts.map((fact) => (
            <div key={fact.label} className="qy-report__fact">
              <dt>{fact.label}</dt>
              <dd dir="auto">{fact.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </header>
  );
}

export function SummaryCards({ cards }: { readonly cards: readonly ReportCard[] }) {
  return (
    <div className="qy-report__cards">
      {cards.map((card) => (
        <div key={card.label} className="qy-report__card">
          <p className="qy-report__card-label">{card.label}</p>
          <p className="qy-report__card-value">
            <span className="qy-report__figure">{card.value}</span>
            {card.unit === undefined ? null : <span className="qy-report__unit">{card.unit}</span>}
          </p>
          {card.chip === undefined ? null : (
            <span className="qy-report__chip" data-tone={card.chip.tone}>
              {card.chip.text}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

export function PaceBar({ bar }: { readonly bar: NonNullable<ReportSheetProps['bar']> }) {
  return (
    <div className="qy-report__pace">
      {/* The caption and its share read as one phrase on the right, the way the paper draws them. */}
      <p className="qy-report__pace-head">
        <span>{bar.caption}:</span>
        <span className="qy-report__pace-percent">{bar.percent}%</span>
      </p>
      <div className="qy-report__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bar.percent} aria-label={bar.caption}>
        <span style={{ inlineSize: Math.min(Math.max(bar.percent, 0), 100) + '%' }} />
      </div>
      <p className="qy-report__pace-sub">{bar.subline}</p>
    </div>
  );
}

/** A cell that is a figure and the currency's whole name: the two are drawn at their own weights. */
function Cell({ text }: { readonly text: string }) {
  const match = /^([\d][\d.,]*)\s+([\u0600-\u06FF].*)$/.exec(text);
  if (match === null) return <>{text}</>;
  return (
    <>
      <span className="qy-report__figure">{match[1]}</span>
      <span className="qy-report__unit">{match[2]}</span>
    </>
  );
}

export function ReportTable({
  columns,
  columnUnits,
  rows,
  totals,
  rowTestId,
  titleIndex = 0,
  headTone,
}: Pick<
  ReportSheetProps,
  'columns' | 'columnUnits' | 'rows' | 'totals' | 'rowTestId' | 'titleIndex' | 'headTone'
>) {
  return (
    <>
    <div className="qy-report__scroll">
      <table className="qy-report__table" data-head={headTone ?? 'plain'}>
        <thead>
          <tr>
            {columns.map((column, index) => {
              const unit = columnUnits?.[index];
              return (
                <th key={column} scope="col">
                  {column}
                  {unit === undefined || unit === null || unit === '' ? null : (
                    <span className="qy-report__col-unit">{unit}</span>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const last = row.cells.length - 1;
            return (
              <tr
                key={String(index)}
                data-alt={index % 2 === 1 ? 'yes' : 'no'}
                data-struck={row.struck === true ? 'yes' : 'no'}
                data-testid={rowTestId ?? 'report-row'}
              >
                {row.cells.map((cell, columnIndex) =>
                  columnIndex === last ? (
                    <td key={columnIndex}>
                      {cell === '' ? null : row.plain === true ? (
                        <span className="qy-report__state">{cell}</span>
                      ) : (
                        <span className="qy-report__chip" data-tone={row.tone ?? 'grey'}>
                          {cell}
                        </span>
                      )}
                    </td>
                  ) : (
                    <td key={columnIndex} className={columnIndex === 0 ? 'qy-report__wide' : 'qy-report__num'}>
                      <Cell text={cell} />
                    </td>
                  ),
                )}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td className="qy-report__wide" colSpan={totals.span ?? 1}>
              {totals.label}
            </td>
            {totals.cells.map((cell, index) => (
              <td key={index} className="qy-report__num">
                {cell === null ? null : <Cell text={cell} />}
              </td>
            ))}
            <td>
              {totals.chip === undefined ? null : (
                <span className="qy-report__chip" data-tone={totals.chip.tone}>
                  {totals.chip.text}
                </span>
              )}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
      <ul className="qy-report__list">
        {rows.map((row, index) => (
          <li key={String(index)} className="qy-report__item" data-note={row.note === true ? 'yes' : 'no'}>
            {row.note === true ? (
              // An opening balance is a line, not an entry: it carries its word and its figure and nothing else.
              <p className="qy-report__note">
                <span>{row.cells.find((cell) => cell.trim() !== '' && cell !== '-' && cell !== '—') ?? ''}</span>
                <span className="qy-report__note-value">{row.cells[row.cells.length - 2]}</span>
              </p>
            ) : (
              <>
                <p className="qy-report__item-head">
                  {row.cells.slice(0, titleIndex).map((cell, cellIndex) => (
                    <span key={cellIndex}>{cell}</span>
                  ))}
                </p>
                <p className="qy-report__item-title">{row.cells[titleIndex]}</p>
                <dl className="qy-report__item-facts">
                  {row.cells.slice(titleIndex + 1, row.cells.length - 1).map((cell, cellIndex) =>
                    cell === '' ? null : (
                      <div key={cellIndex}>
                        <dt>{columns[cellIndex + titleIndex + 1]}</dt>
                        <dd>
                          <Cell text={cell} />
                        </dd>
                      </div>
                    ),
                  )}
                </dl>
                {row.cells[row.cells.length - 1] === '' ? null : row.plain === true ? (
                  <span className="qy-report__state">{row.cells[row.cells.length - 1]}</span>
                ) : (
                  <span className="qy-report__chip" data-tone={row.tone ?? 'grey'}>
                    {row.cells[row.cells.length - 1]}
                  </span>
                )}
              </>
            )}
          </li>
        ))}
        {/* The table's foot row, kept on a phone: the same label, the same figures, the same chip. */}
        <li className="qy-report__item" data-total="yes">
          <p className="qy-report__item-title">{totals.label}</p>
          <dl className="qy-report__item-facts">
            {totals.cells.map((cell, cellIndex) =>
              cell === null || cell === '' ? null : (
                <div key={cellIndex}>
                  <dt>{columns[totals.span === undefined ? cellIndex : cellIndex + totals.span]}</dt>
                  <dd>
                    <Cell text={cell} />
                  </dd>
                </div>
              ),
            )}
          </dl>
          {totals.chip === undefined ? null : (
            <span className="qy-report__chip" data-tone={totals.chip.tone}>
              {totals.chip.text}
            </span>
          )}
        </li>
      </ul>
    </>
  );
}

/**
 * The quiet box under the table: a label on top and one row per line.
 *
 * It is as wide as what it carries. The PDF draws the same box to the same rule, so a two-line note never
 * becomes a page-wide frame with an empty middle.
 */
export function ReferenceBox({ box, testId }: { readonly box: ReportBox; readonly testId?: string }) {
  const lines = box.items.filter((item) => item.value !== '');
  if (lines.length === 0) return null;
  return (
    <div className="qy-report__box" data-testid={testId}>
      {box.title === undefined || box.title.trim() === '' ? null : (
        <p className="qy-report__box-title">{box.title}</p>
      )}
      <dl className="qy-report__box-list">
        {lines.map((line) => (
          <div key={line.label} className="qy-report__box-row">
            <dt>{line.label}</dt>
            <dd>{line.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function ReportFooter({ footer }: { readonly footer: ReportSheetProps['footer'] }) {
  return (
    <footer className="qy-report__foot">
      <span>
        {footer.line} • {footer.page}
      </span>
    </footer>
  );
}

/** The corner code: drawn from the same payload the PDF encodes, so the paper and the screen scan alike. */
function SheetCode({ payload }: { readonly payload: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void QRCode.toDataURL(payload, {
      errorCorrectionLevel: 'M',
      margin: 0,
      width: 132,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (live) setSrc(url);
      })
      .catch(() => {
        if (live) setSrc(null);
      });
    return () => {
      live = false;
    };
  }, [payload]);
  return src === null ? null : <img className="qy-report__qr" src={src} alt="" data-testid="report-qr" />;
}

/** The whole sheet, in the order the PDF draws it. */
export function ReportSheet(props: ReportSheetProps) {
  return (
    <div className="qy-report__frame">
      {/* The sheet's controls are the app's, not the document's: they sit above the page, never on it. */}
      <div className="qy-report__toolbar" data-testid="report-toolbar">
        {props.actions}
        <button
          type="button"
          className="qy-report__mono"
          data-testid="report-print-mono"
          onClick={() => {
            // The print variant is the same sheet with the colour taken out: the reader keeps the layout and
            // loses only the ink a black-and-white printer cannot show.
            const root = document.documentElement;
            if (root.dataset.printMono === 'yes') delete root.dataset.printMono;
            else root.dataset.printMono = 'yes';
            window.print();
          }}
        >
          طباعة أبيض/أسود
        </button>
      </div>
      <article className="qy-report" data-testid="report-sheet" data-zebra={props.zebra === false ? 'no' : 'yes'}>
        <ReportHeader {...props} />
        <SummaryCards cards={props.cards} />
        {props.bar === undefined ? null : <PaceBar bar={props.bar} />}
        <ReportTable
          headTone={props.headTone}
          columns={props.columns}
          columnUnits={props.columnUnits}
          rows={props.rows}
          totals={props.totals}
          rowTestId={props.rowTestId}
          titleIndex={props.titleIndex}
        />
        {props.audit === undefined || props.audit.length === 0 ? null : (
          <ReferenceBox box={{ title: props.auditTitle, items: props.audit }} testId="report-audit" />
        )}
        {props.infoExtra === undefined ? null : (
          <p className="qy-report__info">
            <span className="qy-report__info-label">{props.infoExtra.label}:</span> {props.infoExtra.value}
          </p>
        )}
        {props.info === undefined ? null : <ReferenceBox box={props.info} testId="report-reference" />}
        <ReportFooter footer={props.footer} />
        {props.qr === undefined ? null : <SheetCode payload={props.qr.payload} />}
      </article>
    </div>
  );
}
