/**
 * Smart CSV / Excel Importer Modal ("استيراد البيانات من CSV / Excel").
 *
 * Lets users upload any `.csv` exported from Excel, Google Sheets, or bank statements,
 * auto-maps Arabic/English headers, previews validated rows, and batch-inserts valid entries
 * into the Cashbook store with zero floats and full validation.
 */

import { Check, FileSpreadsheet, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { CURRENCIES } from '../../domain/currencies';
import { formatIn } from '../../domain/money';
import {
  buildCsvImportCandidates,
  guessCsvMapping,
  parseCsvText,
  type CsvColumnMapping,
  type CsvParsedTable,
} from './csvImport';
import type { CashbookApi } from './useCashbook';
import { commitCashWrite } from './writeGate';

interface CsvImportModalProps {
  readonly open: boolean;
  readonly today: string;
  readonly defaultCurrency: string;
  readonly add: CashbookApi['add'];
  readonly onClose: () => void;
  readonly onImported?: (count: number) => void;
}

export function CsvImportModal({
  open,
  today,
  defaultCurrency,
  add,
  onClose,
  onImported,
}: CsvImportModalProps) {
  const [table, setTable] = useState<CsvParsedTable | null>(null);
  const [fileName, setFileName] = useState('');
  const [fallbackCurrency, setFallbackCurrency] = useState(defaultCurrency);
  const [mapping, setMapping] = useState<CsvColumnMapping>({
    dateCol: -1,
    kindCol: -1,
    amountCol: -1,
    categoryCol: -1,
    currencyCol: -1,
    methodCol: -1,
    noteCol: -1,
  });
  const [status, setStatus] = useState<{ readonly tone: 'ok' | 'error'; readonly text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setFallbackCurrency(defaultCurrency);
    setStatus(null);
  }, [open, defaultCurrency]);

  const candidates = useMemo(() => {
    if (table === null) return [];
    return buildCsvImportCandidates({
      rows: table.rows,
      mapping,
      defaultCurrency: fallbackCurrency,
      defaultDateIso: today,
    });
  }, [table, mapping, fallbackCurrency, today]);

  const validCandidates = useMemo(() => candidates.filter((c) => c.valid), [candidates]);

  if (!open) return null;

  const onFilePick = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    if (file === undefined) return;
    setStatus(null);
    try {
      const text = await file.text();
      const parsed = parseCsvText(text);
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setStatus({ tone: 'error', text: 'الملف فارغ أو لا يحتوي على صفوف صالحة.' });
        return;
      }
      setFileName(file.name);
      setTable(parsed);
      setMapping(guessCsvMapping(parsed.headers));
    } catch {
      setStatus({ tone: 'error', text: 'تعذّرت قراءة ملف CSV. تأكد من ترميز الملف UTF-8.' });
    }
  };

  const setCol = (key: keyof CsvColumnMapping, value: string): void => {
    setMapping((prev) => ({ ...prev, [key]: Number.parseInt(value, 10) }));
  };

  /**
   * An import is a money write like any other, and the last one to be told the truth about it.
   *
   * Three rules, the same three the entry sheet follows: refuse outright when the book on this device could not be
   * read, so no imported row is written over rows we cannot see; wait for the device to answer before saying anything
   * was imported; and report only what the device accepted, never what is merely in memory.
   */
  const runImport = async (): Promise<void> => {
    if (validCandidates.length === 0) {
      setStatus({ tone: 'error', text: 'لا توجد صفوف صالحة للاستيراد. تأكد من مطابقة عمود المبلغ.' });
      return;
    }
    let accepted = 0;
    // The same gate as every other cashbook write: an unreadable book is refused before a row is added, the phone's
    // queue is waited out, and the count reported below is the count the device accepted.
    const write = await commitCashWrite(() => {
      for (const row of validCandidates) {
        const res = add({
          kind: row.kind,
          amountText: row.amountText,
          currency: row.currency,
          category: row.category,
          method: row.method,
          party: '',
          note: row.note || 'مستورد من CSV',
          dateIso: row.dateIso,
        });
        if (res.ok) accepted += 1;
      }
    });
    if (!write.ok) {
      setStatus({
        tone: 'error',
        text: `${String(accepted)} في الشاشة فقط. ${write.refusal ?? ''} لا تقفل التطبيق، وحاول الاستيراد مرة أخرى بعد استعادة نسخة احتياطية.`,
      });
      return;
    }
    setStatus({
      tone: 'ok',
      text: `تم استيراد ${String(accepted)} حركة وحفظها على الجهاز.`,
    });
    onImported?.(accepted);
    setTable(null);
    setFileName('');
  };

  const headerOptions = table?.headers ?? [];

  return (
    <div
      className="qy-cash__sheet"
      role="dialog"
      aria-modal="true"
      aria-label="استيراد حركات من ملف CSV"
      data-testid="csv-import-modal"
      onClick={onClose}
    >
      <div className="qy-cash__sheet-panel qy-cash__sheet-panel--tall" onClick={(e) => e.stopPropagation()}>
        <div className="qy-cash__sheet-head">
          <h2 className="qy-cash__sheet-title">استيراد من Excel / CSV</h2>
          <button type="button" className="qy-cash__close-btn" aria-label="إغلاق" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="qy-stack">
          <p className="qy-cash__sub" style={{ margin: 0 }}>
            ارفع ملف CSV (من Excel أو Google Sheets) وسيقوم قيّد بالتعرف التلقائي على الأعمدة العربية
            والإنجليزية.
          </p>

          <div className="qy-cash__grid">
            <label className="qy-btn qy-btn--primary" style={{ cursor: 'pointer', justifyContent: 'center' }}>
              <Upload size={16} aria-hidden="true" />
              <span>{fileName !== '' ? fileName : 'اختيار ملف CSV'}</span>
              <input
                type="file"
                accept=".csv,text/csv,text/plain"
                style={{ display: 'none' }}
                data-testid="csv-file-input"
                onChange={(e) => void onFilePick(e)}
              />
            </label>

            <label className="qy-cash__field">
              <span>العملة الافتراضية (عند خلو العمود)</span>
              <select value={fallbackCurrency} onChange={(e) => setFallbackCurrency(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.nameAr} ({c.code})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {table !== null ? (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 8,
                  padding: 10,
                  borderRadius: 12,
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                }}
              >
                {(
                  [
                    ['amountCol', 'عمود المبلغ *'],
                    ['dateCol', 'عمود التاريخ'],
                    ['kindCol', 'عمود النوع (دخل/مصروف)'],
                    ['categoryCol', 'عمود التصنيف / البند'],
                    ['currencyCol', 'عمود العملة'],
                    ['noteCol', 'عمود البيان / الملاحظة'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="qy-cash__field">
                    <span style={{ fontSize: '0.76rem' }}>{label}</span>
                    <select value={String(mapping[key])} onChange={(e) => setCol(key, e.target.value)}>
                      <option value="-1">— غير محدد —</option>
                      {headerOptions.map((h, i) => (
                        <option key={`${key}-${i}`} value={String(i)}>
                          {h || `عمود ${String(i + 1)}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  color: '#1e3a5f',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <FileSpreadsheet size={16} aria-hidden="true" />
                  <span>
                    صفوف صالحة: {String(validCandidates.length)} من {String(candidates.length)}
                  </span>
                </span>
              </div>

              <div
                style={{
                  maxHeight: 200,
                  overflowY: 'auto',
                  borderRadius: 12,
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                }}
              >
                {candidates.slice(0, 12).map((row) => (
                  <div
                    key={row.rowIndex}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 10px',
                      borderBottom: '1px solid #f1f5f9',
                      fontSize: '0.8rem',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <strong style={{ color: '#1e3a5f' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            marginInlineEnd: 6,
                            background: !row.valid
                              ? '#ef4444'
                              : row.kind === 'INCOME'
                                ? '#10b981'
                                : '#f59e0b',
                          }}
                          aria-hidden="true"
                        />
                        {row.category}
                      </strong>
                      <span style={{ color: '#64748b', fontSize: '0.74rem' }}>
                        {row.dateIso} · {row.kind === 'INCOME' ? 'دخل' : 'مصروف'}
                        {row.reason !== null ? ` · مرفوض (${row.reason})` : ''}
                      </span>
                    </div>
                    <strong dir="ltr" style={{ color: '#1e3a5f', flexShrink: 0 }}>
                      {row.amountMinor !== null ? formatIn(row.currency, row.amountMinor) : '—'}{' '}
                      {row.currency}
                    </strong>
                  </div>
                ))}
              </div>

              <button
                type="button"
                className="qy-cash__action-btn qy-cash__action-btn--income"
                disabled={validCandidates.length === 0}
                data-testid="csv-import-confirm"
                onClick={() => void runImport()}
              >
                <Check size={17} aria-hidden="true" />
                <span>استيراد {String(validCandidates.length)} حركة الآن</span>
              </button>
            </>
          ) : null}

          {status !== null ? (
            <p className={status.tone === 'error' ? 'qy-cash__error' : 'qy-cash__ok'} role="status">
              {status.text}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
