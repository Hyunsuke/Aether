import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from './api.ts';
import { CodeInstallation } from './Installation.tsx';
import { hasEmail, messageAjout, withCreatedPerson } from './equipe-state.ts';
import type { LienInstallation, Organisation, Personne, Poste } from './types.ts';
import { posteStatus, readSignalsAwaited, reconcileSignalsAwaited } from './postes-state.ts';

const ROLES: Record<string, string> = { dirigeant: 'dirigeant', associe: 'associé', salarie: 'salarié', prestataire: 'prestataire' };

type Mode = 'prestataire' | 'personnes' | 'accompagne';
type Equipe = { progression: { proteges: number; prevus: number }; prestataire: Personne | null; personnes: Personne[]; postes: Poste[] };

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Aether n'a pas pu le faire. Réessayez dans un instant.";
}

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'date indisponible' : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

function noteInformation(organisation: string, dirigeant: string, prestataire: string | null): string {
  return `Bonjour à toutes et à tous,

Pour protéger les données de nos clients, nous installons Aether sur les ordinateurs de ${organisation}, le mien compris. Aether repère les assistants d'IA présents. Pour Claude Code, Cursor, Gemini CLI et Codex, il vérifie les actions demandées avant qu'elles partent. Pour les autres outils, comme ChatGPT, Copilot et les extensions, il signale leur présence et peut les couper, sans suivre chaque action.

Ce qu'Aether enregistre : les IA présentes et, pour les actions vérifiées, le type d'action tentée, le chemin complet du fichier et sa destination lorsqu'il y en a une. Aether n'enregistre jamais le contenu de vos échanges avec une IA, les fichiers eux-mêmes, votre navigation, ce que vous tapez ni votre écran. Aether ne note pas les personnes.

Ces informations sont visibles par moi${prestataire ? ` et notre prestataire informatique, ${prestataire}` : ''}. Elles sont prévues pour être conservées 12 mois, puis effacées. Le but est la sécurité de l'entreprise, pas le contrôle du travail.

Vous pouvez demander à consulter ce qui concerne votre ordinateur ou poser une question en m'écrivant. Vous pouvez également saisir la CNIL. Merci de confirmer la lecture de cette note avant l'installation d'Aether. Les informations d'installation vous seront communiquées séparément.

${dirigeant}`;
}

