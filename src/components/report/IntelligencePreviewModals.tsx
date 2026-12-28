/**
 * Live Offline A4 Portrait RTL Preview Modals for:
 *  1. Debts & Aging Intelligence PDF (`DebtsIntelligencePreviewModal`)
 *  2. Cashbox Closure Intelligence PDF (`ClosureIntelligencePreviewModal`)
 *
 * Uses pure inline SVG charts + QR code — zero external network requests.
 */

import { useEffect, useState } from 'react';
import { Download, MessageCircle, X } from 'lucide-react';
import QRCode from 'qrcode';
import type {
  ClosureComparisonMetric,
  ClosureIntelligenceDocument,
  LiquidityChannelSlice,
} from './closureIntelligenceData';
import type { DebtsIntelligenceDocument, DebtsMonthlyFlowRow } from './debtsIntelligenceData';

function agingBandColorHex(id: 'd0' | 'd30' | 'd60' | 'd90'): string {
  switch (id) {
    case 'd0':
      return '#C4B5FD';
    case 'd30':
      return '#8B5CF6';
    case 'd60':
      return '#6D28D9';
    case 'd90':
      return '#1E3A5F';
  }
}

function useQrDataUrl(enabled: boolean, payload: string): string {
  const [dataUrl, setDataUrl] = useState('');
  useEffect(() => {
    let alive = true;
    if (!enabled) {
      setDataUrl('');
      return;
    }
    void QRCode.toDataURL(payload, {
      width: 132,
      margin: 1,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((res) => {
        if (alive) setDataUrl(res);
      })
      .catch(() => {
        if (alive) setDataUrl('');
      });
    return () => {
      alive = false;
    };
  }, [enabled, payload]);
  return dataUrl;
}

function DebtsMonthlySvgChart({ rows }: { readonly rows: readonly DebtsMonthlyFlowRow[] }) {
  const W = 520;
  const H = 138;
  const padL = 22;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;
  const maxVal = Math.max(
    1,
    ...rows.map((m) => Math.max(Number(m.newDebtsMinor), Number(m.collectionsMinor))),
  );
  const slotW = chartW / Math.max(1, rows.length);
  const barW = Math.min(20, Math.max(10, slotW * 0.25));

  return (
    <svg
      viewBox={`0 0 ${String(W)} ${String(H)}`}
      className="qy-exec__svg"
      role="img"
      aria-label="مقارنة الديون الجديدة والتحصيل"
    >
      {[0, 0.5, 1].map((ratio) => {
        const y = padT + chartH * (1 - ratio);
        return <line key={ratio} x1={padL} y1={y} x2={W - padR} y2={y} stroke="#E2E8F0" strokeWidth="1" />;
      })}
      {rows.map((m, idx) => {
        const cx = padL + slotW * idx + slotW / 2;
        const hDebt = (Number(m.newDebtsMinor) / maxVal) * chartH;
        const hColl = (Number(m.collectionsMinor) / maxVal) * chartH;
        return (
          <g key={m.monthKey}>
            <rect
              x={cx - barW - 2}
              y={padT + chartH - hDebt}
              width={barW}
              height={Math.max(0, hDebt)}
              rx="3"
              fill="#1E3A5F"
            />
            <rect
              x={cx + 2}
              y={padT + chartH - hColl}
              width={barW}
              height={Math.max(0, hColl)}
              rx="3"
              fill="#6D28D9"
            />
            <text x={cx} y={H - 7} textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">
              {m.shortLabel}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function ClosureComparisonSvgChart({ cmp }: { readonly cmp: ClosureComparisonMetric }) {
  const W = 250;
  const H = 132;
  const padX = 24;
  const padT = 14;
  const padB = 34;
  const chartW = W - padX * 2;
  const chartH = H - padT - padB;
  const maxVal = Math.max(
    1,
    Number(cmp.currentSalesMinor),
    Number(cmp.avgSalesMinor),
    Number(cmp.currentExpenseMinor),
    Number(cmp.avgExpenseMinor),
  );
  const groups = [
    {
      label: 'المبيعات',
      cur: Number(cmp.currentSalesMinor),
      avg: Number(cmp.avgSalesMinor),
      delta: cmp.salesDeltaText,
    },
    {
      label: 'المصروفات',
      cur: Number(cmp.currentExpenseMinor),
      avg: Number(cmp.avgExpenseMinor),
      delta: cmp.expenseDeltaText,
    },
  ];
  const slotW = chartW / 2;
  const barW = 20;

  return (
    <svg
      viewBox={`0 0 ${String(W)} ${String(H)}`}
      className="qy-exec__svg"
      role="img"
      aria-label="مقارنة بمتوسط الإغلاقات السابقة"
    >
      {[0, 0.5, 1].map((ratio) => {
        const y = padT + chartH * (1 - ratio);
        return <line key={ratio} x1={padX} y1={y} x2={W - padX} y2={y} stroke="#E2E8F0" strokeWidth="1" />;
      })}
      {groups.map((grp, idx) => {
        const cx = padX + slotW * idx + slotW / 2;
        const hCur = (grp.cur / maxVal) * chartH;
        const hAvg = (grp.avg / maxVal) * chartH;
        return (
          <g key={grp.label}>
            <rect
              x={cx - barW - 2.5}
              y={padT + chartH - hCur}
              width={barW}
              height={Math.max(0, hCur)}
              rx="3"
              fill="#1E3A5F"
            />
            <rect
              x={cx + 2.5}
              y={padT + chartH - hAvg}
              width={barW}
              height={Math.max(0, hAvg)}
              rx="3"
              fill="#6D28D9"
            />
            <text x={cx} y={H - 18} textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">
              {grp.label}
            </text>
            <text x={cx} y={H - 4} textAnchor="middle" fontSize="10" fontWeight="800" fill="#6D28D9">
              {grp.delta}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function LiquidityDonutSvg({ channels }: { readonly channels: readonly LiquidityChannelSlice[] }) {
  const r = 32;
  const circ = 2 * Math.PI * r;
  let acc = 0;

  return (
    <svg viewBox="0 0 86 86" className="qy-intel__donut-svg" role="img" aria-label="توزيع السيولة">
      <circle cx="43" cy="43" r={r} fill="none" stroke="#E2E8F0" strokeWidth="12" />
      {channels.map((ch) => {
        if (ch.percent <= 0) return null;
        const dash = (ch.percent / 100) * circ;
        const offset = -acc;
        acc += dash;
        return (
          <circle
            key={ch.id}
            cx="43"
            cy="43"
            r={r}
            fill="none"
            stroke={ch.colorHex}
            strokeWidth="12"
            strokeDasharray={`${String(dash)} ${String(circ)}`}
            strokeDashoffset={offset}
            transform="rotate(-90 43 43)"
          />
        );
      })}
    </svg>
  );
}

/* ============================================================================================
 * 1. DEBTS INTELLIGENCE PREVIEW MODAL
 * ============================================================================================ */

export function DebtsIntelligencePreviewModal({
  doc,
  busy,
  onClose,
  onDownloadPdf,
  onShareWhatsapp,
}: {
  readonly doc: DebtsIntelligenceDocument;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onDownloadPdf: () => void;
  readonly onShareWhatsapp: () => void;
}) {
  const qrDataUrl = useQrDataUrl(doc.showQr, doc.qrPayload);

  return (
    <div
      className="qy-uexp qy-prev-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="معاينة تقرير الديون التحليلي"
      data-testid="debts-intelligence-preview-modal"
    >
      <div className="qy-prev__bar">
        <div className="qy-prev__bar-title">
          <button
            type="button"
            className="qy-prev__bar-btn qy-prev__bar-btn--ghost"
            data-testid="preview-close-btn"
            onClick={onClose}
            aria-label="إغلاق المعاينة"
          >
            <X size={16} aria-hidden="true" />
            <span>إغلاق</span>
          </button>
          <strong>معاينة تحليل الديون • {doc.reportNumber}</strong>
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
            <span>حفظ PDF</span>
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
      </div>

      <div className="qy-prev__scroll">
        {doc.sections.map((section, idx) => (
          <article key={section.currency} className="qy-a4" dir="rtl">
            <header className="qy-a4__banner">
              <div className="qy-a4__brand">
                <div className="qy-a4__logo">
                  <img src="/icons/icon-192.png" alt="قيّد" />
                </div>
                <div>
                  <h1 className="qy-a4__brand-name">قيّد • Qayyed</h1>
                  <p className="qy-a4__brand-sub">{doc.title}</p>
                  <p className="qy-a4__brand-sub">{doc.entityName}</p>
                </div>
              </div>
              <div className="qy-a4__meta">
                <div>
                  <strong>رقم التقرير:</strong> <bdi dir="ltr">{doc.reportNumber}</bdi>
                </div>
                <div>
                  <strong>تاريخ الإصدار:</strong> {doc.issueDateArabic}
                </div>
                <div>
                  <strong>فترة المقارنة:</strong> {doc.comparisonLabel}
                </div>
                <div>
                  <strong>العملة:</strong> {section.currencyHeaderLabel}
                </div>
              </div>
            </header>

            <div className="qy-a4__content">
              {/* 4 KPI Cards */}
              <section className="qy-a4__section">
                <h2 className="qy-a4__section-title">
                  <span className="qy-a4__dot qy-a4__dot--purple" aria-hidden="true" />
                  <span>الملخص التنفيذي للديون</span>
                </h2>
                <div className="qy-a4__kpis">
                  {section.kpis.map((kpi) => (
                    <div key={kpi.id} className="qy-a4__kpi">
                      <span className="qy-a4__kpi-label">{kpi.label}</span>
                      <strong className="qy-a4__kpi-val qy-exec__kpi-navy">
                        <bdi dir="ltr">{kpi.valueText}</bdi>{' '}
                        {kpi.id === 'collectionRate' ? null : (
                          <span className="qy-a4__kpi-cur">{kpi.subText}</span>
                        )}
                      </strong>
                      <span className={`qy-exec__delta qy-exec__delta--${kpi.badge.tone}`}>
                        <span className={`qy-a4__dot qy-a4__dot--${kpi.badge.tone}`} aria-hidden="true" />
                        <span>
                          {kpi.badge.arrow === 'up' ? '▲ ' : kpi.badge.arrow === 'down' ? '▼ ' : ''}
                          {kpi.badge.text}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Monthly New Debts vs Actual Collections */}
              <section className="qy-a4__section">
                <h2 className="qy-a4__section-title">
                  <span className="qy-a4__dot qy-a4__dot--purple" aria-hidden="true" />
                  <span>مقارنة السيولة: الديون الجديدة مقابل التحصيل الفعلي</span>
                </h2>

                {!section.hasHistoricalComparison ? (
                  <div className="qy-exec__empty-history">{section.emptyTrendMessage}</div>
                ) : (
                  <div className="qy-exec__chart-card">
                    <div className="qy-exec__chart-head">
                      <strong>مقارنة شهرية ({doc.comparisonLabel})</strong>
                      <div className="qy-exec__legend">
                        <span>
                          <i style={{ background: '#1E3A5F' }} /> ديون جديدة
                        </span>
                        <span>
                          <i style={{ background: '#6D28D9' }} /> تحصيل فعلي
                        </span>
                      </div>
                    </div>
                    <DebtsMonthlySvgChart rows={section.monthlyFlow} />
                  </div>
                )}
              </section>

              {/* Debt Aging Distribution */}
              <section className="qy-a4__section">
                <h2 className="qy-a4__section-title">
                  <span className="qy-a4__dot qy-a4__dot--purple" aria-hidden="true" />
                  <span>توزيع أعمار الديون</span>
                </h2>
                <div className="qy-exec__chart-card">
                  <div className="qy-intel__segbar" aria-hidden="true">
                    {section.agingBands.map((b) =>
                      b.percent > 0 ? (
                        <div
                          key={b.id}
                          className="qy-intel__segbar-part"
                          style={{ width: `${String(b.percent)}%`, background: agingBandColorHex(b.id) }}
                        />
                      ) : null,
                    )}
                  </div>
                  <div className="qy-a4__table-wrap">
                    <table className="qy-a4__table">
                      <thead>
                        <tr>
                          <th>الشريحة والحالة</th>
                          <th>عدد الذمم</th>
                          <th>المبلغ</th>
                          <th>النسبة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {section.agingBands.map((band) => (
                          <tr key={band.id}>
                            <td>
                              <span className="qy-a4__status-cell">
                                <span
                                  className="qy-a4__aging-swatch"
                                  style={{ background: agingBandColorHex(band.id) }}
                                  aria-hidden="true"
                                />
                                <span>{band.fullLabel}</span>
                              </span>
                            </td>
                            <td>{band.count}</td>
                            <td className="qy-a4__td-strong">
                              <bdi dir="ltr">{band.amountText}</bdi> {section.currencyName}
                            </td>
                            <td>
                              <bdi dir="ltr">{band.percentText}</bdi>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              {/* Immediate Follow-up List */}
              <section className="qy-a4__section">
                <h2 className="qy-a4__section-title">
                  <span className="qy-a4__dot qy-a4__dot--purple" aria-hidden="true" />
                  <span>قائمة المتابعة الفورية</span>
                </h2>
                {section.followUpList.length === 0 ? (
                  <div className="qy-exec__empty-history">لا توجد ذمم مفتوحة تتطلب متابعة حالياً.</div>
                ) : (
                  <div className="qy-a4__table-wrap">
                    <table className="qy-a4__table">
                      <thead>
                        <tr>
                          <th>الاسم</th>
                          <th>المبلغ المتبقي</th>
                          <th>نسبة السقف</th>
                          <th>أقدم فاتورة</th>
                          <th>الحالة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {section.followUpList.map((row) => (
                          <tr key={row.partyId}>
                            <td>
                              <strong>{row.partyName}</strong>
                            </td>
                            <td>
                              <bdi dir="ltr">{row.remainingText}</bdi>
                            </td>
                            <td>
                              <bdi dir="ltr">{row.limitPercentText}</bdi>
                            </td>
                            <td>
                              <bdi dir="ltr">{row.oldestDateIso}</bdi>
                            </td>
                            <td>
                              <span className="qy-a4__status">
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
                    </table>
                  </div>
                )}
              </section>

              {/* Auto-Insights */}
              <section className="qy-exec__insights">
                <div className="qy-exec__insights-head">
                  <span className="qy-a4__dot qy-a4__dot--purple" aria-hidden="true" />
                  <span>قراءة ذكية وتنبيهات</span>
                </div>
                <ul className="qy-exec__insights-list">
                  {section.insights.map((ins) => (
                    <li key={ins.id} className="qy-exec__insight-item">
                      <span className={`qy-a4__dot qy-a4__dot--${ins.tone}`} aria-hidden="true" />
                      <span>{ins.text}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Footer */}
              <footer className="qy-a4__footer">
                {doc.showQr && qrDataUrl !== '' ? (
                  <div className="qy-a4__qr-box">
                    <img src={qrDataUrl} alt="رمز التحقق QR" className="qy-a4__qr-img" />
                    <div className="qy-a4__qr-caption">
                      <strong>التحقق من صحة التقرير</strong>
                      <span>عبر تطبيق قيّد</span>
                    </div>
                  </div>
                ) : null}
                <div className="qy-exec__footer-text">
                  صفحة {idx + 1} من {doc.sections.length}
                </div>
              </footer>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

/* ============================================================================================
 * 2. CASHBOX CLOSURE INTELLIGENCE PREVIEW MODAL (BUSINESS MODE ONLY)
 * ============================================================================================ */

export function ClosureIntelligencePreviewModal({
  doc,
  busy,
  onClose,
  onDownloadPdf,
  onShareWhatsapp,
}: {
  readonly doc: ClosureIntelligenceDocument;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onDownloadPdf: () => void;
  readonly onShareWhatsapp: () => void;
}) {
  const qrDataUrl = useQrDataUrl(doc.showQr, doc.qrPayload);

  return (
    <div
      className="qy-uexp qy-prev-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="معاينة تقرير الجرد والإغلاق التحليلي"
      data-testid="closure-intelligence-preview-modal"
    >
      <div className="qy-prev__bar">
        <div className="qy-prev__bar-title">
          <button
            type="button"
            className="qy-prev__bar-btn qy-prev__bar-btn--ghost"
            data-testid="preview-close-btn"
            onClick={onClose}
            aria-label="إغلاق المعاينة"
          >
            <X size={16} aria-hidden="true" />
            <span>إغلاق</span>
          </button>
          <strong>معاينة الجرد والإغلاق • {doc.reportNumber}</strong>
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
            <span>حفظ PDF</span>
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
      </div>

      <div className="qy-prev__scroll">
        {doc.sections.map((section, idx) => (
          <article key={section.currency} className="qy-a4" dir="rtl">
            <header className="qy-a4__banner">
              <div className="qy-a4__brand">
                <div className="qy-a4__logo">
                  <img src="/icons/icon-192.png" alt="قيّد" />
                </div>
                <div>
                  <h1 className="qy-a4__brand-name">قيّد • Qayyed</h1>
                  <p className="qy-a4__brand-sub">{doc.title}</p>
                  <p className="qy-a4__brand-sub">{doc.entityName}</p>
                </div>
              </div>
              <div className="qy-a4__meta">
                <div>
                  <strong>رقم الإغلاق:</strong> <bdi dir="ltr">{section.closingRef}</bdi>
                </div>
                <div>
                  <strong>تاريخ الإغلاق:</strong> {section.closingDateArabic}
                </div>
                <div>
                  <strong>النوع:</strong> {doc.cadenceLabel}
                </div>
                <div>
                  <strong>العملة:</strong> {section.currencyHeaderLabel}
                </div>
              </div>
            </header>

            <div className="qy-a4__content">
              {/* 4 Closure Summary Cards */}
              <section className="qy-a4__section">
                <h2 className="qy-a4__section-title">
                  <span className="qy-a4__dot qy-a4__dot--purple" aria-hidden="true" />
                  <span>ملخص الجرد والإغلاق</span>
                </h2>
                <div className="qy-a4__kpis">
                  {section.kpis.map((kpi) => (
                    <div key={kpi.id} className="qy-a4__kpi">
                      <span className="qy-a4__kpi-label">{kpi.label}</span>
                      <strong className="qy-a4__kpi-val qy-exec__kpi-navy">
                        <bdi dir="ltr">{kpi.amountText}</bdi>{' '}
                        <span className="qy-a4__kpi-cur">{kpi.currencyName}</span>
                      </strong>
                      <span className={`qy-exec__delta qy-exec__delta--${kpi.badge.tone}`}>
                        <span className={`qy-a4__dot qy-a4__dot--${kpi.badge.tone}`} aria-hidden="true" />
                        <span>
                          {kpi.badge.arrow === 'up' ? '▲ ' : kpi.badge.arrow === 'down' ? '▼ ' : ''}
                          {kpi.badge.text}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Dual Charts: Comparison vs Prior Closings + Liquidity Channels */}
              <section className="qy-exec__dual">
                <div className="qy-exec__chart-card">
                  <div className="qy-exec__chart-head">
                    <strong>مقارنة بمتوسط الإغلاقات السابقة</strong>
                    {section.comparison.hasComparison ? (
                      <span className="qy-exec__sub">آخر {section.comparison.comparedCount} إغلاقات</span>
                    ) : null}
                  </div>
                  {!section.comparison.hasComparison ? (
                    <div className="qy-exec__empty-history">{section.comparison.emptyMessage}</div>
                  ) : (
                    <>
                      <div className="qy-exec__legend">
                        <span>
                          <i style={{ background: '#1E3A5F' }} /> الحالي
                        </span>
                        <span>
                          <i style={{ background: '#6D28D9' }} /> المتوسط
                        </span>
                      </div>
                      <ClosureComparisonSvgChart cmp={section.comparison} />
                    </>
                  )}
                </div>

                <div className="qy-exec__chart-card">
                  <div className="qy-exec__chart-head">
                    <strong>توزيع السيولة بين المحافظ والصناديق</strong>
                    <span className="qy-exec__sub">{section.totalLiquidityText}</span>
                  </div>
                  <div className="qy-intel__donut-wrap">
                    <LiquidityDonutSvg channels={section.liquidityChannels} />
                    <div className="qy-intel__donut-legend">
                      {section.liquidityChannels.map((ch) => (
                        <div key={ch.id} className="qy-exec__bar-row">
                          <div className="qy-exec__bar-meta">
                            <strong>{ch.label}</strong>
                            <span>
                              <bdi dir="ltr">{ch.amountText}</bdi> ({ch.percentText})
                            </span>
                          </div>
                          <div className="qy-exec__bar-track">
                            <div
                              className="qy-exec__bar-fill"
                              style={{ width: `${String(ch.percent)}%`, background: ch.colorHex }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Variance Banner */}
              <div className={`qy-intel__variance qy-intel__variance--${section.varianceBanner.tone}`}>
                <div className="qy-intel__variance-head">
                  <span
                    className={`qy-a4__dot qy-a4__dot--${section.varianceBanner.tone}`}
                    aria-hidden="true"
                  />
                  <span>{section.varianceBanner.headline}</span>
                </div>
                <p className="qy-intel__variance-meta">{section.varianceBanner.reasonNote}</p>
                <p className="qy-intel__variance-sub">{section.varianceBanner.lastBalancedInfo}</p>
              </div>

              {/* Insights */}
              <section className="qy-exec__insights">
                <div className="qy-exec__insights-head">
                  <span className="qy-a4__dot qy-a4__dot--purple" aria-hidden="true" />
                  <span>سجل الفروقات والتنبيهات</span>
                </div>
                <ul className="qy-exec__insights-list">
                  {section.insights.map((ins) => (
                    <li key={ins.id} className="qy-exec__insight-item">
                      <span className={`qy-a4__dot qy-a4__dot--${ins.tone}`} aria-hidden="true" />
                      <span>{ins.text}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Approval Footer: Signature + Business Stamp + QR */}
              <footer className="qy-intel__approval">
                {doc.showQr && qrDataUrl !== '' ? (
                  <div className="qy-a4__qr-box">
                    <img src={qrDataUrl} alt="رمز التحقق QR" className="qy-a4__qr-img" />
                    <div className="qy-a4__qr-caption">
                      <strong>التحقق من صحة التقرير</strong>
                      <span>عبر تطبيق قيّد</span>
                    </div>
                  </div>
                ) : null}

                {doc.showStamp ? <div className="qy-intel__stamp-box">ختم المنشأة</div> : null}

                {doc.showSignature ? (
                  <div className="qy-intel__sig-box">
                    <strong>توقيع المسؤول / المالك:</strong>
                    {doc.ownerName !== '' ? <span>{doc.ownerName}</span> : null}
                    <div className="qy-intel__sig-line" />
                  </div>
                ) : null}
              </footer>

              <div className="qy-exec__footer-text" style={{ textAlign: 'center' }}>
                صفحة {idx + 1} من {doc.sections.length}
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
