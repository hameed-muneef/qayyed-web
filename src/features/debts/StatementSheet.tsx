import { useMemo } from 'react';
import QRCode from 'qrcode';
import { Store, User } from 'lucide-react';
import { brandingStore, brandingSubtitle } from '../settings/branding';
import { prefsStore } from '../settings/store';
import '../../components/report/unifiedExport.css';
import './statementSheet.css';

/**
 * The statement, drawn the way the app's reports are drawn.
 *
 * This is the sheet the merchant hands a customer: the purple banner with the shop's mark and the statement's
 * own number, the customer's card, the three figures the customer came for, the movements, and the arithmetic
 * that carries the opening balance to the closing one. It wears the same colours, the same cards and the same
 * section heads as the report the app prints, so a statement and a report read as one product.
 *
 * What it does not carry is the shop's business: no aging bands, no shop-wide totals. Those belong to the
 * merchant's own report, not to a paper a customer takes home.
 */

export type SheetTone = 'ok' | 'due' | 'info' | 'grey' | 'teal' | 'warn' | 'near';

export interface StatementCard {
  readonly label: string;
  /** The figure alone: the currency's whole name is drawn beside it, smaller. */
  readonly value: string;
  readonly unit: string;
  readonly chip?: { readonly text: string; readonly tone: SheetTone };
}

export interface StatementRow {
  readonly cells: readonly string[];
  /** The state word's dot, when the row has a state worth colouring. */
  readonly tone?: SheetTone;
  /** A line rather than an entry: an opening balance is not a movement, so it wears no state. */
  readonly note?: boolean;
  /** A cancelled entry is drawn through the cells the cancellation reached. */
  readonly struck?: boolean;
  /** Which cells the strike crosses. */
  readonly strikeColumns?: readonly number[];
}

export interface StatementSheetProps {
  /** The book the statement is issued by: it sits in the card under the banner, the way the reference sets it.
   * A book with no name has no shop here: a section label is not a shop, and this paper goes to a customer. */
  readonly shop: string | null;
  readonly shopLine: string | null;
  readonly shopLabel: string;
  readonly registryLabel: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly referenceLabel: string;
  readonly reference: string;
  readonly issuedLabel: string;
  readonly issued: string;
  readonly periodLabel: string;
  readonly period: string;
  readonly currencyLabel: string;
  readonly currency: string;
  readonly customerHeading: string;
  readonly customerLabel: string;
  readonly customer: string;
  readonly phoneLabel: string;
  readonly phone: string | null;
  readonly summaryHeading: string;
  readonly movementsHeading: string;
  readonly cards: readonly StatementCard[];
  readonly columns: readonly string[];
  readonly columnUnits?: readonly (string | null | undefined)[];
  readonly rows: readonly StatementRow[];
  readonly totals: {
    readonly label: string;
    readonly cells: readonly string[];
    readonly chip?: { readonly text: string; readonly tone: SheetTone };
  };
  readonly info: {
    readonly title: string;
    readonly items: readonly { readonly label: string; readonly value: string }[];
  };
  readonly audit?: readonly { readonly label: string; readonly value: string }[];
  readonly auditTitle?: string;
  readonly qr: { readonly payload: string };
  readonly footer: { readonly line: string; readonly page: string };
  /** Opening a row's entry: the statement is where the merchant finds the line to cancel. */
  readonly onOpenRow?: (index: number) => void;
  readonly rowTestId?: string;
}

/** The reference's chip palette has four tones; the sheet's tones fold onto them. */
function chipClass(tone: SheetTone): string {
  if (tone === 'due') return 'qy-a4__status-chip--danger';
  if (tone === 'warn' || tone === 'near') return 'qy-a4__status-chip--warn';
  return 'qy-a4__status-chip--ok';
}

function dotClass(tone: SheetTone): string {
  if (tone === 'due') return 'qy-a4__dot--danger';
  if (tone === 'warn' || tone === 'near') return 'qy-a4__dot--warn';
  return 'qy-a4__dot--ok';
}

function InlineQr({ payload }: { readonly payload: string }) {
  const { size, cells } = useMemo(() => {
    try {
      const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
      const modules = qr.modules;
      const list: { readonly x: number; readonly y: number }[] = [];
      for (let r = 0; r < modules.size; r += 1) {
        for (let c = 0; c < modules.size; c += 1) {
          if (modules.get(r, c) === 1) list.push({ x: c, y: r });
        }
      }
      return { size: modules.size, cells: list };
    } catch {
      return { size: 0, cells: [] };
    }
  }, [payload]);

  if (size === 0) return null;
  const quiet = 2;
  const total = size + quiet * 2;
  return (
    <svg viewBox={`0 0 ${String(total)} ${String(total)}`} role="img" aria-label="رمز التحقق QR">
      <rect width={total} height={total} fill="#ffffff" />
      {cells.map((cell, idx) => (
        <rect key={idx} x={cell.x + quiet} y={cell.y + quiet} width={1} height={1} fill="#0f172a" />
      ))}
    </svg>
  );
}

