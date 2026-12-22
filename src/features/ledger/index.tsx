import { ModulePlaceholder } from '../../components/ModulePlaceholder';

/** The ledger area. Owned by its feature worker; see src/features/ledger/README.md. */
export default function LedgerScreen() {
  return (
    <ModulePlaceholder
      titleKey="home.title"
      purposeKey="home.purpose"
      items={['home.items.0', 'home.items.1', 'home.items.2', 'home.items.3']}
      owner="src/features/ledger"
    />
  );
}
