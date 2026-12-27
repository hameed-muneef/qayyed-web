/**
 * Backup, restore, export and share.
 *
 * The screen lock and the store hook come from `src/features/settings/public.ts`, the one door the contract
 * allows between features: a second copy of a PIN check is how a lock ends up with two behaviours.
 */

import { Archive, FileSpreadsheet, TriangleAlert } from 'lucide-react';
import { useCallback, useState } from 'react';
import { todayIso } from '../../lib/dates';
import { CsvImportModal } from '../cashbook/CsvImportModal';
import { useCashbook } from '../cashbook/useCashbook';
import { Button, LockGate, useNow, useStored } from '../settings/public';
import { businessStore } from '../settings/store';
import { browserBookStorage, readBook, type BookSnapshot } from './book';
import { AutoCard } from './sections/auto';
import { ExportCard } from './sections/export';
import { RestoreCard } from './sections/restore';
import { ScheduleCard } from './sections/schedule';
import { EraseCard, TablesCard } from './sections/tables';
import { autoBackupStore } from './autoBackup';
import { backupStateStore, staleness } from './state';
import { s } from './strings';

function StateCard() {
  const [state] = useStored(backupStateStore);
  const [auto] = useStored(autoBackupStore);
  const now = useNow(60_000);
  /**
   * The newest backup on this device, whichever card wrote it.
   *
   * The automatic card can have written one an hour ago while this card, which only knows about manual backups, says
   * «لم تُنشئ نسخة بعد». A merchant reads the first line of the screen and concludes he has no backup, so the two are
   * read together here and the answer says which one it was.
   */
  const autoIsNewer =
    auto.lastAt !== null && (state.lastBackupAt === null || auto.lastAt > state.lastBackupAt);
  const effective =
    autoIsNewer && auto.lastAt !== null
      ? {
          ...state,
          lastBackupAt: auto.lastAt,
          lastFileName: auto.lastFileName,
          lastBytes: auto.lastBytes,
          backups: state.backups + 1,
        }
      : state;
  const age = staleness(effective, now);

  const goToRestore = (): void => {
    const card = document.querySelector('[data-testid="backup-restore"]');
    if (card !== null) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  return (
    <section className="qy-card qy-stack" data-testid="backup-state">
      <div className="qy-row">
        <h2 className="qy-section__title">{s.stateTitle}</h2>
        {age.level === 'never' ? null : (
          <span className={'qy-chip' + (age.level === 'ok' ? ' qy-chip--success' : ' qy-chip--warning')}>
            {age.level === 'overdue' ? <TriangleAlert aria-hidden="true" /> : null}
            {age.days === 0 ? s.stateToday : String(age.days) + ' ' + s.stateDay}
          </span>
        )}
      </div>

      {age.level === 'never' ? (
        <div className="qy-empty">
          <span className="qy-empty__icon" aria-hidden="true">
            <Archive size={22} />
          </span>
          <p className="qy-empty__title">{s.stateNever}</p>
          <p className="qy-empty__body">{s.stateNeverBody}</p>
        </div>
      ) : (
        <>
          <div className="qy-row">
            <span className="qy-muted">{s.lastBackup}</span>
            <span data-testid="backup-state-last">
              {age.days === 0 ? s.stateToday : s.stateDays + ' ' + String(age.days) + ' ' + s.stateDay}
            </span>
          </div>
          <div className="qy-row">
            <span className="qy-muted">{s.stateCount}</span>
            <span className="qy-amount">{effective.backups}</span>
          </div>
          {effective.lastFileName === null ? null : (
            <div className="qy-row">
              <span className="qy-muted">{s.stateFileName}</span>
              <span className="qy-code" dir="ltr">
                {effective.lastFileName}
              </span>
            </div>
          )}
          {autoIsNewer ? (
            <div className="qy-notice" data-testid="backup-state-from-auto">
              <div>
                أحدث نسخة على هذا الهاتف هي النسخة التلقائية، في مجلد المستندات. تُستعاد من الأسفل بملفها
                ومفتاح استعادتها.
              </div>
            </div>
          ) : null}
          {autoIsNewer ? (
            <Button tone="tonal" block onClick={goToRestore} testId="backup-state-restore">
              اذهب إلى الاستعادة
            </Button>
          ) : null}
          {age.level === 'due' ? (
            <div className="qy-notice qy-notice--warning">
              <TriangleAlert aria-hidden="true" />
              <div>{s.stateDue}</div>
            </div>
          ) : null}
          {age.level === 'overdue' ? (
            <div className="qy-notice qy-notice--warning">
              <TriangleAlert aria-hidden="true" />
              <div>{s.stateOverdue}</div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

export default function BackupScreen() {
  const [state, writeState] = useStored(backupStateStore);
  const [business] = useStored(businessStore);
  const [snapshot, setSnapshot] = useState<BookSnapshot>(() => readBook(browserBookStorage()));
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvNotice, setCsvNotice] = useState<string | null>(null);
  const cashbook = useCashbook();
  const now = useNow(60_000);

  const refresh = useCallback(() => {
    setSnapshot(readBook(browserBookStorage(), Date.now()));
  }, []);

  return (
    <LockGate>
      {/* The bottom bar reserves its own height, but the voice microphone is raised above it and the last card on this
          screen is the one that hands over the recovery key: it has to clear both, so this screen adds the microphone's
          own clearance on top of the shell's. */}
      <div
        className="qy-stack qy-stack--loose"
        style={{ paddingBlockEnd: 'calc(var(--qy-s-7) + 56px)' }}
        data-testid="backup-screen"
      >
        <p className="qy-page-intro">{s.pageIntro}</p>
        <StateCard />
        <AutoCard />
        <ScheduleCard refresh={refresh} />
        <ExportCard refresh={refresh} />
        <RestoreCard refresh={refresh} />

        <section className="qy-card qy-stack" data-testid="backup-csv-import-card">
          <div className="qy-row">
            <h2
              className="qy-section__title"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
            >
              <FileSpreadsheet size={18} aria-hidden="true" />
              <span>استيراد حركات من Excel / CSV</span>
            </h2>
          </div>
          <p className="qy-caption" style={{ margin: 0 }}>
            انقل سجلاتك السابقة من جداول Excel أو Google Sheets دفعة واحدة إلى الصندوق مع التحقق التلقائي من
            المبالغ والعملات.
          </p>
          {csvNotice !== null ? (
            <p className="qy-cash__ok" role="status" style={{ margin: 0 }}>
              {csvNotice}
            </p>
          ) : null}
          <button
            type="button"
            className="qy-btn qy-btn--tonal"
            data-testid="backup-open-csv-import"
            onClick={() => setCsvOpen(true)}
          >
            <FileSpreadsheet size={16} aria-hidden="true" />
            <span>اختيار ملف CSV للاستيراد</span>
          </button>
        </section>

        <TablesCard snapshot={snapshot} state={state} writeState={writeState} now={now} />
        <EraseCard />

        <CsvImportModal
          open={csvOpen}
          today={todayIso()}
          defaultCurrency={business.defaultCurrency || 'YER'}
          add={cashbook.add}
          onClose={() => setCsvOpen(false)}
          onImported={(count) => {
            setCsvNotice(`تم استيراد ${String(count)} حركة بنجاح إلى الصندوق.`);
            refresh();
          }}
        />
      </div>
    </LockGate>
  );
}
