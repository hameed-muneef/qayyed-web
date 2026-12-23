/** Making the encrypted backup: a password, a recovery key shown once, and the file itself. */

import { Copy, Download, KeyRound, TriangleAlert } from 'lucide-react';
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
import { browserBookStorage, describeBook, readBook } from '../book';
import {
  BackupRefusal,
  MIN_PASSWORD,
  writeBackup,
  type BackupPayload,
  type BackupRefusalCode,
} from '../container';
import { saveBytes } from '../download';
import { backupStateStore, recordBackup, type BackupState } from '../state';
import { refusal, s } from '../strings';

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
      if (book.stores.length === 0) {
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
      saveBytes(written.bytes, written.fileName, 'application/octet-stream');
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
      setMessage({ tone: 'ok', text: s.made });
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
