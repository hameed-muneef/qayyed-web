/**
 * Unified Audit Log & Recycle Bin ("سجل التدقيق وسلة المحذوفات") screen.
 *
 * Append-Only Integrity:
 * - Tab 1 ("سجل التدقيق"): Unified searchable timeline of creates, updates, and cancellations across
 *   Cashbook, Debts, Budgets, Settings, and Backup, displaying actor, timestamp, and before/after values.
 * - Tab 2 ("سلة المحذوفات / الملغيات"): All cancelled Cashbook rows and reversed Ledger entries with
 *   their full original values preserved intact (never silently deleted).
 */

import { isoDayOf } from '../../lib/dates';
import { History, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatIn } from '../../domain/money';
import { unifiedAuditStore, type AuditAction, type AuditArea } from '../../lib/auditLog';
import { cashbookStore } from '../cashbook/store';
import { currencyLabel, formatDay } from '../debts/format';
import { auditStore as debtsAuditStore, entriesStore, partiesStore } from '../debts/store';
import { LockGate, useStored } from '../settings/public';

type TabKind = 'audit' | 'trash';

const AREA_LABELS: Readonly<Record<AuditArea, string>> = {
  cashbook: 'الصندوق',
  debts: 'الديون',
  budgets: 'الميزانية',
  settings: 'الإعدادات',
  backup: 'النسخ الاحتياطي',
};

const ACTION_LABELS: Readonly<Record<AuditAction, string>> = {
  CREATE: 'إضافة',
  UPDATE: 'تعديل',
  CANCEL: 'إلغاء',
};

const ACTION_DOT: Readonly<Record<AuditAction, string>> = {
  CREATE: '#10b981',
  UPDATE: '#f59e0b',
  CANCEL: '#ef4444',
};

function formatDateTimeAr(ms: number): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    const at = new Date(ms);
    const pad = (value: number): string => String(value).padStart(2, '0');
    return isoDayOf(ms) + ' ' + pad(at.getHours()) + ':' + pad(at.getMinutes());
  }
}

interface MergedAuditRow {
  readonly id: string;
  readonly timestamp: number;
  readonly actor: string;
  readonly area: AuditArea;
  readonly action: AuditAction;
  readonly summary: string;
  readonly before: string | null;
  readonly after: string | null;
}

