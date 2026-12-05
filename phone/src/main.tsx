import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../ui/tokens.css';
import '../../ui/components.css';
import './phone.css';
import { App } from './App.tsx';

createRoot(document.getElementById('racine')!).render(<StrictMode><App /></StrictMode>);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
