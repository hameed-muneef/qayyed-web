/**
 * Tells the merchant that the movement is saved and only its receipt photo is not.
 *
 * The book-wide save notice would say the last change was lost, which is wrong here: the row reached the device.
 * This one names the half that failed, so the merchant does not record the movement a second time. It reads the
 * receipts key itself, so a queued retry that lands the photo later takes it away again.
 */
import { AlertTriangle, X } from 'lucide-react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { receiptsStore } from '../features/cashbook/extras';
import { cashbookStore } from '../features/cashbook/store';
import { clearReceiptFailure, receiptFailureReported, subscribeReceiptFailure } from '../lib/receiptNotice';
import { saveHealth, subscribeSaveHealth } from '../lib/saveHealth';
import { writeFailureFor } from '../lib/storage';

export function ReceiptFailureNotice() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const reported = useSyncExternalStore(
    subscribeReceiptFailure,
    receiptFailureReported,
    receiptFailureReported,
  );
  // Any reported write re-renders this notice, so the two checks below are read fresh after a retry.
  const lastWriteAt = useSyncExternalStore(
    subscribeSaveHealth,
    () => saveHealth().at,
    () => null,
  );
  const photoFailedAlone = useMemo(
    () => writeFailureFor(receiptsStore.key) !== null && writeFailureFor(cashbookStore.key) === null,
    [lastWriteAt],
  );

  useEffect(() => {
    const check = (): void => {
      setDialogOpen(document.querySelector('[role="dialog"][aria-modal="true"]') !== null);
    };
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
    };
  }, []);

  if (!reported || !photoFailedAlone || dialogOpen) return null;

  return (
    <aside
      role="alert"
      aria-label="الحركة اتحفظت وصورة الإيصال ما اتحفظتش"
      data-testid="receipt-failure-notice"
      style={{
        position: 'fixed',
        insetBlockStart: 'calc(env(safe-area-inset-top, 0px) + 10px)',
        insetInlineStart: 12,
        insetInlineEnd: 12,
        maxWidth: 520,
        marginInline: 'auto',
        zIndex: 61,
        borderRadius: 16,
        background: '#fff7ed',
        border: '1px solid #fdba74',
        boxShadow: '0 12px 32px rgba(30, 58, 95, 0.18)',
        padding: '12px 14px',
        direction: 'rtl',
        color: '#7c2d12',
        display: 'flex',
        alignItems: 'flex-start',
        gap: 10,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: '#ffedd5',
          color: '#c2410c',
          display: 'inline-grid',
          placeItems: 'center',
          flexShrink: 0,
        }}
      >
        <AlertTriangle size={18} />
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
        <strong style={{ fontSize: '0.88rem', lineHeight: 1.35 }}>
          الحركة اتحفظت على الجهاز، صورة الإيصال ما اتحفظتش
        </strong>
        <span style={{ fontSize: '0.8rem', lineHeight: 1.45 }}>
          مش محتاج تسجّل الحركة تاني. افتح الحركة وارفع الصورة من جديد.
        </span>
      </div>
      <button
        type="button"
        aria-label="إخفاء التنبيه"
        data-testid="receipt-failure-dismiss"
        onClick={() => {
          clearReceiptFailure();
        }}
        style={{
          border: 0,
          background: 'transparent',
          color: 'inherit',
          cursor: 'pointer',
          padding: 4,
          display: 'inline-flex',
          flexShrink: 0,
        }}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </aside>
  );
}
