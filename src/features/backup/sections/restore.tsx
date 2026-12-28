/**
 * Restoring: choose a file, say what opens it, check it, look at what is in it, then swap.
 *
 * The file is read and verified completely before the book is touched, and the previous book is kept in
 * memory so the merchant can undo the swap while he is still on the screen.
 */

import { isoDayOf } from '../../../lib/dates';
import { FileUp, ShieldCheck, TriangleAlert, Undo2 } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import {
  Button,
  CheckboxField,
  MessageLine,
  Note,
  Section,
  TextField,
  useStored,
  type Message,
} from '../../settings/public';
import { refreshAllStores } from '../../../lib/storage';
import { browserBookStorage, describeBook, replaceBook, restoreSnapshot, type BookSnapshot } from '../book';
import {
  BackupRefusal,
  readBackup,
  readSummary,
  type BackupPayload,
  type BackupRefusalCode,
  type BackupSummary,
} from '../container';
import { backupStateStore, recordRestore } from '../state';
import { refusal, rowsText, s } from '../strings';

function codeOf(error: unknown): BackupRefusalCode {
  return error instanceof BackupRefusal ? error.code : 'bad-header';
}

export function RestoreCard({ refresh }: { readonly refresh: () => void }) {
  const [state, writeState] = useStored(backupStateStore);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [fileName, setFileName] = useState('');
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  const [mode, setMode] = useState<'password' | 'recovery'>('password');
  const [secret, setSecret] = useState('');
  const [payload, setPayload] = useState<BackupPayload | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [undo, setUndo] = useState<BookSnapshot | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = (): void => {
    setBytes(null);
    setFileName('');
    setSummary(null);
    setPayload(null);
    setSecret('');
    setConfirm(false);
    setMessage(null);
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    if (file === undefined) return;
    setMessage(null);
    setPayload(null);
    setConfirm(false);
    try {
      const buffer = await file.arrayBuffer();
      const read = new Uint8Array(buffer);
      const head = readSummary(read);
      setBytes(read);
      setFileName(file.name);
      setSummary(head);
    } catch (error) {
      setBytes(null);
      setSummary(null);
      setFileName(file.name);
      setMessage({ tone: 'error', text: refusal[codeOf(error)] });
    }
  };

  const verify = async (): Promise<void> => {
    if (bytes === null || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const read = await readBackup(
        bytes,
        mode === 'password' ? { password: secret } : { recoveryKeyText: secret },
      );
      setPayload(read);
      setSecret('');
      setMessage({ tone: 'ok', text: s.verified });
    } catch (error) {
      setPayload(null);
      setMessage({ tone: 'error', text: refusal[codeOf(error)] });
    } finally {
      setBusy(false);
    }
  };

  const swap = (): void => {
    if (payload === null) return;
    if (!confirm) {
      setMessage({ tone: 'error', text: s.swapConfirm });
      return;
    }
    try {
      const result = replaceBook(browserBookStorage(), payload.stores);
      setUndo(result.previous);
      writeState(recordRestore(state, Date.now()));
      refreshAllStores();
      refresh();
      setMessage({ tone: 'ok', text: s.swapped + ' (' + String(result.written) + ' ' + s.fileStores + ')' });
    } catch (error) {
      setMessage({ tone: 'error', text: refusal[codeOf(error)] });
    }
  };

  const undoSwap = (): void => {
    if (undo === null) return;
    restoreSnapshot(browserBookStorage(), undo);
    setUndo(null);
    refreshAllStores();
    refresh();
    setMessage({ tone: 'ok', text: s.undone });
  };

  const described = payload === null ? null : describeBook(payload.stores);

  return (
    <Section
      title={s.restoreTitle}
      hint={s.restoreExplain}
      icon={<FileUp size={18} />}
      testId="backup-restore"
    >
      <div className="qy-field">
        <span className="qy-field__label">{s.chooseFile}</span>
        <label className="qy-dropzone">
          <input
            type="file"
            className="qy-dropzone__input"
            accept=".qyb,application/octet-stream"
            data-testid="backup-file"
            onChange={(event) => void onFile(event)}
          />
          <FileUp size={22} aria-hidden="true" />
          <span className="qy-dropzone__text" dir="auto">
            {fileName === '' ? s.chooseFileCta : fileName}
          </span>
        </label>
        <span className="qy-field__hint">{s.chooseFileHint}</span>
      </div>

      {/* The counts in a backup's header are a claim about a file nobody has read yet: a download cut to 60% still has a
          header, and printing «جداول 11 صفوف 47» for it makes a dead file look promising for a screen. They appear only
          after the body has been opened and checked; until then the card says what is actually known. */}
      {summary === null ? null : payload === null ? (
        <div className="qy-card qy-card--flat qy-stack" data-testid="backup-summary-unverified">
          <div className="qy-row">
            <span className="qy-muted">{s.fileDate}</span>
            <span className="qy-amount">{isoDayOf(summary.createdAt)}</span>
          </div>
          <p className="qy-caption">
            الملف مقروء من الخارج فقط. اضغط «تحقق» ليُفتح ويُتأكد أنه كامل — بعدها أعرض لك عدد الجداول والصفوف.
          </p>
        </div>
      ) : (
        <div className="qy-card qy-card--flat qy-stack" data-testid="backup-summary">
          <div className="qy-row">
            <span className="qy-muted">{s.fileStores}</span>
            <span className="qy-amount">{summary.stores}</span>
          </div>
          <div className="qy-row">
            <span className="qy-muted">{s.fileRows}</span>
            <span>{rowsText(summary.rows)}</span>
          </div>
          <div className="qy-row">
            <span className="qy-muted">{s.fileDate}</span>
            <span className="qy-amount">{isoDayOf(summary.createdAt)}</span>
          </div>
        </div>
      )}

      {bytes === null ? null : (
        <div className="qy-stack">
          <div className="qy-segmented" role="group" aria-label={s.openWith}>
            <button
              type="button"
              aria-pressed={mode === 'password'}
              data-testid="backup-mode-password"
              onClick={() => setMode('password')}
            >
              {s.withPassword}
            </button>
            <button
              type="button"
              aria-pressed={mode === 'recovery'}
              data-testid="backup-mode-recovery"
              onClick={() => setMode('recovery')}
            >
              {s.withRecovery}
            </button>
          </div>
          <TextField
            label={mode === 'password' ? s.secretPassword : s.secretRecovery}
            value={secret}
            onChange={setSecret}
            type={mode === 'password' ? 'password' : 'text'}
            dir="ltr"
            testId="backup-secret"
          />
          <Button
            tone="tonal"
            block
            icon={<ShieldCheck size={18} aria-hidden="true" />}
            onClick={() => void verify()}
            disabled={busy || secret === ''}
            testId="backup-verify"
          >
            {busy ? s.verifying : s.verify}
          </Button>
        </div>
      )}

      {payload === null ? null : (
        <div className="qy-card qy-card--flat qy-stack" data-testid="backup-verified">
          <h3>{s.swapTitle}</h3>
          <div className="qy-row">
            <span className="qy-muted">{s.fileStores}</span>
            <span className="qy-amount">{payload.stores.length}</span>
          </div>
          <div className="qy-row">
            <span className="qy-muted">{s.fileRows}</span>
            <span>
              {rowsText(
                payload.stores.reduce(
                  (total, store) => total + (Array.isArray(store.data) ? store.data.length : 1),
                  0,
                ),
              )}
            </span>
          </div>
          {described === null ? null : (
            <div className="qy-row">
              <span className="qy-muted">{s.fileName}</span>
              <span>
                {described.name === '' ? '—' : described.name} · {described.currency}
              </span>
            </div>
          )}
          <div className="qy-notice qy-notice--warning">
            <TriangleAlert aria-hidden="true" />
            <div>{s.swapWarning}</div>
          </div>
          <CheckboxField
            label={s.swapConfirm}
            checked={confirm}
            onChange={setConfirm}
            testId="backup-swap-confirm"
          />
          <Button tone="rust" block onClick={swap} testId="backup-swap">
            {s.swap}
          </Button>
        </div>
      )}

      <MessageLine message={message} testId="backup-message" />

      {undo === null ? null : (
        <Button
          tone="tonal"
          block
          icon={<Undo2 size={18} aria-hidden="true" />}
          onClick={undoSwap}
          testId="backup-undo"
        >
          {s.undo}
        </Button>
      )}

      <Button tone="ghost" size="sm" onClick={reset} testId="backup-reset">
        {s.chooseAnother}
      </Button>
      <Note>{s.kotlinNote}</Note>
    </Section>
  );
}
