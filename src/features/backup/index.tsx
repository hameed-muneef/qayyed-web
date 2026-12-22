/**
 * Backup, restore, export and share.
 *
 * Two things in this screen come from the settings folder: the store hook and the screen lock. Both folders
 * are this worker's, and the lock is deliberately one implementation: a second copy of a PIN check is how a
 * lock ends up with two behaviours. When the contract opens src/components to features, both move there.
 */

import { useCallback, useState } from 'react';
import { t } from '../../i18n';
import { useNow, useStored } from '../settings/hooks';
import { LockGate } from '../settings/lock';
import { browserBookStorage, readBook, type BookSnapshot } from './book';
import { ExportCard } from './sections/export';
import { RestoreCard } from './sections/restore';
import { EraseCard, TablesCard } from './sections/tables';
import { backupStateStore, staleness } from './state';
import { s } from './strings';

function StateCard() {
  const [state] = useStored(backupStateStore);
  const now = useNow(60_000);
  const age = staleness(state, now);
  return (
    <section className="qy-card qy-stack" data-testid="backup-state">
      <h2>{s.stateTitle}</h2>
      {age.level === 'never' ? (
        <p className="qy-warning">{s.stateNever}</p>
      ) : (
        <>
          <p className="qy-caption">
            {age.days === 0 ? s.stateToday : s.stateDays + ' ' + String(age.days) + ' ' + s.stateDay}
            {state.lastFileName === null ? '' : ' · ' + state.lastFileName}
          </p>
          <p className="qy-caption">
            {s.stateCount}: {state.backups}
          </p>
          {age.level === 'due' ? <p className="qy-warning">{s.stateDue}</p> : null}
          {age.level === 'overdue' ? <p className="qy-warning">{s.stateOverdue}</p> : null}
        </>
      )}
    </section>
  );
}

export default function BackupScreen() {
  const [state, writeState] = useStored(backupStateStore);
  const [snapshot, setSnapshot] = useState<BookSnapshot>(() => readBook(browserBookStorage()));
  const now = useNow(60_000);

  const refresh = useCallback(() => {
    setSnapshot(readBook(browserBookStorage(), Date.now()));
  }, []);

  return (
    <LockGate>
      <div className="qy-stack" data-testid="backup-screen">
        <div className="qy-stack" style={{ gap: 4 }}>
          <h2>{t('backup.title')}</h2>
          <p className="qy-caption">{s.pageIntro}</p>
        </div>
        <StateCard />
        <ExportCard refresh={refresh} />
        <RestoreCard refresh={refresh} />
        <TablesCard snapshot={snapshot} state={state} writeState={writeState} now={now} />
        <EraseCard />
      </div>
    </LockGate>
  );
}
