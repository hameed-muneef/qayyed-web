/**
 * Live A4 Portrait RTL Preview Modal for the Executive Smart Analytics Report
 * ("التقرير التحليلي الذكي — Executive PDF").
 *
 * Mirrors the exact offline PDF structure using crisp inline SVG vector charts:
 *  - Navy -> Purple gradient banner with logo & metadata
 *  - 4 Executive KPI cards (uncolored Deep Navy figures + small colored-dot delta badges)
 *  - Monthly Trend Grouped Bar Chart + 5-column table (or low-history message)
 *  - Dual Vector Charts: Top 5 Expense Horizontal Bars + Daily Liquidity Line Chart
 *  - "قراءة ذكية وتنبيهات" card with 3–5 local rule-based insights
 *  - Inline scannable SVG QR code + Save PDF & WhatsApp actions
 */

import { useMemo } from 'react';
import { Download, MessageCircle, X } from 'lucide-react';
import QRCode from 'qrcode';
import type { ExecutiveCurrencySection, ExecutiveReportDocument } from './executiveReportData';
import './unifiedExport.css';

interface Props {
  readonly doc: ExecutiveReportDocument;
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

function TrendBarChartSvg({ section }: { readonly section: ExecutiveCurrencySection }) {
  const months = section.trendMonths;
  const width = 540;
  const height = 148;
  const padLeft = 24;
  const padRight = 24;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const maxVal = Math.max(1, ...months.flatMap((m) => [Number(m.incomeMinor), Number(m.expenseMinor)]));
  const groupW = plotW / Math.max(1, months.length);
  const barW = Math.min(22, Math.max(10, groupW * 0.24));

  return (
    <svg
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      className="qy-exec__svg"
      role="img"
      aria-label="مخطط مقارنة الدخل والمصروف"
    >
      {[0, 0.5, 1].map((frac) => {
        const y = padTop + plotH - frac * plotH;
        return (
          <line
            key={frac}
            x1={padLeft}
            y1={y}
            x2={width - padRight}
            y2={y}
            stroke="#e2e8f0"
            strokeWidth="1"
            strokeDasharray={frac === 0 ? undefined : '3 3'}
          />
        );
      })}

      {months.map((m, idx) => {
        const cx = padLeft + idx * groupW + groupW / 2;
        const incH = Math.max(m.incomeMinor > 0 ? 4 : 0, (Number(m.incomeMinor) / maxVal) * plotH);
        const expH = Math.max(m.expenseMinor > 0 ? 4 : 0, (Number(m.expenseMinor) / maxVal) * plotH);
        return (
          <g key={m.monthKey}>
            {incH > 0 ? (
              <rect
                x={cx - barW - 2}
                y={padTop + plotH - incH}
                width={barW}
                height={incH}
                rx={3}
                fill="#1E3A5F"
              />
            ) : null}
            {expH > 0 ? (
              <rect x={cx + 2} y={padTop + plotH - expH} width={barW} height={expH} rx={3} fill="#94A3B8" />
            ) : null}
            <text x={cx} y={height - 8} textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">
              {m.shortLabel}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function DailyLiquidityLineSvg({ section }: { readonly section: ExecutiveCurrencySection }) {
  const pts = section.dailySeries;
  const width = 300;
  const height = 128;
  const padX = 16;
  const padTop = 14;
  const padBottom = 24;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const vals = pts.map((p) => Number(p.balanceMinor));
  const minV = vals.length > 0 ? Math.min(...vals) : 0;
  const maxV = vals.length > 0 ? Math.max(...vals) : 0;
  const span = maxV - minV;

  const coords = pts.map((p, i) => {
    const x = pts.length <= 1 ? padX + plotW / 2 : padX + (i / (pts.length - 1)) * plotW;
    const norm = span === 0 ? 0.5 : (Number(p.balanceMinor) - minV) / span;
    const y = padTop + plotH - norm * plotH;
    return { x, y, day: p.day };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    coords.length >= 2
      ? `${linePath} L ${coords[coords.length - 1]!.x.toFixed(1)} ${String(padTop + plotH)} L ${coords[0]!.x.toFixed(1)} ${String(padTop + plotH)} Z`
      : '';
  const lastPt = coords[coords.length - 1];

  return (
    <svg
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      className="qy-exec__svg"
      role="img"
      aria-label={section.dailySeriesTitle}
    >
      {[0, 0.5, 1].map((frac) => {
        const y = padTop + plotH - frac * plotH;
        return <line key={frac} x1={padX} y1={y} x2={width - padX} y2={y} stroke="#e2e8f0" strokeWidth="1" />;
      })}
      {areaPath !== '' ? <path d={areaPath} fill="#f1f5f9" /> : null}
      {linePath !== '' ? (
        <path
          d={linePath}
          fill="none"
          stroke="#1E3A5F"
          strokeWidth="2.2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ) : null}
      {lastPt !== undefined ? (
        <circle cx={lastPt.x} cy={lastPt.y} r="4" fill="#1E3A5F" stroke="#ffffff" strokeWidth="1.5" />
      ) : null}
      {coords.length >= 2 ? (
        <>
          <text x={padX} y={height - 6} textAnchor="start" fontSize="10" fontWeight="700" fill="#64748b">
            يوم {String(coords[0]!.day)}
          </text>
          <text
            x={width - padX}
            y={height - 6}
            textAnchor="end"
            fontSize="10"
            fontWeight="700"
            fill="#64748b"
          >
            يوم {String(lastPt!.day)}
          </text>
        </>
      ) : null}
    </svg>
  );
}

export function ExecutivePreviewModal({ doc, busy, onClose, onDownloadPdf, onShareWhatsapp }: Props) {
  const totalPages = doc.sections.length;

  return (
    <div
      className="qy-prev-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="معاينة التقرير التحليلي الذكي"
      data-testid="executive-report-preview"
    >
      <header className="qy-prev__bar">
        <div className="qy-prev__bar-title">
          <button
            type="button"
            className="qy-prev__bar-btn qy-prev__bar-btn--ghost"
            aria-label="إغلاق المعاينة"
            data-testid="exec-preview-close"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
            <span>إغلاق</span>
          </button>
          <strong>
            معاينة التحليلي · <bdi dir="ltr">{doc.reportNumber}</bdi>
          </strong>
        </div>

        <div className="qy-prev__bar-actions">
          <button
            type="button"
            className="qy-prev__bar-btn qy-prev__bar-btn--navy"
            disabled={busy}
            data-testid="exec-preview-download"
            onClick={onDownloadPdf}
          >
            <Download size={15} aria-hidden="true" />
            <span>{busy ? 'جارٍ الحفظ...' : 'حفظ PDF'}</span>
          </button>
          <button
            type="button"
            className="qy-prev__bar-btn qy-prev__bar-btn--purple"
            disabled={busy}
            data-testid="exec-preview-whatsapp"
            onClick={onShareWhatsapp}
          >
            <MessageCircle size={15} aria-hidden="true" />
            <span>واتساب</span>
          </button>
        </div>
      </header>

      <div className="qy-prev__scroll">
        {doc.sections.map((section, sectionIdx) => (
          <article
            key={section.currency}
            className="qy-a4"
            data-testid={`exec-preview-page-${section.currency}`}
          >
            {/* A. Navy -> Purple Gradient Header Banner */}
            <div className="qy-a4__banner">
              <div className="qy-a4__brand">
                <div className="qy-a4__logo">
                  <img src="/icons/icon-192.png" alt="قيّد" />
                </div>
                <div>
                  <h2 className="qy-a4__brand-name">قيّد • Qayyed</h2>
                  <p className="qy-a4__brand-sub">
                    {doc.title} · {doc.entityName}
                  </p>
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
                  <span className="qy-a4__meta-val">{doc.comparisonLabel}</span>
                </span>
                <span className="qy-a4__meta-row">
                  <span className="qy-a4__meta-lbl">العملة:</span>
                  <span className="qy-a4__meta-val">{section.currencyHeaderLabel}</span>
                </span>
              </div>
            </div>

            <div className="qy-a4__body">
              {/* B. 4 Executive KPI Cards — uncolored deep-navy figures + subtle delta indicator */}
              <section className="qy-a4__block">
                <h4 className="qy-a4__sec-head">
                  <span className="qy-a4__sec-bar" aria-hidden="true" />
                  <span>الملخص التنفيذي والمقارنة</span>
                </h4>
                <div className="qy-a4__kpis">
                  {section.kpis.map((kpi) => (
                    <div key={kpi.id} className="qy-a4__kpi">
                      <span className="qy-a4__kpi-label">{kpi.label}</span>
                      <strong className="qy-a4__kpi-val">
                        <bdi className="qy-uexp__num">{kpi.amountText}</bdi>
                      </strong>
                      <span className="qy-a4__kpi-unit">{kpi.currencyName}</span>
                      <span className="qy-a4__status-chip">
                        <span>
                          {kpi.badge.arrow === 'up' ? '▲ ' : kpi.badge.arrow === 'down' ? '▼ ' : ''}
                          <bdi className="qy-uexp__num">{kpi.badge.text}</bdi>
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* C. Monthly Trend Analysis (Bar Chart + Summary Table, or Low-History Card) */}
              <section className="qy-a4__block">
                <h4 className="qy-a4__sec-head">
                  <span className="qy-a4__sec-bar" aria-hidden="true" />
                  <span>مقارنة الأشهر الماضية والترند</span>
                </h4>

                {!section.hasHistoricalComparison ? (
                  <div className="qy-exec__empty-trend" data-testid="exec-low-history-msg">
                    {section.emptyTrendMessage}
                  </div>
                ) : (
                  <>
                    <div className="qy-exec__chart-card">
                      <div className="qy-exec__chart-head">
                        <strong>مقارنة الدخل مقابل المصروف</strong>
                        <div className="qy-exec__legend">
                          <span>
                            <i className="qy-exec__swatch qy-exec__swatch--navy" aria-hidden="true" />
                            الدخل
                          </span>
                          <span>
                            <i className="qy-exec__swatch qy-exec__swatch--purple" aria-hidden="true" />
                            المصروف
                          </span>
                        </div>
                      </div>
                      <TrendBarChartSvg section={section} />
                    </div>

                    <div className="qy-a4__table-wrap" style={{ marginTop: 8 }}>
                      <table className="qy-a4__table">
                        <thead>
                          <tr>
                            <th>الشهر</th>
                            <th>الدخل</th>
                            <th>المصروف</th>
                            <th>الصافي</th>
                            <th>نسبة التغير</th>
                          </tr>
                        </thead>
                        <tbody>
                          {section.trendMonths.map((row) => (
                            <tr key={row.monthKey}>
                              <td>{row.label}</td>
                              <td className={row.incomeMinor > 0 ? 'qy-a4__td-plus' : 'qy-a4__td-muted'}>
                                <bdi className="qy-uexp__num">{row.incomeText}</bdi>
                              </td>
                              <td className={row.expenseMinor > 0 ? 'qy-a4__td-minus' : 'qy-a4__td-muted'}>
                                <bdi className="qy-uexp__num">{row.expenseText}</bdi>
                              </td>
                              <td
                                className={
                                  row.netMinor > 0
                                    ? 'qy-a4__td-plus'
                                    : row.netMinor < 0
                                      ? 'qy-a4__td-minus'
                                      : ''
                                }
                              >
                                <bdi className="qy-uexp__num">{row.netText}</bdi>
                              </td>
                              <td
                                className={
                                  row.changeTone === 'ok'
                                    ? 'qy-a4__td-plus'
                                    : row.changeTone === 'danger'
                                      ? 'qy-a4__td-minus'
                                      : ''
                                }
                              >
                                {row.changeText === '—' ? (
                                  '—'
                                ) : (
                                  <bdi className="qy-uexp__num">{row.changeText.replace(/[▲▼]\s*/g, '')}</bdi>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>

              {/* D. Dual Offline Vector Analytics Charts */}
              <section className="qy-exec__charts-row">
                {/* Top 5 Expenses */}
                <div className="qy-exec__chart-card">
                  <div className="qy-exec__chart-head">
                    <strong>توزيع المصروفات (أعلى 5 بنود)</strong>
                  </div>
                  {section.topExpenses.length === 0 ? (
                    <div className="qy-a4__empty">لا توجد مصروفات مسجلة خلال الفترة.</div>
                  ) : (
                    <div className="qy-exec__bars">
                      {section.topExpenses.map((slice, idx) => {
                        const mono = ['#1E3A5F', '#334155', '#475569', '#64748B', '#94A3B8'];
                        return (
                          <div key={slice.category} className="qy-exec__bar-row">
                            <div className="qy-exec__bar-meta">
                              <strong>{slice.category}</strong>
                              <span>
                                <bdi className="qy-uexp__num">{slice.amountText}</bdi> ({slice.percentText})
                              </span>
                            </div>
                            <div className="qy-exec__bar-track">
                              <div
                                className="qy-exec__bar-fill"
                                style={{
                                  width: `${String(Math.max(4, slice.percent))}%`,
                                  background: mono[idx % mono.length],
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Daily Liquidity / Spending Line Chart */}
                <div className="qy-exec__chart-card">
                  <div className="qy-exec__chart-head">
                    <strong>{section.dailySeriesTitle}</strong>
                    <span className="qy-exec__sub">{section.dailySeriesSubtitle}</span>
                  </div>
                  <DailyLiquidityLineSvg section={section} />
                  <div className="qy-exec__minmax">
                    <span>
                      الأدنى: <bdi className="qy-uexp__num">{section.dailyMinText}</bdi>
                    </span>
                    <span>
                      الأعلى: <bdi className="qy-uexp__num">{section.dailyMaxText}</bdi>
                    </span>
                  </div>
                </div>
              </section>

              {/* E. Auto-Insights Card ("قراءة ذكية وتنبيهات") */}
              <section className="qy-exec__insights" data-testid="exec-insights-card">
                <div className="qy-exec__insights-head">
                  <span className="qy-a4__sec-dot" aria-hidden="true" />
                  <strong>قراءة ذكية وتنبيهات</strong>
                </div>
                <ul className="qy-exec__insights-list">
                  {section.insights.map((ins) => (
                    <li key={ins.id} className="qy-exec__insight-item">
                      <span className="qy-a4__dot" aria-hidden="true" />
                      <span>{ins.text}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* F. Footer with QR + Offline Encrypted Stamp */}
              <footer className="qy-a4__auth">
                {doc.showQr ? (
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
                <div className="qy-exec__footer-text">
                  صفحة {String(sectionIdx + 1)} من {String(totalPages)}
                </div>
              </footer>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
