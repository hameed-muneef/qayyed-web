import { AppShell } from './app/AppShell';
import { FirstRunRedirect } from './app/FirstRunRedirect';
import { RouterProvider } from './app/router';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SettingsRuntime } from './features/settings/runtime';

export default function App() {
  return (
    <ErrorBoundary>
      <RouterProvider>
        <SettingsRuntime>
          {/* A fresh install opens the first run, not a dashboard of zeros: mounted here so an unnamed book is sent
              to #/onboarding before paint, and a named book is never sent back. */}
          <FirstRunRedirect />
          <AppShell />
        </SettingsRuntime>
      </RouterProvider>
    </ErrorBoundary>
  );
}
