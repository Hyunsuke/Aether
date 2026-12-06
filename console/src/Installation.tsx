// Installer Aether sur un Mac, depuis la console : sur le sien (puis « Se connecter »),
// ou sur celui de quelqu'un d'autre avec un lien d'invitation (un code valable 7 jours, pour plusieurs Mac).
import { useState } from 'react';
import { commandeInstallation, INSTALL_URL } from './PublicPages.tsx';
import type { LienInstallation } from './types.ts';

/** La commande pour son propre Mac : sans code, on se connecte ensuite avec son compte. */
export const COMMANDE_SIMPLE = `curl -fsSL ${INSTALL_URL} | bash`;

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'date indisponible' : date.toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
}

function Copiable({ libelle, valeur, bouton }: { libelle: string; valeur: string; bouton: string }) {
  const [etat, setEtat] = useState<'' | 'ok' | 'echec'>('');
  async function copier() {
    try { await navigator.clipboard.writeText(valeur); setEtat('ok'); } catch { setEtat('echec'); }
  }
  return <div className="install-copiable">
    <span>{libelle}</span>
    <code onFocus={(event) => window.getSelection()?.selectAllChildren(event.currentTarget)} tabIndex={0}>{valeur}</code>
    <button className="ae-bouton ae-bouton--contour" type="button" onClick={() => { void copier(); }}>{etat === 'ok' ? 'Copié ✓' : bouton}</button>
    {etat === 'echec' && <small role="alert">La copie a échoué : sélectionnez le texte et copiez-le.</small>}
  </div>;
}

/** Sur son propre Mac : la commande, puis « Se connecter » dans le menu Aether. */
export function InstallerMonMac({ email }: { email?: string }) {
  return <div className="install-bloc">
    <h4>Sur votre Mac</h4>
    <ol className="install-etapes">
      <li>Ouvrez le <strong>Terminal</strong> (Applications → Utilitaires → Terminal).</li>
      <li><Copiable libelle="Collez cette commande, puis Entrée :" valeur={COMMANDE_SIMPLE} bouton="Copier la commande" /></li>
      <li>Cliquez sur l'icône Aether en haut de l'écran, à droite → <strong>Se connecter</strong>{email ? <> avec <strong>{email}</strong></> : ' avec votre compte'}.</li>
    </ol>
    <p className="ae-discret">Votre Mac apparaît ensuite dans la liste des ordinateurs, en moins d'une minute.</p>
  </div>;
}

/** Ce qu'on fait d'un code d'installation préparé : le lien à envoyer, la commande, ou le code dans l'app. */
export function CodeInstallation({ lien, pour }: { lien: LienInstallation; pour?: string }) {
  return <div className="install-bloc install-code">
    <p><strong>{pour ? `Pour ${pour} : ` : ''}code {lien.code_installation}</strong>, valable jusqu'au {dateLabel(lien.expire_le)}. Il sert pour autant de Mac que nécessaire.</p>
    <ol className="install-etapes">
      <li><Copiable libelle="Le plus simple : envoyez ce lien. La personne l'ouvre sur son Mac et suit les étapes." valeur={lien.url} bouton="Copier le lien" /></li>
      <li><Copiable libelle="Ou collez cette commande dans le Terminal du Mac (votre prestataire peut la lancer sur chaque poste) :" valeur={commandeInstallation(lien.code_installation)} bouton="Copier la commande" /></li>
      <li>Aether est déjà installé sur ce Mac ? Icône Aether en haut de l'écran → <strong>Code d'invitation</strong> → <strong>{lien.code_installation}</strong> → <strong>Rejoindre</strong>.</li>
    </ol>
  </div>;
}
