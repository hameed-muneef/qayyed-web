import { ModulePlaceholder } from '../../components/ModulePlaceholder';

/** The budgets area. Owned by its feature worker; see src/features/budgets/README.md. */
export default function BudgetsScreen() {
  return (
    <ModulePlaceholder
      titleKey="budgets.title"
      purposeKey="budgets.purpose"
      items={['budgets.items.0', 'budgets.items.1', 'budgets.items.2', 'budgets.items.3']}
      owner="src/features/budgets"
    />
  );
}
