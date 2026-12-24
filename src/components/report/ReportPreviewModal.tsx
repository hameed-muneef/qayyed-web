/**
 * Live A4 Portrait RTL Report Preview Modal.
 * Renders the exact structured report document with Navy->Purple banner, adaptive Business/Personal
 * beneficiary card, 4 KPI cards, Budget review table, 4-bucket Debt Aging bar, Detailed Statement table,
 * real scannable inline SVG QR code, Signature & Business-only Stamp, and direct Save / WhatsApp actions.
 */

import { useMemo } from 'react';
import { Download, MessageCircle, Store, User, X } from 'lucide-react';
import QRCode from 'qrcode';
import type { UnifiedReportDocument } from './unifiedReportData';
import './unifiedExport.css';

interface Props {
  readonly doc: UnifiedReportDocument;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onDownloadPdf: () => void;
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

export function ReportPreviewModal({ doc, busy, onClose, onDownloadPdf, onShareWhatsapp }: Props) {
  const totalPages = doc.sections.length;
  const showStamp = doc.mode === 'business' && doc.options.showStamp;
  const showAuthBlock = doc.options.showQr || doc.options.showSignature || showStamp;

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
          <strong>معاينة A4 · {doc.reportNumber}</strong>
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
            <span>{busy ? 'جارٍ الحفظ...' : 'حفظ PDF'}</span>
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
        {doc.sections.map((section, sectionIdx) => (
          <article key={section.currency} className="qy-a4" data-testid={`preview-page-${section.currency}`}>
            {/* A. Navy -> Purple Gradient Header Banner */}
            <div className="qy-a4__banner">
              <div className="qy-a4__brand">
                <div className="qy-a4__logo">
                  <img src="/icons/icon-192.png" alt="قيّد" />
                </div>
                <div>
                  <h2 className="qy-a4__brand-name">قيّد • Qayyed</h2>
                  <p className="qy-a4__brand-sub">تطبيق الإدارة المالية والمحاسبية</p>
                </div>
              </div>

              <div className="qy-a4__meta">
                <span className="qy-a4__meta-id">رقم التقرير: {doc.reportNumber}</span>
                <span>تاريخ الإصدار: {doc.issueDateArabic}</span>
                <span>الفترة: {doc.periodArabic}</span>
                <span>العملة الرئيسية: {section.currencyHeaderLabel}</span>
              </div>
            </div>

            <div className="qy-a4__body">
              {/* B. Adaptive Beneficiary / Organization Card */}
              <section className="qy-a4__ben">
                <div className="qy-a4__ben-head">{doc.beneficiary.heading}</div>
                <div className="qy-a4__ben-grid">
                  <div className="qy-a4__ben-col">
                    <span className="qy-a4__ben-ico" aria-hidden="true">
                      {doc.mode === 'business' ? <Store size={16} /> : <User size={16} />}
                    </span>
                    <div>
                      {doc.mode === 'business' ? (
                        <>
                          <div>
                            الجهة / المحل: <strong>{doc.beneficiary.entityName}</strong>
                          </div>
                          <div>
                            المالك / المسؤول: <strong>{doc.beneficiary.ownerName}</strong>
                          </div>
                          <div>نوع النشاط: {doc.beneficiary.activity}</div>
                        </>
                      ) : (
                        <>
                          <div>
                            اسم المستخدم: <strong>{doc.beneficiary.entityName}</strong>
                          </div>
                          {doc.beneficiary.phone !== '' ? (
                            <div>
                              الهاتف: <bdi className="qy-uexp__num">{doc.beneficiary.phone}</bdi>
                            </div>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="qy-a4__ben-col">
                    <span className="qy-a4__ben-ico" aria-hidden="true">
                      <User size={16} />
                    </span>
                    <div>
                      <div>
                        نوع الحساب: <strong>{doc.beneficiary.accountTypeLabel}</strong>
                      </div>
                      <div>الحالة: {doc.beneficiary.statusLabel}</div>
                      {doc.mode === 'business' && doc.beneficiary.phone !== '' ? (
                        <div>
                          الهاتف: <bdi className="qy-uexp__num">{doc.beneficiary.phone}</bdi>
                        </div>
                      ) : doc.mode === 'business' && doc.beneficiary.registry !== '' ? (
                        <div>السجل التجاري: {doc.beneficiary.registry}</div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </section>

              {/* C. Centered Report Title Frame */}
              <div className="qy-a4__title-box">
                <h3>{doc.title}</h3>
                <p>{doc.subtitle}</p>
              </div>

              {/* D. Executive Financial Summary (4 KPI Cards) */}
              <section>
                <h4 className="qy-a4__sec-head">
                  <span className="qy-a4__sec-dot" aria-hidden="true" />
                  <span>الملخص المالي التنفيذي</span>
                </h4>
                <div className="qy-a4__kpis">
                  {section.kpis.map((kpi) => (
                    <div key={kpi.id} className="qy-a4__kpi">
                      <span className="qy-a4__kpi-label">{kpi.label}</span>
                      <strong
                        className={`qy-a4__kpi-val ${
                          kpi.id === 'expense'
                            ? 'qy-a4__kpi-val--minus'
                            : kpi.sign === 'plus'
                              ? 'qy-a4__kpi-val--plus'
                              : ''
                        }`}
                      >
                        <bdi className="qy-uexp__num">{kpi.amountText}</bdi> {kpi.currencyName}
                      </strong>
                      {kpi.badge !== undefined ? (
                        <span className={`qy-a4__status-chip qy-a4__status-chip--${kpi.badge.tone}`}>
                          <span className={`qy-a4__dot qy-a4__dot--${kpi.badge.tone}`} aria-hidden="true" />
                          <span>{kpi.badge.label}</span>
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
              </section>

              {/* E. Budgets & Spending Review Table */}
              {section.budgetSection !== null ? (
                <section>
                  <h4 className="qy-a4__sec-head">
                    <span className="qy-a4__sec-dot" aria-hidden="true" />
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
                              <td>{row.category}</td>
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
                              <td>
                                <span className="qy-a4__status-cell">
                                  <span
                                    className={`qy-a4__dot qy-a4__dot--${row.statusTone}`}
                                    aria-hidden="true"
                                  />
                                  <span>{row.statusLabel}</span>
                                </span>
                              </td>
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

              {/* F. Debt Aging 4-Bucket Bar */}
              {section.agingSection !== null ? (
                <section>
                  <h4 className="qy-a4__sec-head">
                    <span className="qy-a4__sec-dot" aria-hidden="true" />
                    <span>تحليل أعمار الديون والذمم المستحقة</span>
                  </h4>
                  <div className="qy-a4__aging-bar">
                    {section.agingSection.segments.map((seg) => (
                      <div key={seg.id} className={`qy-a4__aging-seg qy-a4__aging-seg--${seg.tone}`}>
                        {seg.label} ({seg.tag}): <bdi className="qy-uexp__num">{seg.totalText}</bdi>
                      </div>
                    ))}
                  </div>
                  <div className="qy-a4__aging-sum">
                    <span>
                      إجمالي ديون لك (مستحقات):{' '}
                      <bdi className="qy-uexp__num">{section.agingSection.receivableTotalText}</bdi>{' '}
                      {section.currencyName} ({String(section.agingSection.receivableCount)}{' '}
                      {section.agingSection.receivableUnitLabel})
                    </span>
                    <span>
                      إجمالي ديون عليك (التزامات):{' '}
                      <bdi className="qy-uexp__num">{section.agingSection.payableTotalText}</bdi>{' '}
                      {section.currencyName} ({String(section.agingSection.payableCount)}{' '}
                      {section.agingSection.payableUnitLabel})
                    </span>
                  </div>

                  {doc.kind === 'aging' && section.agingSection.partyRows.length > 0 ? (
                    <div className="qy-a4__table-wrap" style={{ marginTop: 8 }}>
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
                              <td>
                                <span className="qy-a4__status-cell">
                                  <span className={`qy-a4__dot qy-a4__dot--${p.tone}`} aria-hidden="true" />
                                  <span>{p.bucketLabel}</span>
                                </span>
                              </td>
                              <td>{p.partyName}</td>
                              <td>
                                <bdi className="qy-uexp__num">{p.phone}</bdi>
                              </td>
                              <td>{String(p.debtCount)}</td>
                              <td>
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
                <section>
                  <h4 className="qy-a4__sec-head">
                    <span className="qy-a4__sec-dot" aria-hidden="true" />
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
                              <td>
                                <span className="qy-a4__status-cell">
                                  <span
                                    className={`qy-a4__dot qy-a4__dot--${row.statusTone}`}
                                    aria-hidden="true"
                                  />
                                  <span>{row.statusLabel}</span>
                                </span>
                              </td>
                              <td className="qy-a4__td-desc">{row.note}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              ) : doc.kind === 'statement' || doc.kind === 'cashbook' || doc.kind === 'comprehensive' ? (
                <section>
                  <h4 className="qy-a4__sec-head">
                    <span className="qy-a4__sec-dot" aria-hidden="true" />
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
                            <th>الرصيد التراكمي</th>
                          </tr>
                        </thead>
                        <tbody>
                          {section.movements.map((row, idx) => (
                            <tr key={`${row.refCode}-${String(idx)}`}>
                              <td>
                                <bdi className="qy-uexp__num">{row.dateIso}</bdi>
                              </td>
                              <td>
                                <bdi className="qy-uexp__num">{row.refCode}</bdi>
                              </td>
                              <td className={`qy-a4__td-desc ${row.cancelled ? 'qy-a4__td-cancelled' : ''}`}>
                                {row.description}
                              </td>
                              <td>{row.accountOrCategory}</td>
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
                              <td>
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

              {/* H. Footer Authentication Block (QR + Signature + Business-only Stamp) */}
              {showAuthBlock && sectionIdx === doc.sections.length - 1 ? (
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
                    {showStamp ? <div className="qy-a4__stamp">ختم المنشأة</div> : null}
                    {doc.options.showSignature ? (
                      <div className="qy-a4__sig">
                        <strong>توقيع المالك / المسؤول:</strong>
                        <span>{doc.beneficiary.ownerName}</span>
                        <span className="qy-a4__sig-line" aria-hidden="true" />
                      </div>
                    ) : null}
                  </div>
                </footer>
              ) : null}
            </div>

            <div className="qy-a4__footer-strip">
              تم التصدير تلقائياً عبر تطبيق قيّد (Qayyed) - بدون إنترنت - مشفّر وآمن • صفحة{' '}
              {String(sectionIdx + 1)} من {String(totalPages)}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