/** The state word as the reference draws it: a dot and a word, in the tone's own ink. */
function StateChip({ text, tone }: { readonly text: string; readonly tone: SheetTone }) {
  if (text.trim() === '') return null;
  return (
    <span className={`qy-a4__status-chip ${chipClass(tone)}`}>
      <span className={`qy-a4__dot ${dotClass(tone)}`} aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}

export function StatementSheet(props: StatementSheetProps) {
  const isBusiness = prefsStore.get().mode === 'business';
  const branding = isBusiness ? brandingStore.get() : null;
  const contactLine = branding === null ? null : brandingSubtitle(branding);
  const state = props.totals.chip ?? null;

  return (
    <article className="qy-a4 qy-stmt-a4" dir="rtl" data-testid="statement-sheet">
      {/* A. The banner: the mark and the shop on one side, the statement's own identity on the other. */}
      <div className="qy-a4__banner">
        <div className="qy-a4__brand">
          <div className="qy-a4__logo">
            <img src="/icons/icon-192.png" alt="" />
          </div>
          <div>
            <h2 className="qy-a4__brand-name">قيّد • Qayyed</h2>
            <p className="qy-a4__brand-sub">تطبيق الإدارة المالية والمحاسبية</p>
          </div>
        </div>

        <div className="qy-a4__meta">
          <span className="qy-a4__meta-id">
            {props.referenceLabel}: <bdi className="qy-uexp__num">{props.reference}</bdi>
          </span>
          <span>
            {props.issuedLabel}: <bdi className="qy-uexp__num">{props.issued}</bdi>
          </span>
          <span>
            {props.periodLabel}: <bdi className="qy-uexp__num">{props.period}</bdi>
          </span>
          <span>
            {props.currencyLabel}: {props.currency}
          </span>
        </div>
      </div>

      <div className="qy-a4__body">
        {/* B. The customer the sheet is addressed to. */}
        <section className="qy-a4__ben">
          <div className="qy-a4__ben-head">{props.customerHeading}</div>
          <div className="qy-a4__ben-grid">
            {props.shop === null ? null : (
              <div className="qy-a4__ben-col">
                <span className="qy-a4__ben-ico" aria-hidden="true">
                  <Store size={16} />
                </span>
                <div>
                  <div>
                    {props.shopLabel}: <strong>{props.shop}</strong>
                  </div>
                  {props.shopLine === null || props.shopLine.trim() === '' ? null : (
                    <div>
                      {props.registryLabel}: {props.shopLine}
                    </div>
                  )}
                  {contactLine === null ? null : <div>{contactLine}</div>}
                </div>
              </div>
            )}

            <div className="qy-a4__ben-col">
              <span className="qy-a4__ben-ico" aria-hidden="true">
                <User size={16} />
              </span>
              <div>
                <div>
                  {props.customerLabel}: <strong>{props.customer}</strong>
                </div>
                {props.phone === null || props.phone.trim() === '' ? null : (
                  <div>
                    {props.phoneLabel}: <bdi className="qy-uexp__num">{props.phone}</bdi>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* C. What the document is, stated once and centred. */}
        <div className="qy-a4__title-box">
          <h3>{props.title}</h3>
          {props.subtitle === null ? null : <p>{props.subtitle}</p>}
        </div>

        {/* D. The three figures the customer came for. */}
        <section>
          <h4 className="qy-a4__sec-head">
            <span className="qy-a4__sec-dot" aria-hidden="true" />
            <span>{props.summaryHeading}</span>
          </h4>
          <div className="qy-a4__kpis qy-stmt-a4__kpis">
            {props.cards.map((card) => (
              <div key={card.label} className="qy-a4__kpi">
                <span className="qy-a4__kpi-label">{card.label}</span>
                <strong className="qy-a4__kpi-val">
                  <bdi className="qy-uexp__num">{card.value}</bdi>
                </strong>
                {/* The figure keeps one line; the currency's whole name sits under it, small, as the reference sets it. */}
                <span className="qy-stmt-a4__unit">{card.unit}</span>
                {card.chip === undefined ? null : <StateChip text={card.chip.text} tone={card.chip.tone} />}
              </div>
            ))}
          </div>
        </section>

        {/* E. The movements, in the order a merchant reads them. */}
        <section>
          <h4 className="qy-a4__sec-head">
            <span className="qy-a4__sec-dot" aria-hidden="true" />
            <span>{props.movementsHeading}</span>
          </h4>
          <div className="qy-a4__table-wrap">
            <table className="qy-a4__table qy-stmt-a4__table">
              <thead>
                <tr>
                  {props.columns.map((column, index) => {
                    const unit = props.columnUnits?.[index] ?? null;
                    return (
                      <th key={column} scope="col">
                        {column}
                        {unit === null || unit === undefined ? null : (
                          <span className="qy-stmt-a4__unit">{unit}</span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {props.rows.map((row, rowIndex) => (
                  <tr
                    key={rowIndex}
                    data-testid={props.rowTestId ?? 'statement-row'}
                    data-struck={row.struck === true ? 'yes' : undefined}
                    className={row.note === true ? 'qy-stmt-a4__opening' : undefined}
                  >
                    {row.cells.map((cell, cellIndex) => {
                      const struck = row.struck === true && (row.strikeColumns ?? []).includes(cellIndex);
                      const isState = cellIndex === row.cells.length - 1;
                      const isDescription = cellIndex === 1;
                      return (
                        <td
                          key={cellIndex}
                          className={[
                            struck ? 'qy-a4__td-cancelled' : '',
                            isDescription ? 'qy-a4__td-desc' : '',
                            isState ? 'qy-stmt-a4__state' : '',
                          ]
                            .filter((name) => name !== '')
                            .join(' ')}
                        >
                          {isDescription && row.note !== true && props.onOpenRow !== undefined ? (
                            <button
                              type="button"
                              className="qy-stmt-a4__open"
                              onClick={() => props.onOpenRow?.(rowIndex)}
                            >
                              {cell}
                            </button>
                          ) : isState && row.tone !== undefined && !row.note ? (
                            <span className="qy-a4__status-cell">
                              <span className={`qy-a4__dot ${dotClass(row.tone)}`} aria-hidden="true" />
                              <span>{cell}</span>
                            </span>
                          ) : (
                            <bdi className="qy-uexp__num">{cell}</bdi>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>{props.totals.label}</td>
                  {props.totals.cells.map((cell, index) => (
                    <td key={index}>
                      <bdi className="qy-uexp__num">{cell}</bdi>
                    </td>
                  ))}
                  <td className="qy-stmt-a4__state">
                    {state === null ? null : <StateChip text={state.text} tone={state.tone} />}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* F. The arithmetic behind the closing figure, so the customer can check it. */}
        <section>
          <h4 className="qy-a4__sec-head">
            <span className="qy-a4__sec-dot" aria-hidden="true" />
            <span>{props.info.title}</span>
          </h4>
          <div className="qy-a4__table-wrap">
            <table className="qy-a4__table qy-stmt-a4__info">
              <tbody>
                {props.info.items.map((item) => (
                  <tr key={item.label}>
                    <td>{item.label}</td>
                    <td>
                      <bdi className="qy-uexp__num">{item.value}</bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* G. What was cancelled: context, never money. */}
        {props.audit === undefined || props.audit.length === 0 ? null : (
          <section data-testid="report-audit">
            <h4 className="qy-a4__sec-head">
              <span className="qy-a4__sec-dot" aria-hidden="true" />
              <span>{props.auditTitle ?? ''}</span>
            </h4>
            <div className="qy-a4__table-wrap">
              <table className="qy-a4__table qy-stmt-a4__info">
                <tbody>
                  {props.audit.map((item) => (
                    <tr key={item.label}>
                      <td>{item.label}</td>
                      <td>
                        <bdi className="qy-uexp__num">{item.value}</bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* H. The code a customer (or the shop) can scan back to the statement. */}
        <footer className="qy-a4__auth">
          <div className="qy-a4__qr-wrap">
            <div className="qy-a4__qr-box" data-testid="report-qr">
              <InlineQr payload={props.qr.payload} />
            </div>
            <div className="qy-a4__qr-text">
              <strong>التحقق من صحة الكشف</strong>
              <span>عبر تطبيق قيّد</span>
            </div>
          </div>
        </footer>
      </div>

      <div className="qy-a4__footer-strip">
        {props.footer.line} • {props.footer.page}
      </div>
    </article>
  );
}
