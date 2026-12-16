import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App.js';
import { applyTheme, getInitialTheme } from './theme.js';

// Apply persisted theme before first paint to avoid a dark flash
applyTheme(getInitialTheme(), false);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
