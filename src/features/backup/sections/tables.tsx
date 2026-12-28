/** Taking the book out as files: a CSV per table, the whole book as JSON, and the erase-everything card. */

import { Download, FileJson, Share2, Trash2, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  EmptyState,
  MessageLine,
  Note,
  Section,
  TextField,
  type Message,
} from '../../settings/public';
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
    if (outcome === 'failed') {
      setMessage({ tone: 'error', text: 'ما قدرت أحفظ الملف على جهازك. جرّب زر المشاركة بدلاً منه.' });
      return;
    }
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
    <Section
      title={s.exportTablesTitle}
      hint={s.exportTablesExplain}
      icon={<FileJson size={18} />}
      testId="backup-tables"
    >
      {tables.length === 0 ? (
        <EmptyState icon={<FileJson size={22} />} title={s.noTables} body={s.noTablesBody} />
      ) : (
        <ul className="qy-stack qy-list-plain">
          {tables.map((table) => (
            <li
              key={table.key}
              className="qy-card qy-card--flat qy-stack"
              data-testid={'backup-table-' + table.slug}
            >
              <div className="qy-row">
                <strong>{table.title}</strong>
                <span className="qy-chip">
                  {rowsText(table.rows)}
                  {table.skipped === 0 ? '' : ' · ' + String(table.skipped) + ' ' + s.skipped}
                </span>
              </div>
              <div className="qy-actions">
                <Button
                  tone="tonal"
                  size="sm"
                  icon={<Download size={16} aria-hidden="true" />}
                  onClick={() => download(table)}
                  testId={'backup-download-' + table.slug}
                >
                  {s.download}
                </Button>
                <Button
                  tone="tonal"
                  size="sm"
                  icon={<Share2 size={16} aria-hidden="true" />}
                  onClick={() => void share(table)}
                  testId={'backup-share-' + table.slug}
                >
                  {s.share}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Button
        tone="tonal"
        block
        icon={<FileJson size={18} aria-hidden="true" />}
        onClick={downloadBook}
        testId="backup-export-json"
      >
        {s.exportJson}
      </Button>
      {snapshot.unreadable.length === 0 ? null : (
        <div className="qy-notice qy-notice--warning">
          <TriangleAlert aria-hidden="true" />
          <div>
            {s.unreadableWarning} <span dir="ltr">{snapshot.unreadable.join(' · ')}</span>
          </div>
        </div>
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

  const armed = word.trim() === 'حذف';

  return (
    <Section title={s.eraseTitle} hint={s.eraseExplain} icon={<Trash2 size={18} />} testId="backup-erase">
      <TextField label={s.eraseWord} value={word} onChange={setWord} testId="backup-erase-word" />
      <MessageLine message={message} testId="backup-tables-message" />
      <Button
        tone="rust"
        block
        disabled={!armed}
        icon={<Trash2 size={18} aria-hidden="true" />}
        onClick={run}
        testId="backup-erase-run"
      >
        {s.erase}
      </Button>
      <Note tone="warn">{s.eraseHint}</Note>
    </Section>
  );
}
