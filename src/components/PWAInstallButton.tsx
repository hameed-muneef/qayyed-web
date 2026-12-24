import { CheckCircle2, Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../lib/pwa';

/**
 * In-app PWA install prompt ("تثبيت تطبيق قيّد").
 * Automatically hides when already running in standalone mode unless `showStatus` is set,
 * triggers native install on Android/Desktop Chromium, and offers an Arabic step-by-step guide
 * on iOS Safari or browsers without a deferred prompt.
 */
export function PWAInstallButton({
  compact = false,
  showStatus = false,
}: {
  readonly compact?: boolean;
  readonly showStatus?: boolean;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    if (!showStatus) return null;
    return (
      <div
        data-testid="pwa-installed-status"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          fontSize: '0.84rem',
          fontWeight: 700,
          color: '#047857',
        }}
      >
        <CheckCircle2 size={16} aria-hidden="true" />
        <span>التطبيق مثبّت بالفعل ويعمل بالكامل بدون إنترنت.</span>
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        className={compact ? 'qy-btn qy-btn--tonal qy-btn--sm' : 'qy-btn qy-btn--primary'}
        data-testid="pwa-install-btn"
        onClick={() => void install()}
      >
        <Download size={15} aria-hidden="true" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          className={compact ? 'qy-btn qy-btn--tonal qy-btn--sm' : 'qy-btn qy-btn--tonal'}
          data-testid="pwa-ios-guide-btn"
          onClick={() => setShowIOSGuide(true)}
        >
          <Smartphone size={15} aria-hidden="true" />
          <span>تثبيت على آيفون</span>
        </button>

        {showIOSGuide ? (
          <div
            className="qy-uexp qy-uexp__backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="تثبيت تطبيق قيّد على آيفون"
            onClick={() => setShowIOSGuide(false)}
          >
            <div className="qy-uexp__panel" style={{ maxWidth: 400 }} onClick={(e) => e.stopPropagation()}>
              <div className="qy-uexp__top">
                <div className="qy-uexp__handle" aria-hidden="true" />
                <div className="qy-uexp__head">
                  <h3 className="qy-uexp__title">تثبيت قيّد على الشاشة الرئيسية</h3>
                  <button
                    type="button"
                    className="qy-uexp__close"
                    aria-label="إغلاق"
                    onClick={() => setShowIOSGuide(false)}
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="qy-uexp__body">
                <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.7, color: '#334155' }}>
                  1. اضغط على زر <strong>المشاركة (Share)</strong> أسفل متصفح Safari.
                  <br />
                  2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
                  <br />
                  3. اضغط <strong>إضافة</strong> ليفتح قيّد كتطبيق مستقل ويعمل بدون إنترنت.
                </p>
              </div>
              <div className="qy-uexp__footer">
                <button
                  type="button"
                  className="qy-uexp__btn qy-uexp__btn--save"
                  style={{ gridColumn: '1 / -1' }}
                  onClick={() => setShowIOSGuide(false)}
                >
                  حسناً
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  if (showStatus) {
    return (
      <p
        data-testid="pwa-manual-guide"
        style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.65, color: 'var(--qy-ink-muted, #475569)' }}
      >
        التطبيق مهيّأ للعمل أوفلاين (PWA). لتثبيته كأيقونة على جهازك، افتح قائمة المتصفح واختر{' '}
        <strong>«تثبيت التطبيق»</strong> أو <strong>«إضافة إلى الشاشة الرئيسية»</strong>.
      </p>
    );
  }

  return null;
}

/** Non-intrusive offline badge shown only when the browser goes offline. */
export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div
      role="status"
      data-testid="offline-indicator"
      style={{
        position: 'fixed',
        bottom: 'calc(var(--qy-nav-h, 72px) + 12px)',
        insetInlineStart: 14,
        zIndex: 55,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '6px 12px',
        borderRadius: 10,
        background: '#1e3a5f',
        color: '#ffffff',
        fontSize: '0.76rem',
        fontWeight: 700,
        boxShadow: '0 6px 20px rgba(15, 23, 42, 0.22)',
      }}
    >
      <WifiOff size={14} aria-hidden="true" />
      <span>وضع بدون إنترنت — البيانات محفوظة محلياً</span>
    </div>
  );
}
