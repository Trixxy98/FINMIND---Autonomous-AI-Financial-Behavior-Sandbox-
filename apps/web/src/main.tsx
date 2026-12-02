import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { themeCss } from './lib/theme.js';
import './styles.css';

// ADR-0021: the theme's colours as CSS variables, from the one source that tests check for contrast.
const theme = document.createElement('style');
theme.id = 'finmind-theme';
theme.textContent = themeCss();
document.head.prepend(theme);

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
