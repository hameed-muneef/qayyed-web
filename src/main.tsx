import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/tajawal/400.css';
import '@fontsource/tajawal/500.css';
import '@fontsource/tajawal/700.css';
import '@fontsource/tajawal/800.css';
import './styles/base.css';
import App from './App';
import { prepareStorage } from './lib/sqlite';

const container = document.getElementById('root');
if (container === null) throw new Error('#root is missing from index.html');

/**
 * The book has to be readable before the first screen renders: on the phone it lives in SQLite, and opening that
 * database is the one thing here that cannot be done synchronously. In a browser prepareStorage answers at once
 * and localStorage stays the backend, so the dev server, the browser tests and the web build are unchanged.
 */
async function boot(): Promise<void> {
  try {
    await prepareStorage();
  } catch (error) {
    // The book could not be opened where it lives. The app still has to appear, and the stores fall back to the
    // browser backend; a blank screen would tell a merchant nothing and cost them the session.
    console.error('storage did not start', error);
  }
  createRoot(container as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
