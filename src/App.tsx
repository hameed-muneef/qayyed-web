import { AppShell } from './app/AppShell';
import { RouterProvider } from './app/router';
import { SettingsRuntime } from './features/settings/runtime';
import { FirstRunGate } from './features/settings/FirstRunGate';

export default function App() {
  return (
    <RouterProvider>
      <SettingsRuntime>
        <FirstRunGate>
          <AppShell />
        </FirstRunGate>
      </SettingsRuntime>
    </RouterProvider>
  );
}
