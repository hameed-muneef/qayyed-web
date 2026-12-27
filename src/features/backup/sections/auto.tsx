/**
 * The automatic backup card: switched on here, and its last run shown here.
 *
 * The merchant's question is "when was the last one, and can I get it off the phone", so the card answers those two and
 * nothing else. It also shows the recovery key that opens the automatic files, because that key is the only way in: the
 * app does not keep his password on the device, and a key he cannot see is a file he cannot open after losing the phone.
 */

import { CalendarClock, Check, Copy, KeyRound, Play, Share2, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { shareFileNatively } from '../../../lib/nativeShare';
import { Button, MessageLine, Section, useStored, type Message } from '../../settings/public';
import {
  AUTO_ENTRY_THRESHOLD,
  AUTO_INTERVAL_HOURS,
  AUTO_REFUSAL,
  autoBackupStore,
  disableAutoBackup,
  enableAutoBackup,
  recordAutoBackup,
  recordAutoError,
  runAutoBackup,
} from '../autoBackup';
import { documentsAutoFs } from '../autoFs';
import { autoBackupSupported } from '../autoRunner';
import { browserBookStorage, readBook } from '../book';

function whenAr(ms: number | null): string {
  if (ms === null) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return String(ms);
  }
}

function sizeAr(bytes: number): string {
  if (bytes < 1024) return String(bytes) + ' بايت';
  if (bytes < 1024 * 1024) return String(Math.round(bytes / 1024)) + ' ك.ب';
  return (bytes / (1024 * 1024)).toFixed(1) + ' م.ب';
}

