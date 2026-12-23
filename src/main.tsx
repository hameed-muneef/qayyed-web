import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/base.css';
import App from './App';
import { setBook } from './lib/storage';
import { prefsStore } from './features/settings/store';

const container = document.getElementById('root');
if (container === null) throw new Error('#root is missing from index.html');

// The book that is open decides which keys every store reads, so it is set before the first screen mounts.
setBook(prefsStore.get().mode);

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
