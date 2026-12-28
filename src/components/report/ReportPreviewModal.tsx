/**
 * Live A4 Portrait RTL Report Preview Modal.
 * Renders the exact structured report document with Navy->Purple banner, adaptive Business/Personal
 * beneficiary card, 4 KPI cards, Budget review table, 4-bucket Debt Aging bar, Detailed Statement table,
 * real scannable inline SVG QR code, Signature & Business-only Stamp, and direct Save / WhatsApp actions.
 */

import { useMemo } from 'react';
import { Download, MessageCircle, X } from 'lucide-react';
import QRCode from 'qrcode';
import { formatIn, minor } from '../../domain/money';
import {
  formatArabicCount,
  formatReadableArabicPeriod,
  type UnifiedReportDocument,
} from './unifiedReportData';
import './unifiedExport.css';

interface Props {
  readonly doc: UnifiedReportDocument;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onDownloadPdf: () => void;
  /** What the save button will actually write. It is not always a PDF: the sheet's format choice decides. */
  readonly saveLabel?: string;
  readonly onShareWhatsapp: () => void;
}

function InlineQrSvg({ payload }: { readonly payload: string }) {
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

export function ReportPreviewModal({ doc, busy, onClose, onDownloadPdf, saveLabel, onShareWhatsapp }: Props) {
  const totalPages = doc.sections.length;
  const showStamp = doc.mode === 'business' && doc.options.showStamp;
  const showAuthBlock = doc.options.showQr || doc.options.showSignature || showStamp;
  const printFriendly = doc.options.printFriendly === true;
  const showTafqeet = doc.options.showTafqeet !== false;
  const showWatermark = doc.options.showWatermark === true;
  const customLogo = doc.mode === 'business' ? (doc.options.customLogoDataUrl ?? null) : null;
  const stampImg = showStamp ? (doc.options.stampDataUrl ?? null) : null;
  const signatureImg = doc.options.showSignature ? (doc.options.signatureDataUrl ?? null) : null;
  const footerNote = (doc.options.footerNote ?? '').trim();
  const showBalanceConfirmation = doc.options.showBalanceConfirmation === true;

  return (
    <div
      className="qy-prev-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="معاينة التقرير"
      data-testid="unified-report-preview"
    >
      <header className="qy-prev__bar">
        <div className="qy-prev__bar-title">
          <button
            type="button"
            className="qy-prev__bar-btn qy-prev__bar-btn--ghost"
            aria-label="إغلاق المعاينة"
            data-testid="preview-close-btn"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
            <span>إغلاق</span>
          </button>
          <strong>
            معاينة A4 · <bdi dir="ltr">{doc.reportNumber}</bdi>
          </strong>
        </div>

        <div className="qy-prev__bar-actions">
          <button
            type="button"
            className="qy-prev__bar-btn qy-prev__bar-btn--navy"
            disabled={busy}
            data-testid="preview-download-btn"
            onClick={onDownloadPdf}
          >
            <Download size={15} aria-hidden="true" />
            <span>{busy ? 'جارٍ الحفظ...' : (saveLabel ?? 'حفظ PDF')}</span>
          </button>
          <button
            type="button"
            className="qy-prev__bar-btn qy-prev__bar-btn--purple"
            disabled={busy}
            data-testid="preview-whatsapp-btn"
            onClick={onShareWhatsapp}
          >
            <MessageCircle size={15} aria-hidden="true" />
            <span>واتساب</span>
          </button>
        </div>
      </header>

      <div className="qy-prev__scroll">
        {doc.sections.map((section, sectionIdx) => {
          const agingTotal =
            section.agingSection !== null
              ? section.agingSection.segments.reduce((acc, s) => acc + Math.max(0, Number(s.totalMinor)), 0)
              : 0;
          const isLastSection = sectionIdx === doc.sections.length - 1;

          return (
            <article
              key={section.currency}
              className={`qy-a4${printFriendly ? ' qy-a4--print' : ''}`}
              data-testid={`preview-page-${section.currency}`}
            >
              {showWatermark && section.watermarkText ? (
                <div className="qy-a4__watermark" aria-hidden="true">
                  {section.watermarkText}
                </div>
              ) : null}

              {/* A. Calm Executive White Header */}
              <div className={`qy-a4__banner${printFriendly ? ' qy-a4__banner--print' : ''}`}>
                <div className="qy-a4__brand">
                  <div className="qy-a4__logo">
                    <img
                      src={customLogo ?? '/icons/icon-192.png'}
                      alt={doc.mode === 'business' ? doc.beneficiary.entityName : 'قيّد'}
                    />
                  </div>
                  <div>
                    <h2 className="qy-a4__brand-name">
                      {doc.mode === 'business' && doc.beneficiary.entityName !== ''
                        ? doc.beneficiary.entityName
                        : 'قيّد • Qayyed'}
                    </h2>
                    {doc.mode === 'business' ? (
                      <>
                        {doc.beneficiary.phone !== '' || doc.beneficiary.registry !== '' ? (
                          <p className="qy-a4__brand-meta">
                            {[
                              doc.beneficiary.phone !== '' ? doc.beneficiary.phone : '',
                              doc.beneficiary.registry !== '' ? `سجل: ${doc.beneficiary.registry}` : '',
                            ]
                              .filter((s) => s !== '')
                              .join(' · ')}
                          </p>
                        ) : null}
                        <p className="qy-a4__brand-sub">صادر عبر تطبيق قيّد للإدارة المالية</p>
                      </>
                    ) : (
                      <p className="qy-a4__brand-sub">تطبيق الإدارة المالية والمحاسبية</p>
                    )}
                  </div>
                </div>

                <div className="qy-a4__meta">
                  <span className="qy-a4__meta-row qy-a4__meta-id">
                    <span className="qy-a4__meta-lbl">رقم التقرير:</span>
                    <bdi dir="ltr">{doc.reportNumber}</bdi>
                  </span>
                  <span className="qy-a4__meta-row">
                    <span className="qy-a4__meta-lbl">تاريخ الإصدار:</span>
                    <span className="qy-a4__meta-val">{doc.issueDateArabic}</span>
                  </span>
                  <span className="qy-a4__meta-row">
                    <span className="qy-a4__meta-lbl">الفترة:</span>
                    <span className="qy-a4__meta-val">{formatReadableArabicPeriod(doc.periodArabic)}</span>
                  </span>
                  <span className="qy-a4__meta-row">
                    <span className="qy-a4__meta-lbl">العملة:</span>
                    <span className="qy-a4__meta-val">{section.currencyHeaderLabel}</span>
                  </span>
                  {doc.kind === 'statement' && section.watermarkText === 'مسدّد بالكامل' ? (
                    <span className="qy-a4__meta-status">مسدّد بالكامل</span>
                  ) : null}
                </div>
              </div>

              <div className="qy-a4__body">
                {/* B. Clean Executive Title Strip */}
                <div className="qy-a4__title-box">
                  <h3>{doc.title}</h3>
                  <p>{doc.subtitle}</p>
                </div>

                {/* C. Streamlined Beneficiary Metadata Strip */}
                <section className="qy-a4__ben" aria-label={doc.beneficiary.heading}>
                  <div className="qy-a4__ben-grid">
                    <div className="qy-a4__ben-col">
                      {doc.mode === 'business' ? (
                        <>
                          <div className="qy-a4__ben-row">
                            <span>الجهة / المحل</span>
                            <strong>{doc.beneficiary.entityName}</strong>
                          </div>
                          <div className="qy-a4__ben-row">
                            <span>المالك / المسؤول</span>
                            <strong>{doc.beneficiary.ownerName}</strong>
                          </div>
                          <div className="qy-a4__ben-row">
                            <span>النشاط</span>
                            <strong>{doc.beneficiary.activity}</strong>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="qy-a4__ben-row">
                            <span>المستخدم</span>
                            <strong>{doc.beneficiary.entityName}</strong>
                          </div>
                          {doc.beneficiary.phone !== '' ? (
                            <div className="qy-a4__ben-row">
                              <span>الهاتف</span>
                              <strong className="qy-uexp__num">
                                <bdi>{doc.beneficiary.phone}</bdi>
                              </strong>
                            </div>
                          ) : null}
                        </>
                      )}
                    </div>

                    <div className="qy-a4__ben-col">
                      <div className="qy-a4__ben-row">
                        <span>نوع الحساب</span>
                        <strong>{doc.beneficiary.accountTypeLabel}</strong>
                      </div>
                      {doc.beneficiary.statusLabel !== '' ? (
                        <div className="qy-a4__ben-row">
                          <span>الحالة</span>
                          <strong>{doc.beneficiary.statusLabel}</strong>
                        </div>
                      ) : null}
                      {doc.mode === 'business' && doc.beneficiary.phone !== '' ? (
                        <div className="qy-a4__ben-row">
                          <span>الهاتف</span>
                          <strong className="qy-uexp__num">
                            <bdi>{doc.beneficiary.phone}</bdi>
                          </strong>
                        </div>
                      ) : doc.mode === 'business' && doc.beneficiary.registry !== '' ? (
                        <div className="qy-a4__ben-row">
                          <span>السجل التجاري</span>
                          <strong>{doc.beneficiary.registry}</strong>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </section>

                {/* D. Executive / Debt Summary (4 Structured KPI Cells) */}
                <section className="qy-a4__block">
                  <h4 className="qy-a4__sec-head">
                    <span className="qy-a4__sec-bar" aria-hidden="true" />
                    <span>{section.kpisHeading}</span>
                  </h4>
                  <div className="qy-a4__kpis">
                    {section.kpis.map((kpi) => (
                      <div key={kpi.id} className="qy-a4__kpi">
                        <span className="qy-a4__kpi-label">{kpi.label}</span>
                        <strong
                          className={`qy-a4__kpi-val ${
                            kpi.sign === 'minus'
                              ? 'qy-a4__kpi-val--minus'
                              : kpi.sign === 'plus'
                                ? 'qy-a4__kpi-val--plus'
                                : ''
                          }`}
                        >
                          <bdi className="qy-uexp__num">{kpi.amountText}</bdi>
                        </strong>
                        <span className="qy-a4__kpi-unit">{kpi.currencyName}</span>
                        {kpi.badge !== undefined ? (
                          <span className="qy-a4__status-chip">{kpi.badge.label}</span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  {doc.kind !== 'statement' && doc.kind !== 'aging' ? (
                    <p className="qy-a4__kpi-note">الديون لا تدخل في هذا الرصيد.</p>
                  ) : null}
                  {section.debtCashText !== null ? (
                    <p className="qy-a4__kpi-note" data-testid="preview-debt-cash">
                      {section.debtCashText}
                    </p>
                  ) : null}

                  {/* Formal Arabic Tafqeet Strip */}
                  {showTafqeet && section.headlineTafqeet ? (
                    <div className="qy-a4__tafqeet" data-testid="preview-tafqeet">
                      <span>المبلغ كتابةً:</span>
                      <strong>{section.headlineTafqeet}</strong>
                    </div>
                  ) : null}
                </section>

                {/* D2. Expense Breakdown by Category (Comprehensive Report) */}
                {section.expenseBreakdown !== null && section.expenseBreakdown.length > 0 ? (
                  <section className="qy-a4__block">
                    <h4 className="qy-a4__sec-head">
                      <span className="qy-a4__sec-bar" aria-hidden="true" />
                      <span>توزيع المصروفات حسب التصنيف</span>
                    </h4>
                    <div className="qy-a4__table-wrap">
                      <table className="qy-a4__table">
                        <thead>
                          <tr>
                            <th>التصنيف</th>
                            <th>العمليات</th>
                            <th>الإجمالي ({section.currencyName})</th>
                            <th>النسبة</th>
                          </tr>
                        </thead>
                        <tbody>
                          {section.expenseBreakdown.map((cat) => (
                            <tr key={cat.category}>
                              <td className="qy-a4__td-strong">{cat.category}</td>
                              <td className="qy-a4__td-muted">{String(cat.count)}</td>
                              <td className="qy-a4__td-minus">
                                <bdi className="qy-uexp__num">{cat.amountText}</bdi>
                              </td>
                              <td>
                                <bdi className="qy-uexp__num">{cat.percentText}</bdi>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                ) : null}

                {/* E. Budgets & Spending Review Table */}
                {section.budgetSection !== null ? (
                  <section className="qy-a4__block">
                    <h4 className="qy-a4__sec-head">
                      <span className="qy-a4__sec-bar" aria-hidden="true" />
                      <span>
                        مراجعة الميزانيات وبنود الإنفاق
                        {section.budgetSection.budgetName ? ` — ${section.budgetSection.budgetName}` : ''}
                      </span>
                    </h4>
                    {section.budgetSection.rows.length === 0 ? (
                      <div className="qy-a4__empty">لا توجد بنود ميزانية مسجلة لهذه العملة حالياً.</div>
                    ) : (
                      <div className="qy-a4__table-wrap">
                        <table className="qy-a4__table">
                          <thead>
                            <tr>
                              <th>البند / الفئة</th>
                              <th>المخطط</th>
                              <th>المصروف فعلياً</th>
                              <th>المتبقي</th>
                              <th>النسبة</th>
                              <th>الحالة</th>
                            </tr>
                          </thead>
                          <tbody>
                            {section.budgetSection.rows.map((row) => (
                              <tr key={row.category}>
                                <td className="qy-a4__td-strong">{row.category}</td>
                                <td>
                                  <bdi className="qy-uexp__num">{row.budgetedText}</bdi>
                                </td>
                                <td>
                                  <bdi className="qy-uexp__num">{row.spentText}</bdi>
                                </td>
                                <td>
                                  <bdi className="qy-uexp__num">{row.remainingText}</bdi>
                                </td>
                                <td>
                                  <bdi className="qy-uexp__num">{row.percentText}</bdi>
                                </td>
                                <td>{row.statusLabel}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <td>المجموع الكلي</td>
                              <td>
                                <bdi className="qy-uexp__num">{section.budgetSection.totalBudgetedText}</bdi>
                              </td>
                              <td>
                                <bdi className="qy-uexp__num">{section.budgetSection.totalSpentText}</bdi>
                              </td>
                              <td>
                                <bdi className="qy-uexp__num">{section.budgetSection.totalRemainingText}</bdi>
                              </td>
                              <td>
                                <bdi className="qy-uexp__num">{section.budgetSection.totalPercentText}</bdi>
                              </td>
                              <td>{section.budgetSection.totalStatusLabel}</td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                  </section>
                ) : null}

                {/* E2. Per-Party Balances Summary Table (General Debt Statement) */}
                {section.partySummaries !== null ? (
                  <section className="qy-a4__block">
                    <h4 className="qy-a4__sec-head">
                      <span className="qy-a4__sec-bar" aria-hidden="true" />
                      <span>{section.partySummariesHeading ?? 'ملخص الأرصدة حسب الشخص'}</span>
                    </h4>
                    {section.partySummaries.length === 0 ? (
                      <div className="qy-a4__empty">لا توجد ديون مسجلة لهذه العملة حالياً.</div>
                    ) : (
                      <div className="qy-a4__table-wrap">
                        <table className="qy-a4__table">
                          <thead>
                            <tr>
                              <th>{doc.mode === 'business' ? 'العميل / المورد' : 'الشخص'}</th>
                              <th>إجمالي الديون</th>
                              <th>المدفوعات</th>
                              <th>الرصيد الصافي ({section.currencyName})</th>
                              <th>الحالة</th>
                            </tr>
                          </thead>
                          <tbody>
                            {section.partySummaries.map((p) => (
                              <tr key={p.partyId}>
                                <td className="qy-a4__td-strong">{p.partyName}</td>
                                <td>
                                  <bdi className="qy-uexp__num">{p.totalDebtsText}</bdi>
                                </td>
                                <td>
                                  <bdi className="qy-uexp__num">{p.totalPaidText}</bdi>
                                </td>
                                <td
                                  className={
                                    p.tone === 'ok'
                                      ? 'qy-a4__td-plus'
                                      : p.tone === 'danger'
                                        ? 'qy-a4__td-minus'
                                        : ''
                                  }
                                >
                                  <bdi className="qy-uexp__num">{p.netBalanceText}</bdi>
                                </td>
                                <td>{p.directionLabel}</td>
                              </tr>
                            ))}
                          </tbody>
                          {section.partySummariesTotal !== undefined &&
                          section.partySummariesTotal !== null ? (
                            <tfoot>
                              <tr>
                                <td>الإجمالي</td>
                                <td>
                                  <bdi className="qy-uexp__num">
                                    {section.partySummariesTotal.totalDebtsText}
                                  </bdi>
                                </td>
                                <td>
                                  <bdi className="qy-uexp__num">
                                    {section.partySummariesTotal.totalPaidText}
                                  </bdi>
                                </td>
                                <td
                                  className={
                                    section.partySummariesTotal.tone === 'ok'
                                      ? 'qy-a4__td-plus'
                                      : section.partySummariesTotal.tone === 'danger'
                                        ? 'qy-a4__td-minus'
                                        : ''
                                  }
                                >
                                  <bdi className="qy-uexp__num">
                                    {section.partySummariesTotal.netBalanceText}
                                  </bdi>
                                </td>
                                <td>{section.partySummariesTotal.directionLabel}</td>
                              </tr>
                            </tfoot>
                          ) : null}
                        </table>
                      </div>
                    )}
                  </section>
                ) : null}

                {/* F. Structured Monochrome Debt Aging Schedule Table */}
                {section.agingSection !== null ? (
                  <section className="qy-a4__block">
                    <h4 className="qy-a4__sec-head">
                      <span className="qy-a4__sec-bar" aria-hidden="true" />
                      <span>أعمار الديون المستحقة لك</span>
                    </h4>

                    <div className="qy-a4__table-wrap">
                      <table className="qy-a4__table">
                        <thead>
                          <tr>
                            <th>الفئة الزمنية</th>
                            <th>الحالة</th>
                            <th>المبلغ ({section.currencyName})</th>
                            <th>النسبة من الإجمالي</th>
                          </tr>
                        </thead>
                        <tbody>
                          {section.agingSection.segments.map((seg) => {
                            const val = Math.max(0, Number(seg.totalMinor));
                            const pct = agingTotal > 0 ? Math.round((val / agingTotal) * 100) : 0;
                            return (
                              <tr key={seg.id}>
                                <td className="qy-a4__td-strong">{seg.label}</td>
                                <td>{seg.tag}</td>
                                <td className={val > 0 ? 'qy-a4__td-strong' : 'qy-a4__td-muted'}>
                                  <bdi className="qy-uexp__num">{seg.totalText}</bdi>
                                </td>
                                <td>
                                  <div className="qy-a4__share-cell">
                                    <div className="qy-a4__share-track" aria-hidden="true">
                                      {pct > 0 ? (
                                        <div
                                          className="qy-a4__share-fill"
                                          style={{ width: `${String(Math.min(100, pct))}%` }}
                                        />
                                      ) : null}
                                    </div>
                                    <span className="qy-a4__share-pct">
                                      <bdi className="qy-uexp__num">{String(pct)}%</bdi>
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr>
                            <td>الإجمالي</td>
                            <td>—</td>
                            <td>
                              <bdi className="qy-uexp__num">
                                {formatIn(section.currency, minor(agingTotal))}
                              </bdi>
                            </td>
                            <td>
                              <bdi className="qy-uexp__num">{agingTotal > 0 ? '100%' : '0%'}</bdi>
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Quiet 2-Column Receivable / Payable Summary */}
                    <div className="qy-a4__aging-sum">
                      <div className="qy-a4__aging-sum-col">
                        <span className="qy-a4__aging-sum-lbl">ديون لك (مستحقات)</span>
                        <strong className="qy-a4__aging-sum-val qy-a4__td-plus">
                          <bdi className="qy-uexp__num">{section.agingSection.receivableTotalText}</bdi>{' '}
                          <span>{section.currencyName}</span>
                        </strong>
                        <span className="qy-a4__aging-sum-sub">
                          {formatArabicCount(
                            section.agingSection.receivableCount,
                            section.agingSection.receivableUnitLabel,
                          )}
                        </span>
                      </div>
                      <div className="qy-a4__aging-sum-col">
                        <span className="qy-a4__aging-sum-lbl">ديون عليك (التزامات)</span>
                        <strong className="qy-a4__aging-sum-val qy-a4__td-minus">
                          <bdi className="qy-uexp__num">{section.agingSection.payableTotalText}</bdi>{' '}
                          <span>{section.currencyName}</span>
                        </strong>
                        <span className="qy-a4__aging-sum-sub">
                          {formatArabicCount(
                            section.agingSection.payableCount,
                            section.agingSection.payableUnitLabel,
                          )}
                        </span>
                      </div>
                    </div>

                    {doc.kind === 'aging' && section.agingSection.partyRows.length > 0 ? (
                      <div className="qy-a4__table-wrap" style={{ marginTop: 10 }}>
                        <table className="qy-a4__table">
                          <thead>
                            <tr>
                              <th>الفئة الزمنية</th>
                              <th>الاسم</th>
                              <th>الهاتف</th>
                              <th>عدد الديون</th>
                              <th>المتبقي ({section.currencyName})</th>
                            </tr>
                          </thead>
                          <tbody>
                            {section.agingSection.partyRows.map((p, idx) => (
                              <tr key={`${p.partyName}-${String(idx)}`}>
                                <td>{p.bucketLabel}</td>
                                <td className="qy-a4__td-strong">{p.partyName}</td>
                                <td>
                                  <bdi className="qy-uexp__num">{p.phone}</bdi>
                                </td>
                                <td>{String(p.debtCount)}</td>
                                <td className="qy-a4__td-strong">
                                  <bdi className="qy-uexp__num">{p.remainingText}</bdi>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </section>
                ) : null}

                {/* G. Detailed Statement / Movements OR Daily Closing Table */}
                {section.closingRows !== null ? (
                  <section className="qy-a4__block">
                    <h4 className="qy-a4__sec-head">
                      <span className="qy-a4__sec-bar" aria-hidden="true" />
                      <span>سجل الجرد والإغلاق اليومي</span>
                    </h4>
                    {section.closingRows.length === 0 ? (
                      <div className="qy-a4__empty">لا توجد عمليات جرد مسجلة خلال الفترة المختارة.</div>
                    ) : (
                      <div className="qy-a4__table-wrap">
                        <table className="qy-a4__table">
                          <thead>
                            <tr>
                              <th>التاريخ</th>
                              <th>المتوقع</th>
                              <th>المعدود</th>
                              <th>الفرق</th>
                              <th>الحالة</th>
                              <th>ملاحظة</th>
                            </tr>
                          </thead>
                          <tbody>
                            {section.closingRows.map((row) => (
                              <tr key={row.dateIso}>
                                <td>
                                  <bdi className="qy-uexp__num">{row.dateIso}</bdi>
                                </td>
                                <td>
                                  <bdi className="qy-uexp__num">{row.expectedText}</bdi>
                                </td>
                                <td>
                                  <bdi className="qy-uexp__num">{row.countedText}</bdi>
                                </td>
                                <td>
                                  <bdi className="qy-uexp__num">{row.differenceText}</bdi>
                                </td>
                                <td>{row.statusLabel}</td>
                                <td className="qy-a4__td-desc">{row.note}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                ) : doc.kind === 'statement' || doc.kind === 'cashbook' || doc.kind === 'comprehensive' ? (
                  <section className="qy-a4__block">
                    <h4 className="qy-a4__sec-head">
                      <span className="qy-a4__sec-bar" aria-hidden="true" />
                      <span>{section.movementsHeading}</span>
                    </h4>
                    {section.movements.length === 0 ? (
                      <div className="qy-a4__empty">لا توجد حركات مسجلة خلال الفترة المختارة.</div>
                    ) : (
                      <div className="qy-a4__table-wrap">
                        <table className="qy-a4__table">
                          <thead>
                            <tr>
                              <th>التاريخ</th>
                              <th>رقم القيد</th>
                              <th>البيان / الوصف</th>
                              <th>الحساب / الفئة</th>
                              <th>المبلغ ({section.currencyName})</th>
                              <th>{section.balanceColumnHeader}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {section.movements.map((row, idx) => (
                              <tr key={`${row.refCode}-${String(idx)}`}>
                                <td>
                                  <bdi className="qy-uexp__num">{row.dateIso}</bdi>
                                </td>
                                <td className="qy-a4__td-muted">
                                  <bdi className="qy-uexp__num">{row.refCode}</bdi>
                                </td>
                                <td
                                  className={`qy-a4__td-desc ${row.cancelled ? 'qy-a4__td-cancelled' : ''}`}
                                >
                                  {row.description}
                                </td>
                                <td className="qy-a4__td-muted">{row.accountOrCategory}</td>
                                <td
                                  className={
                                    row.cancelled
                                      ? 'qy-a4__td-cancelled'
                                      : row.sign === 'plus'
                                        ? 'qy-a4__td-plus'
                                        : row.sign === 'minus'
                                          ? 'qy-a4__td-minus'
                                          : ''
                                  }
                                >
                                  <bdi className="qy-uexp__num">{row.amountText}</bdi>
                                </td>
                                <td className="qy-a4__td-strong">
                                  <bdi className="qy-uexp__num">{row.runningBalanceText}</bdi>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                ) : null}

                {/* G2. Scheduled Installments Table (Customer Statement) */}
                {section.installments !== undefined && section.installments.length > 0 ? (
                  <section className="qy-a4__block" data-testid="preview-installments">
                    <h4 className="qy-a4__sec-head">
                      <span className="qy-a4__sec-bar" aria-hidden="true" />
                      <span>جدول الأقساط المجدولة</span>
                    </h4>
                    <div className="qy-a4__table-wrap">
                      <table className="qy-a4__table">
                        <thead>
                          <tr>
                            <th>القسط</th>
                            <th>تاريخ الاستحقاق</th>
                            <th>المبلغ ({section.currencyName})</th>
                            <th>الحالة</th>
                          </tr>
                        </thead>
                        <tbody>
                          {section.installments.map((inst, idx) => (
                            <tr key={`${inst.dueDateIso}-${String(idx)}`}>
                              <td className="qy-a4__td-strong">{inst.label}</td>
                              <td>
                                <bdi className="qy-uexp__num">{inst.dueDateIso}</bdi>
                              </td>
                              <td className="qy-a4__td-strong">
                                <bdi className="qy-uexp__num">{inst.amountText}</bdi>
                              </td>
                              <td>{inst.statusLabel}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                ) : null}

                {/* G3. Payment Details / Custom Footer Note & Customer Balance Confirmation */}
                {isLastSection && (footerNote !== '' || showBalanceConfirmation) ? (
                  <section className="qy-a4__block">
                    {footerNote !== '' ? (
                      <div className="qy-a4__note-box" data-testid="preview-footer-note">
                        <strong>ملاحظات وتفاصيل السداد والتحويل:</strong>
                        <p>{footerNote}</p>
                      </div>
                    ) : null}

                    {showBalanceConfirmation ? (
                      <div className="qy-a4__confirm-box" data-testid="preview-balance-confirm">
                        <strong>إقرار مطابقة الرصيد:</strong>
                        <p>
                          أُقرّ بأنني اطّلعت على تفاصيل هذا الكشف وأوافق على صحة الرصيد الختامي المبيّن أعلاه ما
                          لم يُخطَر بخلاف ذلك خلال 7 أيام من تاريخ الإصدار.
                        </p>
                        <div className="qy-a4__confirm-lines">
                          <span>اسم العميل / المستلم: ________________________</span>
                          <span>التوقيع والتاريخ: ________________________</span>
                        </div>
                      </div>
                    ) : null}
                  </section>
                ) : null}

                {/* H. Footer Authentication Block (QR + Signature + Business-only Stamp) */}
                {showAuthBlock && isLastSection ? (
                  <footer className="qy-a4__auth">
                    {doc.options.showQr ? (
                      <div className="qy-a4__qr-wrap">
                        <div className="qy-a4__qr-box">
                          <InlineQrSvg payload={doc.qrPayload} />
                        </div>
                        <div className="qy-a4__qr-text">
                          <strong>التحقق من صحة التقرير</strong>
                          <span>عبر تطبيق قيّد</span>
                        </div>
                      </div>
                    ) : (
                      <div />
                    )}

                    <div className="qy-a4__sign-group">
                      {showStamp ? (
                        <div className="qy-a4__stamp">
                          {stampImg ? (
                            <img src={stampImg} alt="ختم المنشأة" className="qy-a4__stamp-img" />
                          ) : (
                            'ختم المنشأة'
                          )}
                        </div>
                      ) : null}
                      {doc.options.showSignature ? (
                        <div className="qy-a4__sig">
                          <strong>{doc.mode === 'personal' ? 'إعداد:' : 'توقيع المالك / المسؤول:'}</strong>
                          <span>{doc.beneficiary.ownerName}</span>
                          {signatureImg ? (
                            <img src={signatureImg} alt="التوقيع المعتمد" className="qy-a4__sig-img" />
                          ) : (
                            <span className="qy-a4__sig-line" aria-hidden="true" />
                          )}
                        </div>
                      ) : null}
                    </div>
                  </footer>
                ) : null}
              </div>

              <div className="qy-a4__footer-strip">
                صفحة {String(sectionIdx + 1)} من {String(totalPages)}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
