/**
 * Tells the merchant when the last write did not reach the device.
 *
 * The storage edge keeps the value in memory and never throws, so without this the screen would show a row that
 * looks saved and is gone after a restart. The notice stays until a later write lands, because a failure that
 * clears itself is a failure the merchant never learns about.
 */
import { AlertTriangle, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { saveHealth, subscribeSaveHealth } from '../lib/saveHealth';

export function SaveFailureNotice() {
  const health = useSyncExternalStore(subscribeSaveHealth, saveHealth, saveHealth);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  // A sheet over the screen carries its own error where the merchant is looking, and this notice would sit on its
  // title and close control. It steps aside while a dialog is up and comes back when the dialog goes.
  const [dialogOpen, setDialogOpen] = useState(false);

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

  if (!health.failed || dialogOpen) return null;
  // A refused write never reached the device, and it is refused on purpose: the book could not be read.
  const refused = (health.message ?? '').startsWith('refused:');
  if (dismissedAt !== null && health.at !== null && dismissedAt >= health.at) return null;

  return (
    <aside
      role="alert"
      aria-label="تعذّر حفظ آخر تغيير"
      data-testid="save-failure-notice"
      style={{
        position: 'fixed',
        // At the top, not above the bar: an entry sheet keeps its save button at the bottom, and a notice there
        // would sit on the very control the merchant has to press to retry.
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
          {refused ? 'الدفتر على الجهاز غير مقروء — ما اتسجلش التغيير' : 'آخر تغيير ما اتسجلش على الجهاز'}
        </strong>
        <span style={{ fontSize: '0.8rem', lineHeight: 1.45 }}>
          {refused
            ? 'الملف موجود، لكن محتواه ما انقدرش يتقرأ، فما نكتبش فوقه. استعد نسخة احتياطية أو أعد المحاولة.'
            : 'الشاشة بتعرضه، لكنه مش محفوظ. جرّب تحفظه تاني قبل ما تقفل التطبيق.'}
        </span>
      </div>
      <button
        type="button"
        aria-label="إخفاء التنبيه"
        data-testid="save-failure-dismiss"
        onClick={() => {
          setDismissedAt(health.at ?? Date.now());
        }}
        style={{
          border: 0,
          background: 'transparent',
          color: '#9a3412',
          cursor: 'pointer',
          padding: 2,
          flexShrink: 0,
        }}
      >
        <X size={16} />
      </button>
    </aside>
  );
}
