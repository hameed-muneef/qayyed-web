import { AppShell } from './app/AppShell';
import { FirstRunRedirect } from './app/FirstRunRedirect';
import { RouterProvider } from './app/router';
import { SettingsRuntime } from './features/settings/runtime';

export default function App() {
  return (
    <RouterProvider>
      <SettingsRuntime>
        <FirstRunRedirect />
        <AppShell />
      </SettingsRuntime>
    </RouterProvider>
  );
}
