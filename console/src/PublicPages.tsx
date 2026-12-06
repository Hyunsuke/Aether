// Pages ouvertes depuis les emails, sans session : installer Aether (/installer?code=…) et lire la note
// d'information (/note?personne=…&code=…). Le service les adresse à CONSOLE_URL (backend/src/app.ts).
import { useState, type ReactNode } from 'react';
import logo from '../../ui/logo.svg';
import { API_URL } from './api.ts';
import { ChoixInstallation } from './Installation.tsx';
import { codeValide } from './installation-state.ts';

export { codeValide, commandeInstallation, INSTALL_URL } from './installation-state.ts';

function Cadre({ titre, children }: { titre: string; children: ReactNode }) {
  return <div className="auth-layout">
    <main className="auth-main">
      <div className="auth-card">
        <div className="brand"><img src={logo} alt="" className="brand__logo" /><span>Aether</span></div>
        <h2 className="ae-titre">{titre}</h2>
        {children}
      </div>
    </main>
  </div>;
}

export function InstallerPage({ code }: { code: string | null }) {
  if (!codeValide(code)) {
    return <Cadre titre="Lien incomplet">
      <p className="auth-lead">Ce lien d'installation n'a pas de code. Demandez un nouveau lien à la personne qui vous a invité.</p>
    </Cadre>;
  }
  return <Cadre titre="Installer Aether sur ce Mac">
    <p className="auth-lead">Deux minutes. Ce lien est valable 7 jours. Choisissez une des deux façons :</p>
    <ChoixInstallation code={code} />
  </Cadre>;
}

export function NotePage({ personne, code }: { personne: string | null; code: string | null }) {
  const [etat, setEtat] = useState<'a_lire' | 'envoi' | 'lue' | 'erreur'>('a_lire');
  async function confirmer() {
    if (!personne || !code) return;
    setEtat('envoi');
    try {
      const r = await fetch(new URL(`/v1/personnes/${encodeURIComponent(personne)}/note-lue?code=${encodeURIComponent(code)}`, API_URL), { method: 'POST' });
      setEtat(r.ok ? 'lue' : 'erreur');
    } catch { setEtat('erreur'); }
  }
  return <Cadre titre="Ce qu'Aether fait sur votre ordinateur">
    <p className="auth-lead">Aether vérifie ce que font les assistants d'IA (ChatGPT, Claude, Cursor…) avant qu'une action parte, par exemple l'envoi de documents clients hors de l'entreprise.</p>
    <p className="auth-lead"><strong>Aether surveille les assistants d'IA, pas les personnes.</strong> Aether ne garde jamais :</p>
    <ul>
      <li>le contenu de vos échanges avec une IA ;</li>
      <li>le contenu de vos fichiers (seulement le nom d'un fichier qu'une IA veut envoyer ou supprimer) ;</li>
      <li>votre historique de navigation ;</li>
      <li>ce que vous tapez ou votre écran.</li>
    </ul>
    <p className="auth-lead">Ces informations sont conservées 12 mois, puis effacées.</p>
    {etat === 'lue'
      ? <p className="form-message" role="status">Merci, c'est noté.</p>
      : <button className="ae-bouton ae-bouton--principal form-submit" type="button" disabled={!personne || !code || etat === 'envoi'} onClick={confirmer}>J'ai lu cette note</button>}
    {etat === 'erreur' && <p className="form-message form-message--error" role="alert">Ce lien n'est plus valable. Demandez-en un nouveau.</p>}
  </Cadre>;
}