export function EquipePage({ token, organisation, dirigeant }: { token: string; organisation: Organisation; dirigeant: Personne }) {
  const [data, setData] = useState<Equipe | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [mode, setMode] = useState<Mode>('prestataire');
  const [effectif, setEffectif] = useState<'moins-50' | '50-plus'>('moins-50');
  const [link, setLink] = useState<LienInstallation | null>(null);
  // Après l'ajout d'un salarié : de quoi installer Aether sur son Mac, tout de suite.
  const [ajoute, setAjoute] = useState<{ lien: LienInstallation; nom: string; envoye: boolean } | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [providerName, setProviderName] = useState('');
  const [providerEmail, setProviderEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const addedEmails = useRef(new Set<string>());
  // Retirer quelqu'un de l'équipe, après confirmation.
  const [departTarget, setDepartTarget] = useState<Personne | null>(null);
  const [departError, setDepartError] = useState('');
  const departRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    Promise.all([
      api.accueil(token, organisation.id),
      api.personnes(token, organisation.id),
      api.postes(token, organisation.id),
    ]).then(([accueil, personnes, postes]) => {
      if (!active) return;
      // L'accueil contient aussi des détails techniques. Cette page ne garde
      // que les compteurs nécessaires et le contact du prestataire.
      setData({ progression: accueil.postes, prestataire: accueil.prestataire, personnes, postes });
      setLoading(false);
    }).catch((cause) => {
      if (!active) return;
      setLoadError(errorText(cause));
      setLoading(false);
    });
    return () => { active = false; };
  }, [token, organisation.id, refresh]);

  async function prepareCode() {
    setBusy(true);
    setActionError('');
    setFeedback('');
    try {
      const prepared = await api.lienInstallation(token, organisation.id);
      setLink(prepared);
      setFeedback("Le code d'installation est prêt. Sa remise au prestataire reste à faire.");
    } catch (cause) { setActionError(errorText(cause)); }
    finally { setBusy(false); }
  }

  async function copy(value: string, success: string) {
    setActionError('');
    setFeedback('');
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(success);
    } catch {
      setActionError('La copie a échoué. Sélectionnez le texte et copiez-le manuellement.');
    }
  }

  async function addPerson(event: FormEvent<HTMLFormElement>, role: 'salarie' | 'prestataire') {
    event.preventDefault();
    const enteredName = role === 'salarie' ? name.trim() : providerName.trim();
    const enteredEmail = (role === 'salarie' ? email : providerEmail).trim().toLowerCase();
    if (!enteredName || !enteredEmail) return;
    if (addedEmails.current.has(enteredEmail) || (data && hasEmail(data.personnes, enteredEmail))) {
      setActionError('Cette adresse appartient déjà à une personne de l’équipe.');
      return;
    }
    // Réserver l'adresse immédiatement : deux soumissions rapprochées ne
    // doivent pas créer deux personnes avant le prochain rendu React.
    addedEmails.current.add(enteredEmail);
    setBusy(true);
    setActionError('');
    setFeedback('');
    try {
      const created = await api.ajouterPersonne(token, organisation.id, { nom: enteredName, email: enteredEmail, role });
      setData((current) => current ? {
        ...current,
        personnes: withCreatedPerson(current.personnes, created),
        prestataire: role === 'prestataire' && !current.prestataire ? created : current.prestataire,
      } : current);
      if (role === 'salarie') { setName(''); setEmail(''); }
      else { setProviderName(''); setProviderEmail(''); }
      if (role === 'salarie') {
        setAjoute(null);
        const lien = await api.lienInstallation(token, organisation.id).catch(() => null);
        if (lien) setAjoute({ lien, nom: enteredName, envoye: created.invitation_envoyee });
      }
      setFeedback(messageAjout(enteredName, role, created.invitation_envoyee));
    } catch (cause) { addedEmails.current.delete(enteredEmail); setActionError(errorText(cause)); }
    finally { setBusy(false); }
  }

  async function retirerPersonne() {
    const person = departTarget;
    if (!person) return;
    setBusy(true);
    setDepartError('');
    try {
      await api.retirerPersonne(token, organisation.id, person.id);
      setData((current) => current ? { ...current, personnes: current.personnes.filter((p) => p.id !== person.id) } : current);
      departRef.current?.close();
      setActionError('');
      setFeedback(`${person.nom} ne fait plus partie de l'équipe. Aether ne contrôle plus les IA de ses ordinateurs : son Claude Code refonctionne comme avant, dans les secondes qui suivent.`);
      setRefresh((value) => value + 1);
    } catch (cause) { setDepartError(errorText(cause)); }
    finally { setBusy(false); }
  }

  if (loading && !data) return <section className="ae-carte home-loading" role="status">Chargement de l'équipe…</section>;
  if (loadError && !data) return <section className="ae-carte home-error" role="alert"><h2 className="ae-titre">L'équipe ne s'affiche pas</h2><p>{loadError}</p><button className="ae-bouton ae-bouton--principal" type="button" onClick={() => setRefresh((value) => value + 1)}>Réessayer</button></section>;
  if (!data) return null;

  const employees = data.personnes.filter((person) => person.role === 'salarie');
  const readCount = employees.filter((person) => person.note_lue_le).length;
  const awaitingSignals = reconcileSignalsAwaited(readSignalsAwaited(localStorage, organisation.id), data.postes);
  const protectedCount = data.postes.filter((poste) => posteStatus(poste, awaitingSignals[poste.id]).label === 'OK').length;
  const pendingAfterVacation = data.postes.filter((poste) => awaitingSignals[poste.id] && posteStatus(poste, awaitingSignals[poste.id]).label !== 'OK').length;
  const expectedCount = data.progression.prevus;
  const progress = expectedCount > 0 ? Math.min(100, Math.round(100 * protectedCount / expectedCount)) : 0;
  const provider = data.prestataire ?? data.personnes.find((person) => person.role === 'prestataire') ?? null;
  const note = noteInformation(organisation.nom, dirigeant.nom, provider?.nom ?? null);
  const autres = data.personnes.filter((person) => person.id !== dirigeant.id);
  const mailto = `mailto:?bcc=${encodeURIComponent(employees.map((person) => person.email).join(','))}&subject=${encodeURIComponent("Information sur l'installation d'Aether")}&body=${encodeURIComponent(note)}`;

  return <div className="team-page">
    {loadError && <p className="form-message form-message--error" role="alert">L'actualisation a échoué : {loadError}</p>}
    {actionError && <p className="form-message form-message--error" role="alert">{actionError}</p>}
    {feedback && <p className="home-feedback" role="status">{feedback}</p>}
    <header className="team-intro">
      <div><p className="ae-surtitre">Installer sur les ordinateurs</p><h2 className="ae-titre">Qui installe Aether sur les {expectedCount} ordinateurs ?</h2><p>Tout le monde dans l'entreprise, dirigeant compris. Un ordinateur sans Aether, c'est une IA que personne ne voit.</p></div>
      <div className="ae-carte team-progress"><span>Ordinateurs indiqués actifs</span><strong>{protectedCount} / {expectedCount}</strong><div className="ae-progression" role="progressbar" aria-label="Ordinateurs indiqués actifs" aria-valuenow={protectedCount} aria-valuemin={0} aria-valuemax={expectedCount || 1}><span style={{ width: `${progress}%` }} /></div>{pendingAfterVacation > 0 && <small>{pendingAfterVacation} retour{pendingAfterVacation > 1 ? 's' : ''} de congé attend{pendingAfterVacation > 1 ? 'ent' : ''} de nouvelles données du poste.</small>}</div>
    </header>

    <section className="team-section" aria-labelledby="team-install-title">
      <h3 id="team-install-title" className="ae-titre">Choisir comment installer</h3>
      <div className="team-modes" role="group" aria-label="Façon d'installer Aether">
        <button type="button" className={`team-mode${mode === 'prestataire' ? ' team-mode--active' : ''}`} aria-pressed={mode === 'prestataire'} onClick={() => setMode('prestataire')}><span>Le plus simple</span><strong>Mon prestataire</strong><small>Il installe Aether à distance sur tous les postes.</small></button>
        <button type="button" className={`team-mode${mode === 'personnes' ? ' team-mode--active' : ''}`} aria-pressed={mode === 'personnes'} onClick={() => setMode('personnes')}><span>Sans prestataire</span><strong>Chaque personne</strong><small>Un lien par email, puis deux minutes par ordinateur.</small></button>
        <button type="button" className={`team-mode${mode === 'accompagne' ? ' team-mode--active' : ''}`} aria-pressed={mode === 'accompagne'} onClick={() => setMode('accompagne')}><span>Accompagné</span><strong>On le fait ensemble</strong><small>Un appel de 15 minutes avec un conseiller.</small></button>
      </div>

      {mode === 'prestataire' && <div className="ae-carte team-mode-detail"><h4 className="ae-titre">Inviter votre prestataire informatique</h4><p>Il consulte les ordinateurs de votre entreprise depuis son espace. Pour installer Aether, il lance la commande ci-dessous sur chaque Mac (un seul code pour tous les postes, valable 7 jours).</p>
        {provider ? <p className="team-provider"><strong>{provider.nom}</strong><span>{provider.email}</span></p> : <form className="team-form" onSubmit={(event) => { void addPerson(event, 'prestataire'); }}><label>Nom du prestataire<input required value={providerName} onChange={(event) => setProviderName(event.target.value)} /></label><label>Email du prestataire<input type="email" required value={providerEmail} onChange={(event) => setProviderEmail(event.target.value)} /></label><button className="ae-bouton ae-bouton--principal" type="submit" disabled={busy}>{busy ? 'Ajout…' : 'Ajouter le prestataire'}</button></form>}
        {provider && <div className="team-code"><button className="ae-bouton ae-bouton--principal" type="button" disabled={busy} onClick={() => { void prepareCode(); }}>{busy ? 'Préparation…' : "Préparer le code d'installation"}</button>{link && <CodeInstallation lien={link} pour={provider.nom} />}</div>}
      </div>}
      {mode === 'personnes' && <div className="ae-carte team-mode-detail"><h4 className="ae-titre">Chaque personne installe sur son ordinateur</h4><ol className="team-steps"><li><strong>Ajouter la personne</strong><span>Dans la page Ordinateurs : elle reçoit un e-mail d'invitation avec son lien.</span></li><li><strong>Elle ouvre le lien sur son Mac</strong><span>La page lui donne une commande à coller dans le Terminal.</span></li><li><strong>C'est fini</strong><span>L'icône Aether apparaît en haut de son écran et son Mac s'ajoute dans Ordinateurs.</span></li></ol><p className="team-mode-note">Vous pouvez aussi préparer un lien vous-même dans Ordinateurs → « Installer Aether sur un Mac », et l'envoyer comme vous voulez.</p></div>}
      {mode === 'accompagne' && <div className="ae-carte team-mode-detail"><h4 className="ae-titre">On installe ensemble, au téléphone, en 15 minutes</h4><p>Un conseiller guide le premier ordinateur, puis le reste de l'équipe. La prise de rendez-vous est présentée dans cette maquette ; aucun créneau n'est réservable ici.</p><div className="team-slots" aria-label="Exemples de créneaux"><span>Lundi 10 h</span><span>Lundi 14 h</span><span>Mardi 9 h 30</span><span>Mardi 17 h</span></div></div>}
    </section>

    <section className="team-section" aria-labelledby="team-note-title"><div className="team-section-heading"><div><p className="ae-surtitre">Avant l'installation</p><h3 id="team-note-title" className="ae-titre">Prévenir l'équipe, en une minute</h3></div><div className="team-read-count"><strong>{readCount} / {employees.length}</strong><span>salariés ont confirmé la lecture</span></div></div>
      <p>Chaque personne confirme la lecture de la note avant d'installer Aether. Les confirmations affichées viennent du service.</p>
      <div className="team-size" role="group" aria-label="Taille de l'entreprise"><span>Combien de salariés ?</span><button type="button" aria-pressed={effectif === 'moins-50'} onClick={() => setEffectif('moins-50')}>Moins de 50</button><button type="button" aria-pressed={effectif === '50-plus'} onClick={() => setEffectif('50-plus')}>50 ou plus</button></div>
      <p className="team-cse">{effectif === '50-plus' ? "Il faut d'abord consulter le CSE. Présentez Aether en réunion avant de l'installer." : "S'il y a un CSE dans l'entreprise, il doit être consulté avant l'installation."}</p>
      <div className="ae-carte team-note"><div className="team-note__header"><div><span className="ae-surtitre">Modèle de note</span><h4 className="ae-titre">Un outil de sécurité pour nos assistants d'IA</h4></div><div className="team-note__actions"><button className="ae-bouton ae-bouton--contour" type="button" onClick={() => { void copy(note, 'Texte de la note copié.'); }}>Copier le texte</button><a className="ae-bouton ae-bouton--principal" href={employees.length ? mailto : undefined} aria-disabled={!employees.length} onClick={(event) => { if (!employees.length) event.preventDefault(); }}>Préparer un email</a></div></div><p className="team-note__disclaimer">Modèle indicatif à faire relire par votre conseil en droit du travail ou votre DPO. L'email s'ouvre dans votre messagerie : son envoi n'est pas confirmé ici.</p><pre>{note}</pre></div>
      <div className="ae-carte team-members"><div className="team-members__heading"><h4 className="ae-titre">Lecture de la note</h4><button className="ae-bouton ae-bouton--discret" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>{loading ? 'Actualisation…' : 'Actualiser'}</button></div>{employees.length ? <ul>{employees.map((person) => <li key={person.id}><span><strong>{person.nom}</strong><small>{person.email}</small></span><span className={`ae-statut ${person.note_lue_le ? 'ae-statut--ok' : 'ae-statut--a-regarder'}`}>{person.note_lue_le ? `Lue le ${dateLabel(person.note_lue_le)}` : 'Lecture en attente'}</span></li>)}</ul> : <p>Aucun salarié n'a encore été ajouté.</p>}</div>
    </section>

    <section className="team-section" aria-labelledby="team-add-title"><div className="team-section-heading"><div><p className="ae-surtitre">L'équipe</p><h3 id="team-add-title" className="ae-titre">Ajouter une personne</h3></div></div><div className="ae-carte"><p>Ajoutez les personnes qui doivent recevoir la note et installer Aether.</p><form className="team-form" onSubmit={(event) => { void addPerson(event, 'salarie'); }}><label>Nom<input required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></label><label>Adresse e-mail professionnelle<input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label><button className="ae-bouton ae-bouton--principal" type="submit" disabled={busy}>{busy ? 'Ajout…' : 'Ajouter cette personne'}</button></form>{ajoute && <CodeInstallation lien={ajoute.lien} pour={ajoute.nom} emailEnvoye={ajoute.envoye} />}</div>
      <div className="ae-carte team-members"><div className="team-members__heading"><h4 className="ae-titre">Les personnes de l'équipe</h4></div>{autres.length ? <ul>{autres.map((person) => { const macs = data.postes.filter((poste) => poste.personne?.id === person.id && poste.etat !== 'retire').length; return <li key={person.id}><span><strong>{person.nom}</strong><small>{person.email} · {ROLES[person.role] ?? person.role}{macs ? ` · ${macs} ordinateur${macs > 1 ? 's' : ''}` : ''}</small></span><button className="ae-bouton ae-bouton--discret" type="button" disabled={busy} onClick={() => { setDepartTarget(person); setDepartError(''); departRef.current?.showModal(); }}>Retirer de l'équipe</button></li>; })}</ul> : <p>Personne d'autre dans l'équipe pour l'instant.</p>}</div>
    </section>
    <dialog ref={departRef} className="ae-confirmation" aria-labelledby="depart-title" onClose={() => setDepartTarget(null)}><h2 id="depart-title">Retirer {departTarget?.nom} de l'équipe ?</h2><p>{departTarget?.nom} ne pourra plus se connecter à Aether. Aether arrête de contrôler les IA de ses ordinateurs : son Claude Code refonctionne comme avant Aether. L'historique de ses actions reste consultable dans les archives.</p>{departError && <p className="form-message form-message--error" role="alert">{departError}</p>}<div className="ae-confirmation__actions"><button className="ae-bouton ae-bouton--contour" type="button" disabled={busy} onClick={() => departRef.current?.close()}>Annuler</button><button className="ae-bouton ae-bouton--bloquer" type="button" disabled={busy} onClick={() => { void retirerPersonne(); }}>{busy ? 'Retrait…' : "Retirer de l'équipe"}</button></div></dialog>

    <section className="team-section" aria-labelledby="team-computers-title"><div className="team-section-heading"><div><p className="ae-surtitre">Installations remontées</p><h3 id="team-computers-title" className="ae-titre">Les ordinateurs de l'entreprise</h3></div><button className="ae-bouton ae-bouton--discret" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>{loading ? 'Actualisation…' : 'Actualiser'}</button></div><div className="ae-carte team-computers">{data.postes.length ? <ul>{data.postes.map((poste) => { const status = posteStatus(poste, awaitingSignals[poste.id]); return <li key={poste.id}><span><strong>{poste.nom}</strong><small>{poste.personne?.nom ?? 'Utilisateur non attribué'} · {status.detail}</small></span><span className={`ae-statut ${status.className}`}>{status.label}</span></li>; })}</ul> : <p>Aucun ordinateur n'est encore installé.</p>}</div></section>
  </div>;
}
