// Pages ouvertes depuis les emails, sans session : installer Aether (/installer?code=…) et lire la note
// d'information (/note?personne=…&code=…). Le service les adresse à CONSOLE_URL (backend/src/app.ts).
import { useState, type ReactNode } from 'react';
import logo from '../../ui/logo.svg';
import { API_URL } from './api.ts';

/** Le script d'installation de la dernière release (distribution/install.sh). */
export const INSTALL_URL = 'https://github.com/Hyunsuke/Aether/releases/latest/download/install.sh';

export function commandeInstallation(code: string): string {
  return `curl -fsSL ${INSTALL_URL} | bash -s -- --code ${code}`;
}

/** Un code d'installation : lettres, chiffres et tirets (ex. MOREL-7K2QX9AB). */
export function codeValide(code: string | null): code is string {
  return !!code && /^[A-Z0-9-]{4,40}$/i.test(code);
}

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
  const [copie, setCopie] = useState(false);
  if (!codeValide(code)) {
    return <Cadre titre="Lien incomplet">
      <p className="auth-lead">Ce lien d'installation n'a pas de code. Demandez un nouveau lien à la personne qui vous a invité.</p>
    </Cadre>;
  }
  const commande = commandeInstallation(code);
  async function copier() {
    try { await navigator.clipboard.writeText(commande); setCopie(true); } catch { setCopie(false); }
  }
  return <Cadre titre="Installer Aether sur ce Mac">
    <p className="auth-lead">Deux minutes, sans mot de passe. Ce lien est valable 7 jours.</p>
    <ol className="form-stack">
      <li>Ouvrez le <strong>Terminal</strong> : Applications → Utilitaires → Terminal.</li>
      <li>Collez cette commande, puis appuyez sur Entrée :
        <pre className="ae-carte" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', userSelect: 'all' }}>{commande}</pre>
        <button className="ae-bouton ae-bouton--principal" type="button" onClick={copier}>{copie ? 'Copiée ✓' : 'Copier la commande'}</button>
      </li>
      <li>Aether apparaît dans la barre de menus, en haut de l'écran : c'est fini.</li>
    </ol>
    <p className="auth-lead">Aether est déjà installé ? <a className="ae-lien" href={`aether://rejoindre?code=${encodeURIComponent(code)}`}>Relier ce Mac</a>, ou saisissez le code <strong>{code}</strong> dans le menu Aether.</p>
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
