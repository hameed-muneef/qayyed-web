import { ModulePlaceholder } from '../../components/ModulePlaceholder';

/** The debts area. Owned by its feature worker; see src/features/debts/README.md. */
export default function DebtsScreen() {
  return (
    <ModulePlaceholder
      titleKey="debts.title"
      purposeKey="debts.purpose"
      items={['debts.items.0', 'debts.items.1', 'debts.items.2', 'debts.items.3']}
      owner="src/features/debts"
    />
  );
}
