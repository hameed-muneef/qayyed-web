import { Download, FileText, MessageCircle, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { currencyOf } from '../../domain/currencies';
import { formatIn } from '../../domain/money';
import { EXPORT_FOLDER, saveBytes, saveNote } from '../../lib/download';
import { canShareFilesNatively, shareFileNatively } from '../../lib/nativeShare';
import { whatsappPhoneLink } from '../../lib/share';
import { renderReceiptCardPng, type ReceiptCardData } from './receiptCard';
import { generateVoucherPdf } from './voucherPdf';
import './unifiedExport.css';

interface ReceiptShareModalProps {
  readonly open: boolean;
  readonly data: ReceiptCardData | null;
  readonly onClose: () => void;
}

async function tryNativeShareFile(
  blob: Blob,
  fileName: string,
  title: string,
  text: string,
): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  try {
    const file = new File([blob], fileName, { type: 'image/png' });
    if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
      return false;
    }
    await navigator.share({ title, text, files: [file] });
    return true;
  } catch {
    return false;
  }
}

/**
 * Clean RTL modal displaying the offline-rendered PNG Mini Receipt Card ("سند قبض / صرف")
 * with one-tap Save Image, Save A5 PDF Voucher, or Share via WhatsApp.
 */
export function ReceiptShareModal({ open, data, onClose }: ReceiptShareModalProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [fileName, setFileName] = useState<string>('صورة-سند.png');
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!open || data === null) return;
    let cancelled = false;
    setBusy(true);
    setFeedback(null);
    void renderReceiptCardPng(data)
      .then((rendered) => {
        if (cancelled) return;
        setPreviewUrl(rendered.dataUrl);
        setBlob(rendered.blob);
        setFileName(rendered.fileName);
      })
      .catch(() => {
        if (!cancelled) setFeedback('تعذّر تجهيز صورة السند حالياً.');
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, data]);

  if (!open || data === null) return null;

  const curName = currencyOf(data.currency)?.nameAr ?? data.currency;
  const isDebt = data.receiptType === 'debt_receivable' || data.receiptType === 'debt_payable';
  const title =
    data.receiptType === 'receipt'
      ? 'سند قبض'
      : data.receiptType === 'voucher'
        ? 'سند صرف'
        : data.receiptType === 'debt_receivable'
          ? 'إيصال دين'
          : 'إشعار دين';
  const summaryLines = [
    `${title} — ${data.businessName || 'قيّد'}`,
    `المرجع: ${data.reference}`,
    `الطرف: ${data.partyName}`,
    `${isDebt ? 'قيمة الدين' : 'المبلغ'}: ${formatIn(data.currency, data.paidMinor)} ${curName}`,
  ];
  if (data.dueDateIso && data.dueDateIso.trim() !== '') {
    summaryLines.push(`تاريخ الاستحقاق: ${data.dueDateIso.trim()}`);
  }
  if (data.remainingMinor !== undefined && data.remainingMinor !== null) {
    const remAbs = Math.abs(data.remainingMinor);
    summaryLines.push(
      `الرصيد الحالي: ${formatIn(data.currency, remAbs as typeof data.paidMinor)} ${curName}`,
    );
  }
  const summaryText = summaryLines.join('\n');

  // Nothing to hand over yet: say so. A press that does nothing at all reads as a broken button.
  const notReady = (): void => {
    setFeedback(
      busy
        ? 'الصورة لسه تتجهز، جرّب بعد لحظة.'
        : 'ما قدرت أجهّز صورة السند على هذا الجهاز. جرّب «حفظ PDF» أو أعد فتح السند.',
    );
  };

  const handleSave = async (): Promise<void> => {
    if (blob === null) {
      notReady();
      return;
    }
    setFeedback('جارٍ حفظ «' + fileName + '» في مجلد ' + EXPORT_FOLDER + '…');
    const outcome = await saveBytes(new Uint8Array(await blob.arrayBuffer()), fileName, 'image/png');
    setFeedback(saveNote(outcome, 'صورة السند').text);
  };

  const handleSavePdf = async (): Promise<void> => {
    if (pdfBusy) return;
    setPdfBusy(true);
    setFeedback(null);
    try {
      setFeedback('جارٍ تجهيز السند وحفظه في مجلد ' + EXPORT_FOLDER + '…');
      const pdf = await generateVoucherPdf(data);
      const saved = await saveBytes(pdf.bytes, pdf.fileName, 'application/pdf');
      setFeedback(
        saved.ok
          ? saveNote(saved, 'السند بصيغة PDF (A5)').text + ' جاهز للطباعة والمشاركة.'
          : `تعذّر حفظ السند: ${saved.reason ?? 'ما في ملف محفوظ'}.`,
      );
    } catch {
      setFeedback('تعذّر إنشاء ملف PDF للسند حالياً.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleSharePdf = async (): Promise<void> => {
    if (pdfBusy || data === null) return;
    setPdfBusy(true);
    setFeedback(null);
    try {
      const pdf = await generateVoucherPdf(data);
      if (canShareFilesNatively()) {
        const outcome = await shareFileNatively({
          blob: new Blob([new Uint8Array(pdf.bytes)], { type: 'application/pdf' }),
          fileName: pdf.fileName,
          title,
          text: summaryText,
        });
        if (outcome === 'shared') {
          setFeedback('تمت مشاركة «' + pdf.fileName + '».');
          return;
        }
        if (outcome === 'cancelled') return;
      }
      const saved = await saveBytes(pdf.bytes, pdf.fileName, 'application/pdf');
      setFeedback(
        saved.ok
          ? saveNote(saved, 'السند بصيغة PDF (A5)').text + ' جاهز للطباعة والمشاركة.'
          : `تعذّر حفظ السند: ${saved.reason ?? 'ما في ملف محفوظ'}.`,
      );
    } catch {
      setFeedback('تعذّر إنشاء ملف PDF للسند حالياً.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleShareWhatsApp = async (): Promise<void> => {
    if (blob === null) {
      notReady();
      return;
    }
    // On the phone the system chooser takes the file itself, with the same Arabic name it would be saved under. The
    // browser call above only exists in a browser, and a receipt that fell back to a save was never really shared.
    if (canShareFilesNatively()) {
      setFeedback('جارٍ تجهيز «' + fileName + '» للمشاركة…');
      const outcome = await shareFileNatively({ blob, fileName, title, text: summaryText });
      if (outcome === 'shared') {
        setFeedback('تمت مشاركة «' + fileName + '».');
        return;
      }
      if (outcome === 'cancelled') {
        setFeedback(null);
        return;
      }
    }
    const shared = await tryNativeShareFile(blob, fileName, title, summaryText);
    if (shared) {
      setFeedback('تم فتح المشاركة بنجاح.');
      return;
    }
    const outcome = await saveBytes(new Uint8Array(await blob.arrayBuffer()), fileName, 'image/png');
    setFeedback(
      outcome.ok
        ? saveNote(outcome, 'الصورة').text + ' يمكنك إرفاقها الآن في واتساب أو الضغط أدناه لإرسال النص.'
        : `تعذّر حفظ الصورة: ${outcome.reason ?? 'ما في ملف جاهز للإرفاق'}.`,
    );
  };

  return (
    <div
      className="qy-uexp qy-uexp__backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="مشاركة سند صورة وPDF"
      data-testid="receipt-share-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="qy-uexp__panel" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="qy-uexp__top">
          <div className="qy-uexp__handle" aria-hidden="true" />
          <div className="qy-uexp__head">
            <h3 className="qy-uexp__title">{title} — جاهز للطباعة والمشاركة</h3>
            <button type="button" className="qy-uexp__close" onClick={onClose} aria-label="إغلاق">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="qy-uexp__body">
          {busy || previewUrl === null ? (
            <div style={{ padding: 36, textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
              جارٍ تجهيز معاينة السند…
            </div>
          ) : (
            <img
              src={previewUrl}
              alt={title}
              style={{
                width: '100%',
                borderRadius: 16,
                border: '1px solid #e2e8f0',
                display: 'block',
              }}
              data-testid="receipt-card-img"
            />
          )}

          {feedback !== null ? (
            <div className="qy-uexp__note qy-uexp__note--info" role="status">
              {feedback}
            </div>
          ) : null}
        </div>

        <div className="qy-uexp__footer">
          <div className="qy-uexp__actions qy-uexp__actions--pair">
            <button
              type="button"
              className="qy-uexp__btn qy-uexp__btn--save"
              disabled={pdfBusy}
              onClick={() => void handleSavePdf()}
              data-testid="receipt-save-pdf"
            >
              <FileText size={16} aria-hidden="true" />
              <span>{pdfBusy ? 'جارٍ التجهيز…' : 'حفظ سند PDF'}</span>
            </button>
            <button
              type="button"
              className="qy-uexp__btn qy-uexp__btn--save"
              disabled={pdfBusy}
              onClick={() => void handleSharePdf()}
              data-testid="receipt-share-pdf"
            >
              <FileText size={16} aria-hidden="true" />
              <span>مشاركة PDF</span>
            </button>
            <button
              type="button"
              className="qy-uexp__btn qy-uexp__btn--wa"
              disabled={blob === null}
              onClick={() => void handleShareWhatsApp()}
              data-testid="receipt-share-whatsapp"
            >
              <MessageCircle size={16} aria-hidden="true" />
              <span>مشاركة واتساب</span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <button
              type="button"
              className="qy-btn qy-btn--tonal qy-btn--sm"
              disabled={blob === null}
              onClick={handleSave}
              data-testid="receipt-save-device"
            >
              <Download size={14} aria-hidden="true" />
              <span>حفظ كصورة PNG</span>
            </button>

            <a
              href={whatsappPhoneLink(data.partyPhone ?? null, summaryText)}
              target="_blank"
              rel="noreferrer"
              style={{
                fontSize: '0.78rem',
                color: '#6d28d9',
                fontWeight: 700,
                textDecoration: 'none',
              }}
            >
              إرسال نصياً عبر واتساب
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
