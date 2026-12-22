/** Taking the book out as files: a CSV per table, the whole book as JSON, and the erase-everything card. */

import { useState } from 'react';
import { Button, MessageLine, Note, Section, TextField, type Message } from '../../settings/public';
import { browserBookStorage, describeBook, eraseBook, type BookSnapshot } from '../book';
import { saveBytes, shareOrSave, textBytes } from '../download';
import { bookFile, fileNameForTable, tablesOf, type TableExport } from '../export';
import { recordExport, type BackupState } from '../state';
import { rowsText, s } from '../strings';

export function TablesCard({
  snapshot,
  state,
  writeState,
  now,
}: {
  readonly snapshot: BookSnapshot;
  readonly state: BackupState;
  readonly writeState: (next: BackupState) => void;
  readonly now: number;
}) {
  const [message, setMessage] = useState<Message | null>(null);
  const tables = tablesOf(snapshot);

  const download = (table: TableExport): void => {
    saveBytes(textBytes(table.csv), fileNameForTable(table.slug, now), 'text/csv;charset=utf-8');
    writeState(recordExport(state, now));
    setMessage({ tone: 'ok', text: s.exported + ' ' + table.title });
  };

  const share = async (table: TableExport): Promise<void> => {
    const outcome = await shareOrSave(
      textBytes(table.csv),
      fileNameForTable(table.slug, now),
      'text/csv;charset=utf-8',
      table.title,
    );
    if (outcome === 'cancelled') return;
    writeState(recordExport(state, now));
    setMessage({ tone: 'ok', text: s.exported + ' ' + table.title });
  };

  const downloadBook = (): void => {
    const file = bookFile(snapshot, describeBook(snapshot.stores), now);
    saveBytes(textBytes(file.json), file.fileName, 'application/json');
    writeState(recordExport(state, now));
    setMessage({ tone: 'ok', text: s.exported + ' ' + file.fileName });
  };

  return (
    <Section title={s.exportTablesTitle} hint={s.exportTablesExplain} testId="backup-tables">
      {tables.length === 0 ? (
        <p className="qy-caption">{s.noTables}</p>
      ) : (
        <ul className="qy-stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {tables.map((table) => (
            <li
              key={table.key}
              className="qy-stack"
              style={{ gap: 6 }}
              data-testid={'backup-table-' + table.slug}
            >
              <div className="qy-notice" style={{ justifyContent: 'space-between' }}>
                <strong>{table.title}</strong>
                <span className="qy-caption">
                  {rowsText(table.rows)}
                  {table.skipped === 0 ? '' : ' · ' + String(table.skipped) + ' ' + s.skipped}
                </span>
              </div>
              <div className="qy-notice" style={{ gap: 8 }}>
                <Button tone="tonal" onClick={() => download(table)} testId={'backup-download-' + table.slug}>
                  {s.download}
                </Button>
                <Button tone="tonal" onClick={() => void share(table)} testId={'backup-share-' + table.slug}>
                  {s.share}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button tone="tonal" onClick={downloadBook} testId="backup-export-json">
          {s.exportJson}
        </Button>
      </div>
      {snapshot.unreadable.length === 0 ? null : (
        <p className="qy-warning">
          {s.unreadableWarning} <span dir="ltr">{snapshot.unreadable.join(' · ')}</span>
        </p>
      )}
      <MessageLine message={message} testId="backup-tables-message" />
      <Note tone="warn">{s.exportJsonWarning}</Note>
    </Section>
  );
}

export function EraseCard() {
  const [word, setWord] = useState('');
  const [message, setMessage] = useState<Message | null>(null);

  const run = (): void => {
    if (word.trim() !== 'حذف') {
      setMessage({ tone: 'error', text: s.eraseWrong });
      return;
    }
    const removed = eraseBook(browserBookStorage());
    setMessage({ tone: 'ok', text: s.erased + ' (' + String(removed) + ')' });
    location.hash = '#/';
    location.reload();
  };

  return (
    <Section title={s.eraseTitle} hint={s.eraseExplain} testId="backup-erase">
      <TextField label={s.eraseWord} value={word} onChange={setWord} testId="backup-erase-word" />
      <MessageLine message={message} testId="backup-tables-message" />
      <div>
        <Button tone="rust" onClick={run} testId="backup-erase-run">
          {s.erase}
        </Button>
      </div>
    </Section>
  );
}
