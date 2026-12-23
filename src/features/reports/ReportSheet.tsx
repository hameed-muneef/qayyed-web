import type { ReactNode } from 'react';
import './report.css';

/**
 * The report, drawn on screen the way the PDF draws it: the same header, the same cards, the same table, the
 * same footer. One component per part, used by every report the app shows, so a merchant who prints the sheet
 * recognises the screen and the screen recognises the sheet.
 */

export type ReportTone = 'ok' | 'due' | 'info' | 'grey' | 'teal' | 'warn';

export interface ReportFact {
  readonly label: string;
  readonly value: string;
}

export interface ReportCard {
  readonly label: string;
  readonly value: string;
  readonly accent?: 'ink' | 'teal';
  readonly chip?: { readonly text: string; readonly tone: ReportTone };
  /** The card the report is about wears the accent wash; the others stay white. */
  readonly tinted?: boolean;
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

export interface ReportSheetProps {
  readonly brand: string;
  readonly brandLine: string | null;
  readonly title: string;
  readonly subtitle: string | null;
  readonly facts: readonly ReportFact[];
  readonly cards: readonly ReportCard[];
  readonly bar?: { readonly caption: string; readonly percent: number; readonly subline: string };
  readonly columns: readonly string[];
  readonly rows: readonly ReportRow[];
  readonly totals: {
    readonly label: string;
    readonly cells: readonly (string | null)[];
    /** How many leading columns the label covers. */
    readonly span?: number;
    readonly chip?: { readonly text: string; readonly tone: ReportTone };
  };
  readonly info?: string;
  readonly footer: { readonly line: string; readonly page: string; readonly signature: string; readonly issue: string };
  readonly actions?: ReactNode;
  /** Rows are striped unless the report asks for plain hairlines. */
  readonly zebra?: boolean;
  readonly rowTestId?: string;
  /** Which cell reads as the row's title on a phone; the rest become labelled facts. */
  readonly titleIndex?: number;
  /** A statement's head is the dark teal band; a budget report keeps the quiet one. */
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
        <div
          key={card.label}
          className="qy-report__card"
          data-accent={card.accent ?? 'ink'}
          data-tinted={card.tinted === true ? 'yes' : 'no'}
        >
          <p className="qy-report__card-label">{card.label}</p>
          <p className="qy-report__card-value">{card.value}</p>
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
      <p className="qy-report__pace-head">
        <span>{bar.caption}</span>
        <span className="qy-report__pace-percent">{bar.percent}%</span>
      </p>
      <div className="qy-report__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bar.percent} aria-label={bar.caption}>
        <span style={{ inlineSize: Math.min(Math.max(bar.percent, 0), 100) + '%' }} />
      </div>
      <p className="qy-report__pace-sub">{bar.subline}</p>
    </div>
  );
}

export function ReportTable({
  columns,
  rows,
  totals,
  rowTestId,
  titleIndex = 0,
  headTone,
}: Pick<ReportSheetProps, 'columns' | 'rows' | 'totals' | 'rowTestId' | 'titleIndex' | 'headTone'>) {
  return (
    <>
    <div className="qy-report__scroll">
      <table className="qy-report__table" data-head={headTone ?? 'plain'}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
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
                      {cell}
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
                {cell === null ? null : cell}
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
                <span>{row.cells.find((cell) => cell.trim() !== '' && cell !== '-') ?? ''}</span>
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
                        <dd>{cell}</dd>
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
      </ul>
    </>
  );
}

export function ReportFooter({ footer }: { readonly footer: ReportSheetProps['footer'] }) {
  return (
    <footer className="qy-report__foot">
      <span>{footer.signature}</span>
      <span>
        {footer.line} • {footer.page}
      </span>
      <span>{footer.issue}</span>
    </footer>
  );
}

/** The whole sheet, in the order the PDF draws it. */
export function ReportSheet(props: ReportSheetProps) {
  return (
    <article className="qy-report" data-testid="report-sheet" data-zebra={props.zebra === false ? 'no' : 'yes'}>
      <ReportHeader {...props} />
      {props.actions === undefined ? null : <div className="qy-report__actions">{props.actions}</div>}
      <SummaryCards cards={props.cards} />
      {props.bar === undefined ? null : <PaceBar bar={props.bar} />}
      <ReportTable
        headTone={props.headTone}
        columns={props.columns}
        rows={props.rows}
        totals={props.totals}
        rowTestId={props.rowTestId}
        titleIndex={props.titleIndex}
      />
      {props.info === undefined ? null : <p className="qy-report__info">{props.info}</p>}
      <ReportFooter footer={props.footer} />
    </article>
  );
}
