import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { InstallerPage, NotePage } from './PublicPages.tsx';
import '../../ui/tokens.css';
import '../../ui/components.css';
import './styles.css';

// Liens des emails : pages sans session. Tout le reste : la console.
function page() {
  const q = new URLSearchParams(location.search);
  if (location.pathname.startsWith('/installer')) return <InstallerPage code={q.get('code')} />;
  if (location.pathname.startsWith('/note')) return <NotePage personne={q.get('personne')} code={q.get('code')} />;
  return <App />;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {page()}
  </React.StrictMode>,
);
