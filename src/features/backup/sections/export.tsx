/** Making the encrypted backup: a password, a recovery key shown once, and the file itself. */

import { Copy, Download, KeyRound, Share2, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  CheckboxField,
  MessageLine,
  Section,
  TextField,
  useStored,
  type Message,
} from '../../settings/public';
import { backupRefusalFor, browserBookStorage, describeBook, readBook } from '../book';
import {
  BackupRefusal,
  MIN_PASSWORD,
  writeBackup,
  type BackupPayload,
  type BackupRefusalCode,
} from '../container';
import { saveBytes } from '../download';
import { saveNote } from '../../../lib/download';
import { backupStateStore, recordBackup, type BackupState } from '../state';
import { refusal, s } from '../strings';
import { canShareFilesNatively, shareFileNatively } from '../../../lib/nativeShare';

function codeOf(error: unknown): BackupRefusalCode {
  return error instanceof BackupRefusal ? error.code : 'bad-header';
}

export function ExportCard({ refresh }: { readonly refresh: () => void }) {
  const [state, writeState] = useStored(backupStateStore);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [lastFile, setLastFile] = useState<{ readonly bytes: Uint8Array; readonly fileName: string } | null>(
    null,
  );
  const [skipped, setSkipped] = useState<readonly string[]>(() => readBook(browserBookStorage()).unreadable);
  const [acknowledged, setAcknowledged] = useState(false);

  const make = async (): Promise<void> => {
    if (busy) return;
    if (password.length < MIN_PASSWORD) {
      setMessage({ tone: 'error', text: s.passwordShort });
      return;
    }
    if (password !== repeat) {
      setMessage({ tone: 'error', text: s.passwordMismatch });
      return;
    }
    setBusy(true);
    setMessage(null);
    setRecoveryKey(null);
    setAcknowledged(false);
    try {
      const now = Date.now();
      const book = readBook(browserBookStorage(), now);
      setSkipped(book.unreadable);
      // A backup that silently leaves out a table is worse than no backup: it looks like a complete copy of his book
      // and restores as one. The file is refused, and the tables that could not be read are named.
      const refusalCode = backupRefusalFor(book);
      if (refusalCode === 'unreadable') {
        setMessage({ tone: 'error', text: s.unreadableRefusal });
        return;
      }
      if (refusalCode === 'empty') {
        setMessage({ tone: 'error', text: refusal['empty-payload'] });
        return;
      }
      const payload: BackupPayload = {
        format: 'qybook/1',
        app: 'qayyed-web/' + __APP_VERSION__,
        createdAt: now,
        business: describeBook(book.stores),
        stores: book.stores,
      };
      const written = await writeBackup(payload, { password, producer: 'qayyed-web/' + __APP_VERSION__ });
      // Awaited, because «نُزّلت النسخة» is a claim about the device: if the write failed, the screen says so and the
      // share button stays the way to get the file out.
      const saved = await saveBytes(written.bytes, written.fileName, 'application/octet-stream');
      setLastFile({ bytes: written.bytes, fileName: written.fileName });
      const next: BackupState = recordBackup(
        state,
        {
          fileName: written.fileName,
          bytes: written.bytes.length,
          storeCount: written.storeCount,
          rowCount: written.rowCount,
        },
        now,
      );
      writeState(next);
      setRecoveryKey(written.recoveryKeyText);
      setPassword('');
      setRepeat('');
      setMessage(
        saved.ok
          ? { tone: 'ok', text: s.made + ' ' + saveNote(saved, 'ملف النسخة الاحتياطية').text }
          : {
              tone: 'error',
              text:
                'تعذّر حفظ ملف النسخة الاحتياطية على هذا الجهاز: ' +
                (saved.reason ?? 'ما في ملف محفوظ') +
                '. الملف جاهز للمشاركة أو الرفع من الأزرار أدناه.',
            },
      );
      refresh();
    } catch (error) {
      setMessage({ tone: 'error', text: refusal[codeOf(error)] });
    } finally {
      setBusy(false);
    }
  };

  const copy = (): void => {
    if (recoveryKey === null) return;
    const clipboard = navigator.clipboard;
    if (clipboard === undefined) return;
    void clipboard.writeText(recoveryKey).then(
      () => setMessage({ tone: 'info', text: s.recoveryCopied }),
      () => setMessage({ tone: 'info', text: s.recoveryTitle }),
    );
  };

  const shareToDrive = async (): Promise<void> => {
    if (lastFile === null) return;
    const copyBytes = new Uint8Array(lastFile.bytes.length);
    copyBytes.set(lastFile.bytes);
    const file = new File([copyBytes.buffer], lastFile.fileName, { type: 'application/octet-stream' });
    if (canShareFilesNatively()) {
      const outcome = await shareFileNatively({
        blob: file,
        fileName: lastFile.fileName,
        title: 'نسخة احتياطية مشفّرة — قيّد',
        text: 'احفظ النسخة الاحتياطية المشفّرة على حسابك الخاص.',
      });
      if (outcome === 'shared') {
        setMessage({ tone: 'ok', text: 'تمت مشاركة ملف النسخة الاحتياطية بنجاح.' });
        return;
      }
      if (outcome === 'cancelled') return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: 'نسخة احتياطية مشفّرة — قيّد',
            text: 'اختر Google Drive أو الملفات لحفظ النسخة الاحتياطية المشفّرة على حسابك الخاص.',
            files: [file],
          });
          setMessage({ tone: 'ok', text: 'تمت مشاركة ملف النسخة الاحتياطية بنجاح.' });
          return;
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        // browser rejected file share -> fallback to direct download
      }
    }
    saveBytes(lastFile.bytes, lastFile.fileName, 'application/octet-stream');
    setMessage({
      tone: 'info',
      text: 'تم تنزيل ملف النسخة المشفّرة؛ يمكنك رفعه مباشرة إلى Google Drive من مدير الملفات.',
    });
  };

  return (
    <Section
      title={s.exportTitle}
      hint={s.exportExplain}
      icon={<KeyRound size={18} />}
      testId="backup-export"
    >
      <TextField
        label={s.password}
        hint={s.passwordHint}
        value={password}
        onChange={setPassword}
        type="password"
        dir="ltr"
        testId="backup-password"
      />
      <TextField
        label={s.passwordRepeat}
        value={repeat}
        onChange={setRepeat}
        type="password"
        dir="ltr"
        testId="backup-password-repeat"
      />
      {skipped.length === 0 ? null : (
        <div className="qy-notice qy-notice--warning">
          <TriangleAlert aria-hidden="true" />
          <div>
            {s.unreadableWarning} <span dir="ltr">{skipped.join(' · ')}</span>
          </div>
        </div>
      )}
      <MessageLine message={message} testId="backup-message" />
      <Button
        block
        icon={<Download size={18} aria-hidden="true" />}
        onClick={() => void make()}
        disabled={busy}
        testId="backup-make"
      >
        {busy ? s.making : s.makeBackup}
      </Button>

      {lastFile !== null ? (
        <Button
          block
          tone="tonal"
          icon={<Share2 size={17} aria-hidden="true" />}
          onClick={() => void shareToDrive()}
          testId="backup-share-drive"
        >
          مشاركة إلى Google Drive أو الملفات
        </Button>
      ) : null}

      {recoveryKey === null ? null : (
        <div className="qy-card qy-card--flat qy-stack" data-testid="backup-recovery">
          <h3>{s.recoveryTitle}</h3>
          <div className="qy-notice qy-notice--warning">
            <TriangleAlert aria-hidden="true" />
            <div>{s.recoveryOnce}</div>
          </div>
          <code className="qy-key" dir="ltr">
            <span data-testid="backup-recovery-key">{recoveryKey}</span>
          </code>
          <div className="qy-actions">
            <Button
              tone="tonal"
              size="sm"
              icon={<Copy size={16} aria-hidden="true" />}
              onClick={copy}
              testId="backup-recovery-copy"
            >
              {s.recoveryCopy}
            </Button>
          </div>
          <CheckboxField
            label={s.recoveryAck}
            checked={acknowledged}
            onChange={setAcknowledged}
            testId="backup-recovery-ack"
          />
        </div>
      )}
    </Section>
  );
}
