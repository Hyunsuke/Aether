// Installer Aether sur un Mac, depuis la console et la page /installer : sur le sien (puis « Se connecter »),
// ou sur celui de quelqu'un d'autre avec un lien d'invitation (un code valable 7 jours, pour plusieurs Mac).
// Deux façons au choix : la commande Terminal (code compris), ou l'app à télécharger puis à relier.
import { useState } from 'react';
import { APP_URL, COMMANDE_SIMPLE, commandeInstallation, lienRejoindre } from './installation-state.ts';
import type { LienInstallation } from './types.ts';

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'date indisponible' : date.toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
}

function Copiable({ libelle, valeur, bouton }: { libelle?: string; valeur: string; bouton: string }) {
  const [etat, setEtat] = useState<'' | 'ok' | 'echec'>('');
  async function copier() {
    try { await navigator.clipboard.writeText(valeur); setEtat('ok'); } catch { setEtat('echec'); }
  }
  return <div className="install-copiable">
    {libelle && <span>{libelle}</span>}
    <code tabIndex={0} onFocus={(event) => window.getSelection()?.selectAllChildren(event.currentTarget)}>{valeur}</code>
    <button className="ae-bouton ae-bouton--contour" type="button" onClick={() => { void copier(); }}>{etat === 'ok' ? 'Copié ✓' : bouton}</button>
    {etat === 'echec' && <small role="alert">La copie a échoué : sélectionnez le texte et copiez-le.</small>}
  </div>;
}

type Facon = 'terminal' | 'app';

/** Les deux façons d'installer avec un code : la commande Terminal, ou l'app téléchargée puis reliée. */
export function ChoixInstallation({ code }: { code: string }) {
  const [facon, setFacon] = useState<Facon>('terminal');
  return <div className="install-choix">
    <div className="install-onglets" role="tablist" aria-label="Façon d'installer">
      <button type="button" role="tab" aria-selected={facon === 'terminal'} onClick={() => setFacon('terminal')}>Avec le Terminal <small>le plus rapide</small></button>
      <button type="button" role="tab" aria-selected={facon === 'app'} onClick={() => setFacon('app')}>Télécharger l'app <small>sans Terminal</small></button>
    </div>
    {facon === 'terminal'
      ? <ol className="install-etapes">
          <li>Ouvrez le <strong>Terminal</strong> (Applications → Utilitaires → Terminal).</li>
          <li><Copiable libelle="Collez cette commande, puis Entrée. Elle installe Aether et relie le Mac à l'entreprise :" valeur={commandeInstallation(code)} bouton="Copier la commande" /></li>
          <li>L'icône Aether apparaît en haut de l'écran, à droite : c'est fini.</li>
        </ol>
      : <ol className="install-etapes">
          <li><a className="ae-bouton ae-bouton--principal" href={APP_URL}>Télécharger Aether</a> puis ouvrez le fichier <strong>Aether.zip</strong> (dans Téléchargements).</li>
          <li>Glissez <strong>Aether</strong> dans le dossier <strong>Applications</strong>, puis double-cliquez dessus.</li>
          <li>macOS affiche « Apple n'a pas pu vérifier… » (l'app n'est pas encore signée par Apple) : cliquez sur <strong>Terminé</strong>. Ouvrez <strong>Réglages Système → Confidentialité et sécurité</strong>, descendez jusqu'à « Aether a été bloqué », cliquez sur <strong>Ouvrir quand même</strong> et confirmez. Une seule fois.</li>
          <li><a className="ae-bouton ae-bouton--contour" href={lienRejoindre(code)}>Relier ce Mac</a> ou, dans le menu Aether en haut de l'écran : <strong>Code d'invitation</strong> → <strong>{code}</strong> → <strong>Rejoindre</strong>.</li>
        </ol>}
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
    <p className="ae-discret">Sans Terminal : <a className="ae-lien" href={APP_URL}>téléchargez l'app</a>, glissez-la dans Applications, ouvrez-la, puis « Se connecter ». Votre Mac apparaît ensuite dans la liste des ordinateurs.</p>
  </div>;
}

/** Un code d'installation préparé : le lien à envoyer, puis les deux façons d'installer. */
export function CodeInstallation({ lien, pour, emailEnvoye }: { lien: LienInstallation; pour?: string; emailEnvoye?: boolean }) {
  return <div className="install-bloc install-code">
    <h4>{pour ? `Installer Aether sur le Mac de ${pour}` : 'Installer Aether sur un autre Mac'}</h4>
    <p>Code <strong>{lien.code_installation}</strong>, valable jusqu'au {dateLabel(lien.expire_le)}, pour autant de Mac que nécessaire.{emailEnvoye ? ' Ce lien est aussi parti par e-mail.' : ''}</p>
    <Copiable libelle="Envoyez ce lien : la personne l'ouvre sur son Mac et choisit sa façon d'installer." valeur={lien.url} bouton="Copier le lien" />
    <p>Ou installez vous-même, directement sur le Mac (vous, ou votre prestataire sur chaque poste) :</p>
    <ChoixInstallation code={lien.code_installation} />
  </div>;
}
