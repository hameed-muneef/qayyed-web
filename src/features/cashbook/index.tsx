import { ModulePlaceholder } from '../../components/ModulePlaceholder';

/** The cashbook area. Owned by its feature worker; see src/features/cashbook/README.md. */
export default function CashbookScreen() {
  return (
    <ModulePlaceholder
      titleKey="cashbook.title"
      purposeKey="cashbook.purpose"
      items={['cashbook.items.0', 'cashbook.items.1', 'cashbook.items.2', 'cashbook.items.3']}
      owner="src/features/cashbook"
    />
  );
}