export function AutoCard() {
  const [state, writeState] = useStored(autoBackupStore);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [justEnabled, setJustEnabled] = useState(false);
  const keyPanel = useRef<HTMLDivElement | null>(null);
  const supported = autoBackupSupported();

  // The key is the only way into these files, so the moment it appears it is brought into view: a warning below the fold
  // is a warning the merchant never reads.
  useEffect(() => {
    if (!justEnabled) return;
    keyPanel.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [justEnabled]);

  /**
   * Write one file now. It takes the state as an argument because switching it on writes the first file in the same
   * breath, and the store read here would still be the one from before the switch.
   */
  const runWith = async (next: typeof state): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const now = Date.now();
    const book = readBook(browserBookStorage(), now);
    try {
      const outcome = await runAutoBackup({
        fs: documentsAutoFs(),
        state: next,
        now,
        rowCount: book.rowCount,
      });
      if (outcome.ok) {
        writeState(
          recordAutoBackup(
            next,
            {
              fileName: outcome.fileName,
              bytes: outcome.bytes,
              rowCount: outcome.rowCount,
              rowCountNow: book.rowCount,
            },
            now,
          ),
        );
        setMessage({ tone: 'ok', text: 'كُتبت نسخة تلقائية: ' + outcome.fileName });
      } else {
        if (outcome.reason === 'write-failed') {
          writeState(recordAutoError(next, outcome.message ?? '', now));
        }
        setMessage({ tone: 'error', text: outcome.message ?? AUTO_REFUSAL.writeFailed });
      }
    } finally {
      setBusy(false);
    }
  };

  const turnOn = async (): Promise<void> => {
    const now = Date.now();
    const next = await enableAutoBackup(state, now);
    writeState(next.state);
    setShowKey(true);
    setJustEnabled(true);
    setMessage(null);
    // The first file is written now, so the merchant is not left waiting for a later open to find out it works.
    await runWith(next.state);
  };

  const runNow = async (): Promise<void> => {
    await runWith(state);
  };

  const copyKey = async (): Promise<void> => {
    if (state.keyText === null) return;
    try {
      await navigator.clipboard.writeText(state.keyText);
      setMessage({ tone: 'ok', text: 'نُسخ المفتاح. الصقه في مكان آمن الآن.' });
    } catch {
      setMessage({ tone: 'error', text: 'تعذّر النسخ من هذا الجهاز. اكتب المفتاح بيدك من الشاشة.' });
    }
  };

  const shareNewest = async (): Promise<void> => {
    if (state.lastFileName === null) return;
    setBusy(true);
    try {
      const bytes = await documentsAutoFs().readFile(state.lastFileName);
      const copy = new Uint8Array(bytes.length);
      copy.set(bytes);
      const file = new File([copy.buffer], state.lastFileName, { type: 'application/octet-stream' });
      const outcome = await shareFileNatively({
        blob: file,
        fileName: state.lastFileName,
        title: 'نسخة احتياطية مشفّرة — قيّد',
        text: 'نسخة احتياطية تلقائية من قيّد. تُفتح بمفتاح الاستعادة المحفوظ عندك.',
      });
      if (outcome === 'shared') setMessage({ tone: 'ok', text: 'تمت مشاركة النسخة.' });
      else if (outcome === 'unsupported') {
        setMessage({ tone: 'error', text: 'هذا الجهاز لا يشارك ملفات من التطبيق.' });
      } else if (outcome === 'failed') {
        setMessage({ tone: 'error', text: 'تعذّرت المشاركة. الملف ما زال على الجهاز.' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="نسخة احتياطية تلقائية على هذا الهاتف"
      hint={
        'تُكتب في مجلد التطبيق نفسه عند فتح التطبيق، وبعد ' +
        String(AUTO_ENTRY_THRESHOLD) +
        ' حركة جديدة، وكل ' +
        String(AUTO_INTERVAL_HOURS) +
        ' ساعة. تُحفظ آخر ٥ نسخ، والأقدم تُحذف.'
      }
      icon={<CalendarClock size={18} />}
      testId="backup-auto"
    >
      {!supported ? (
        <div className="qy-notice">
          <div>النسخ التلقائي يعمل داخل تطبيق الهاتف فقط؛ في المتصفح استخدم «أنشئ النسخة» أعلاه.</div>
        </div>
      ) : (
        <>
          {justEnabled && state.keyText !== null ? (
            <div className="qy-card qy-card--flat qy-stack" data-testid="backup-auto-key-once" ref={keyPanel}>
              <h3>
                <KeyRound size={16} aria-hidden="true" /> احفظ مفتاح الاستعادة الآن
              </h3>
              <div className="qy-notice qy-notice--warning">
                <TriangleAlert aria-hidden="true" />
                <div>
                  هذه الملفات تُفتح بهذا المفتاح وحده: التطبيق لا يحفظ كلمة سرك على الجهاز. لو ضاع الهاتف ولم
                  يكن المفتاح معك، لا تُفتح النسخ التلقائية.
                </div>
              </div>
              <code className="qy-key" dir="ltr">
                <span data-testid="backup-auto-key-once-text">{state.keyText}</span>
              </code>
              <div className="qy-actions">
                <Button
                  tone="tonal"
                  size="sm"
                  icon={<Copy size={16} aria-hidden="true" />}
                  onClick={() => void copyKey()}
                  testId="backup-auto-key-copy"
                >
                  انسخ المفتاح
                </Button>
                <Button
                  size="sm"
                  icon={<Check size={16} aria-hidden="true" />}
                  onClick={() => setJustEnabled(false)}
                  testId="backup-auto-key-saved"
                >
                  كتبته في مكان آمن
                </Button>
              </div>
            </div>
          ) : null}

          <div className="qy-row">
            <span className="qy-muted">آخر نسخة تلقائية</span>
            <span data-testid="backup-auto-last">{whenAr(state.lastAt)}</span>
          </div>
          {state.lastFileName === null ? null : (
            <div className="qy-row">
              <span className="qy-muted">الملف</span>
              <span className="qy-code" dir="ltr">
                {state.lastFileName} · {sizeAr(state.lastBytes)}
              </span>
            </div>
          )}
          {state.lastError === null ? null : (
            <div className="qy-notice qy-notice--warning">
              <TriangleAlert aria-hidden="true" />
              <div>آخر محاولة ما نجحتش ({whenAr(state.lastErrorAt)}). النسخة السابقة ما زالت على الجهاز.</div>
            </div>
          )}
          <MessageLine message={message} testId="backup-auto-message" />

          <Button
            block
            tone={state.enabled ? 'tonal' : 'primary'}
            icon={<Play size={18} aria-hidden="true" />}
            onClick={() => {
              if (state.enabled) {
                writeState(disableAutoBackup(state, Date.now()));
                setMessage({ tone: 'info', text: 'أُوقف النسخ التلقائي. النسخ المحفوظة ما زالت على الجهاز.' });
              } else {
                void turnOn();
              }
            }}
            disabled={busy}
            testId="backup-auto-toggle"
          >
            {state.enabled ? 'إيقاف النسخ التلقائي' : 'تشغيل النسخ التلقائي'}
          </Button>

          {state.enabled ? (
            <>
              <Button
                block
                tone="tonal"
                icon={<Play size={17} aria-hidden="true" />}
                onClick={() => void runNow()}
                disabled={busy}
                testId="backup-auto-now"
              >
                {busy ? 'جارٍ الكتابة…' : 'اكتب نسخة الآن'}
              </Button>
              {state.lastFileName === null ? null : (
                <Button
                  block
                  tone="tonal"
                  icon={<Share2 size={17} aria-hidden="true" />}
                  onClick={() => void shareNewest()}
                  disabled={busy}
                  testId="backup-auto-share"
                >
                  مشاركة أحدث نسخة (إلى Drive أو الملفات)
                </Button>
              )}
              {state.keyText === null ? null : (
                <div className="qy-card qy-card--flat qy-stack">
                  <h3>
                    <KeyRound size={16} aria-hidden="true" /> مفتاح استعادة النسخ التلقائية
                  </h3>
                  <div className="qy-notice qy-notice--warning">
                    <TriangleAlert aria-hidden="true" />
                    <div>
                      هذه الملفات تُفتح بمفتاح الاستعادة، لا بكلمة السر: التطبيق لا يحفظ كلمة سرك على الجهاز.
                      احفظ المفتاح في مكان آمن — بدونه لا يُفتح الملف بعد ضياع الهاتف.
                    </div>
                  </div>
                  <code className="qy-key" dir="ltr">
                    <span data-testid="backup-auto-key">
                      {showKey ? state.keyText : state.keyText.slice(0, 5) + '…'}
                    </span>
                  </code>
                  <div className="qy-actions">
                    <Button
                      tone="tonal"
                      size="sm"
                      icon={<Copy size={16} aria-hidden="true" />}
                      onClick={() => void copyKey()}
                      testId="backup-auto-key-copy-again"
                    >
                      انسخ المفتاح
                    </Button>
                    <Button
                      tone="tonal"
                      size="sm"
                      onClick={() => setShowKey(!showKey)}
                      testId="backup-auto-key-toggle"
                    >
                      {showKey ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
                    </Button>
                  </div>
                </div>
              )}
            </>
          ) : null}
        </>
      )}
    </Section>
  );
}
