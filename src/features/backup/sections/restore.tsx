/**
 * Restoring: choose a file, say what opens it, check it, look at what is in it, then swap.
 *
 * The file is read and verified completely before the book is touched, and the previous book is kept in
 * memory so the merchant can undo the swap while he is still on the screen.
 */

import { useState, type ChangeEvent } from 'react';
import { Button, MessageLine, Note, Section, TextField, type Message } from '../../settings/public';
import { useStored } from '../../settings/public';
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
    refresh();
    setMessage({ tone: 'ok', text: s.undone });
  };

  const described = payload === null ? null : describeBook(payload.stores);

  return (
    <Section title={s.restoreTitle} hint={s.restoreExplain} testId="backup-restore">
      <label className="qy-field">
        <span className="qy-label">{s.chooseFile}</span>
        <input
          type="file"
          accept=".qyb,application/octet-stream"
          data-testid="backup-file"
          onChange={(event) => void onFile(event)}
        />
      </label>
      {fileName === '' ? null : (
        <p className="qy-caption" dir="ltr">
          {fileName}
        </p>
      )}

      {summary === null ? null : (
        <div className="qy-card qy-stack" data-testid="backup-summary">
          <p className="qy-caption">
            {s.fileStores}: {summary.stores} · {rowsText(summary.rows)}
          </p>
          <p className="qy-caption">
            {s.fileDate}: <span dir="ltr">{new Date(summary.createdAt).toISOString().slice(0, 10)}</span>
          </p>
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
          <div>
            <Button
              tone="tonal"
              onClick={() => void verify()}
              disabled={busy || secret === ''}
              testId="backup-verify"
            >
              {busy ? s.verifying : s.verify}
            </Button>
          </div>
        </div>
      )}

      {payload === null ? null : (
        <div className="qy-stack qy-card" data-testid="backup-verified">
          <h3>{s.swapTitle}</h3>
          <p className="qy-caption">
            {s.fileStores}: {payload.stores.length} ·{' '}
            {rowsText(
              payload.stores.reduce(
                (total, store) => total + (Array.isArray(store.data) ? store.data.length : 1),
                0,
              ),
            )}
          </p>
          {described === null ? null : (
            <p className="qy-caption">
              {described.name === '' ? '—' : described.name} · {described.currency}
            </p>
          )}
          <p className="qy-warning">{s.swapWarning}</p>
          <label className="qy-notice" style={{ gap: 6, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={confirm}
              data-testid="backup-swap-confirm"
              onChange={(event) => setConfirm(event.target.checked)}
            />
            <span className="qy-label">{s.swapConfirm}</span>
          </label>
          <div>
            <Button tone="rust" onClick={swap} testId="backup-swap">
              {s.swap}
            </Button>
          </div>
        </div>
      )}

      <MessageLine message={message} testId="backup-message" />

      {undo === null ? null : (
        <div>
          <Button tone="tonal" onClick={undoSwap} testId="backup-undo">
            {s.undo}
          </Button>
        </div>
      )}

      <div>
        <Button tone="tonal" onClick={reset} testId="backup-reset">
          {s.chooseFile}
        </Button>
      </div>
      <Note>{s.kotlinNote}</Note>
    </Section>
  );
}