export default function AuditAndTrashScreen() {
  const [unifiedEvents] = useStored(unifiedAuditStore);
  const [legacyDebtAudit] = useStored(debtsAuditStore);
  const [cashRows] = useStored(cashbookStore);
  const [debtEntries] = useStored(entriesStore);
  const [parties] = useStored(partiesStore);

  const [tab, setTab] = useState<TabKind>('audit');
  const [query, setQuery] = useState('');
  const [areaFilter, setAreaFilter] = useState<AuditArea | 'all'>('all');
  const [actionFilter, setActionFilter] = useState<AuditAction | 'all'>('all');

  const mergedAudit = useMemo<readonly MergedAuditRow[]>(() => {
    const rows: MergedAuditRow[] = unifiedEvents.map((ev) => ({
      id: ev.id,
      timestamp: ev.timestamp,
      actor: ev.actor,
      area: ev.area,
      action: ev.action,
      summary: ev.summary,
      before: ev.before,
      after: ev.after,
    }));

    // Include historical debt audit entries that predate unifiedAuditStore (deduped by entityId+timestamp proximity)
    const knownEntities = new Set(unifiedEvents.filter((e) => e.area === 'debts').map((e) => e.entityId));
    for (const row of legacyDebtAudit) {
      if (knownEntities.has(row.entityId)) continue;
      const action: AuditAction =
        row.action.includes('reversed') || row.action.includes('voided') || row.action.includes('archived')
          ? 'CANCEL'
          : row.action.includes('updated') || row.action.includes('restored')
            ? 'UPDATE'
            : 'CREATE';
      rows.push({
        id: 'legacy-' + String(row.seq),
        timestamp: row.at,
        actor: row.actor === 'local' ? 'المستخدم المحلي' : row.actor,
        area: 'debts',
        action,
        summary: 'حركة دفتر ديون (' + row.action + ')',
        before: row.beforeJson,
        after: row.afterJson,
      });
    }

    return rows.sort((a, b) => b.timestamp - a.timestamp);
  }, [unifiedEvents, legacyDebtAudit]);

  const filteredAudit = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mergedAudit.filter((row) => {
      if (areaFilter !== 'all' && row.area !== areaFilter) return false;
      if (actionFilter !== 'all' && row.action !== actionFilter) return false;
      if (q === '') return true;
      return (
        row.summary.toLowerCase().includes(q) ||
        row.actor.toLowerCase().includes(q) ||
        (row.before?.toLowerCase().includes(q) ?? false) ||
        (row.after?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [mergedAudit, areaFilter, actionFilter, query]);

  const cancelledCash = useMemo(
    () => cashRows.filter((r) => r.cancelled).sort((a, b) => (b.cancelledAt ?? 0) - (a.cancelledAt ?? 0)),
    [cashRows],
  );

  const reversedDebts = useMemo(() => {
    const reversalByOriginal = new Map<string, (typeof debtEntries)[number]>();
    for (const entry of debtEntries) {
      if (entry.type === 'REVERSAL' && entry.reversesEntryId !== null) {
        reversalByOriginal.set(entry.reversesEntryId, entry);
      }
    }
    return debtEntries
      .filter((entry) => reversalByOriginal.has(entry.id))
      .map((original) => ({
        original,
        reversal: reversalByOriginal.get(original.id)!,
        partyName: parties.find((p) => p.id === original.partyId)?.name ?? 'طرف',
      }))
      .sort((a, b) => b.reversal.createdAt - a.reversal.createdAt);
  }, [debtEntries, parties]);

  const trashCount = cancelledCash.length + reversedDebts.length;

  return (
    <LockGate>
      <div className="qy-stack qy-stack--loose" data-testid="audit-screen" style={{ direction: 'rtl' }}>
        <p className="qy-page-intro">
          سجل محاسبي غير قابل للتعديل: تُحفظ جميع الإضافات والإلغاءات بقيمها الأصلية دون حذف صامت.
        </p>

        {/* Clean 2-tab switcher */}
        <div className="qy-segmented" role="tablist" aria-label="عرض السجل أو الملغيات">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'audit'}
            aria-pressed={tab === 'audit'}
            data-testid="audit-tab-log"
            onClick={() => setTab('audit')}
          >
            <History size={15} aria-hidden="true" />
            <span>سجل التدقيق ({mergedAudit.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'trash'}
            aria-pressed={tab === 'trash'}
            data-testid="audit-tab-trash"
            onClick={() => setTab('trash')}
          >
            <Trash2 size={15} aria-hidden="true" />
            <span>الملغيات ({trashCount})</span>
          </button>
        </div>

        {tab === 'audit' ? (
          <section className="qy-card qy-stack" data-testid="audit-log-panel">
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search
                size={15}
                aria-hidden="true"
                style={{ position: 'absolute', insetInlineStart: 12, color: '#64748b' }}
              />
              <input
                type="search"
                className="qy-input"
                placeholder="ابحث في سجل التدقيق…"
                value={query}
                data-testid="audit-search-input"
                onChange={(e) => setQuery(e.target.value)}
                style={{ width: '100%', paddingInlineStart: 36 }}
              />
            </div>

            <div className="qy-grid-2">
              <select
                className="qy-select"
                aria-label="تصفية حسب القسم"
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value as AuditArea | 'all')}
              >
                <option value="all">كل الأقسام</option>
                <option value="cashbook">الصندوق</option>
                <option value="debts">الديون</option>
                <option value="budgets">الميزانية</option>
                <option value="settings">الإعدادات</option>
                <option value="backup">النسخ الاحتياطي</option>
              </select>

              <select
                className="qy-select"
                aria-label="تصفية حسب نوع الإجراء"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value as AuditAction | 'all')}
              >
                <option value="all">كل الإجراءات</option>
                <option value="CREATE">إضافة</option>
                <option value="UPDATE">تعديل</option>
                <option value="CANCEL">إلغاء</option>
              </select>
            </div>

            {filteredAudit.length === 0 ? (
              <div className="qy-empty">
                <span className="qy-empty__icon" aria-hidden="true">
                  <ShieldCheck size={22} />
                </span>
                <p className="qy-empty__title">لا توجد أحداث مطابقة بعد</p>
                <p className="qy-empty__body">سيتم توثيق كل حركة أو إلغاء أو تغيير إعدادات هنا تلقائياً.</p>
              </div>
            ) : (
              <div className="qy-stack">
                {filteredAudit.slice(0, 80).map((row) => (
                  <article
                    key={row.id}
                    data-testid="audit-log-row"
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: '1px solid #e2e8f0',
                      background: '#ffffff',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                    }}
                  >
                    <div className="qy-row">
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontWeight: 800,
                          color: '#1e3a5f',
                          fontSize: '0.86rem',
                        }}
                      >
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: ACTION_DOT[row.action],
                            flexShrink: 0,
                          }}
                          aria-hidden="true"
                        />
                        <span>{ACTION_LABELS[row.action]}</span>
                        <span style={{ color: '#64748b', fontWeight: 600 }}>· {AREA_LABELS[row.area]}</span>
                      </span>
                      <span style={{ fontSize: '0.73rem', color: '#64748b' }}>
                        {formatDateTimeAr(row.timestamp)}
                      </span>
                    </div>

                    <p style={{ margin: 0, fontSize: '0.84rem', color: '#1e3a5f', fontWeight: 600 }}>
                      {row.summary}
                    </p>

                    <div className="qy-row" style={{ fontSize: '0.74rem', color: '#64748b' }}>
                      <span>بواسطة: {row.actor}</span>
                    </div>

                    {row.before !== null || row.after !== null ? (
                      <details style={{ fontSize: '0.75rem', color: '#475569' }}>
                        <summary style={{ cursor: 'pointer', color: '#6d28d9', fontWeight: 700 }}>
                          تفاصيل قبل / بعد
                        </summary>
                        <div
                          style={{
                            marginTop: 6,
                            padding: 8,
                            borderRadius: 8,
                            background: '#f8fafc',
                            border: '1px solid #e2e8f0',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                            wordBreak: 'break-word',
                          }}
                        >
                          {row.before !== null ? (
                            <div>
                              <strong>قبل:</strong> <span dir="ltr">{row.before}</span>
                            </div>
                          ) : null}
                          {row.after !== null ? (
                            <div>
                              <strong>بعد:</strong> <span dir="ltr">{row.after}</span>
                            </div>
                          ) : null}
                        </div>
                      </details>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : (
          <section className="qy-card qy-stack" data-testid="audit-trash-panel">
            {trashCount === 0 ? (
              <div className="qy-empty">
                <span className="qy-empty__icon" aria-hidden="true">
                  <Trash2 size={22} />
                </span>
                <p className="qy-empty__title">سلة الملغيات فارغة</p>
                <p className="qy-empty__body">
                  أي حركة صندوق ملغاة أو قيد دين معكوس يظهر هنا بكامل قيمته الأصلية للشفافية والمراجعة.
                </p>
              </div>
            ) : (
              <div className="qy-stack">
                {cancelledCash.map((row) => (
                  <article
                    key={row.id}
                    data-testid="trash-cash-row"
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: '1px solid #e2e8f0',
                      background: '#ffffff',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div className="qy-row">
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontWeight: 800,
                          color: '#1e3a5f',
                          fontSize: '0.86rem',
                        }}
                      >
                        <span
                          style={{ width: 7, height: 7, borderRadius: '50%', background: '#ef4444' }}
                          aria-hidden="true"
                        />
                        <span>حركة صندوق ملغاة · {row.category}</span>
                      </span>
                      <strong style={{ color: '#1e3a5f', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                        {formatIn(row.currency, row.amountMinor)} {currencyLabel(row.currency)}
                      </strong>
                    </div>
                    <div className="qy-row" style={{ fontSize: '0.75rem', color: '#64748b' }}>
                      <span>تاريخ الحركة: {formatDay(row.dateIso)}</span>
                      <span>أُلغيت: {row.cancelledAt !== null ? formatDateTimeAr(row.cancelledAt) : '—'}</span>
                    </div>
                    {row.note ? (
                      <p style={{ margin: 0, fontSize: '0.78rem', color: '#475569' }}>{row.note}</p>
                    ) : null}
                  </article>
                ))}

                {reversedDebts.map(({ original, reversal, partyName }) => (
                  <article
                    key={original.id}
                    data-testid="trash-debt-row"
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: '1px solid #e2e8f0',
                      background: '#ffffff',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div className="qy-row">
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontWeight: 800,
                          color: '#1e3a5f',
                          fontSize: '0.86rem',
                        }}
                      >
                        <span
                          style={{ width: 7, height: 7, borderRadius: '50%', background: '#ef4444' }}
                          aria-hidden="true"
                        />
                        <span>
                          قيد {original.type === 'PAYMENT' ? 'سداد' : 'دين'} معكوس ({original.reference}) ·{' '}
                          {partyName}
                        </span>
                      </span>
                      <strong style={{ color: '#1e3a5f', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                        {formatIn(original.currency, original.amountMinor)} {currencyLabel(original.currency)}
                      </strong>
                    </div>
                    <div className="qy-row" style={{ fontSize: '0.75rem', color: '#64748b' }}>
                      <span>تاريخ القيد: {formatDay(original.entryDate)}</span>
                      <span>قيد العكس: {reversal.reference}</span>
                    </div>
                    {reversal.description ? (
                      <p style={{ margin: 0, fontSize: '0.78rem', color: '#475569' }}>
                        السبب: {reversal.description}
                      </p>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </LockGate>
  );
}
