import { AppShell } from './app/AppShell';
import { RouterProvider } from './app/router';

export default function App() {
  return (
    <RouterProvider>
      <AppShell />
    </RouterProvider>
  );
}
