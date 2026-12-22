import { ModulePlaceholder } from '../../components/ModulePlaceholder';

/** First run. Owned by the settings and backup worker. */
export default function OnboardingScreen() {
  return (
    <ModulePlaceholder
      titleKey="onboarding.title"
      purposeKey="onboarding.purpose"
      items={['onboarding.items.0', 'onboarding.items.1', 'onboarding.items.2', 'onboarding.items.3']}
      owner="src/features/onboarding"
    />
  );
}
