import { ModulePlaceholder } from '../../components/ModulePlaceholder';

/** Backup, restore and the recovery key. Owned by the settings and backup worker. */
export default function BackupScreen() {
  return (
    <ModulePlaceholder
      titleKey="backup.title"
      purposeKey="backup.purpose"
      items={['backup.items.0', 'backup.items.1', 'backup.items.2', 'backup.items.3']}
      owner="src/features/backup"
      warningKey="backup.notImplemented"
    />
  );
}
