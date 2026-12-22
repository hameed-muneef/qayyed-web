import { AppShell } from './app/AppShell';
import { RouterProvider } from './app/router';
import { SettingsRuntime } from './features/settings/runtime';

export default function App() {
  return (
    <RouterProvider>
      <SettingsRuntime>
        <AppShell />
      </SettingsRuntime>
    </RouterProvider>
  );
}
