import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from './api.ts';
import { hasEmail, withCreatedPerson } from './equipe-state.ts';
import { depuis, posteStatus, readSignalsAwaited, vueParc, reconcileSignalsAwaited, saveSignalsAwaited, validVacationDate, withoutAwaitedSignal, type SignalsAwaited } from './postes-state.ts';
import type { LienInstallation, Organisation, Personne, Poste } from './types.ts';

type Data = { people: Personne[]; postes: Poste[] };

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Aether n'a pas pu le faire. Réessayez dans un instant.";
}

function dateLabel(value: string | null): string {
  if (!value) return 'Jamais';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date indisponible' : date.toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
}

function todayLocal(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export function PostesPage({ token, organisation, onPersonAdded }: { token: string; organisation: Organisation; onPersonAdded?: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [busyPoste, setBusyPoste] = useState<string | null>(null);
  const [busyPerson, setBusyPerson] = useState(false);
  const [busyLink, setBusyLink] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'salarie' | 'associe'>('salarie');
  const [userChoice, setUserChoice] = useState<Record<string, string>>({});
  const [vacationChoice, setVacationChoice] = useState<Record<string, string>>({});
  const [link, setLink] = useState<LienInstallation | null>(null);
  const [linkTarget, setLinkTarget] = useState('');
  const [retireTarget, setRetireTarget] = useState<Poste | null>(null);
  const [retireError, setRetireError] = useState('');
  const [awaitingSignals, setAwaitingSignals] = useState<SignalsAwaited>(() => readSignalsAwaited(localStorage, organisation.id));
  const addedEmails = useRef(new Set<string>());
  const busyPosteRef = useRef<string | null>(null);
  const retireRef = useRef<HTMLDialogElement>(null);

  useEffect(() => { saveSignalsAwaited(localStorage, organisation.id, awaitingSignals); }, [organisation.id, awaitingSignals]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage || event.key !== `aether_console_signaux_attendus_${organisation.id}`) return;
      const received = readSignalsAwaited(localStorage, organisation.id);
      setAwaitingSignals((current) => JSON.stringify(current) === JSON.stringify(received) ? current : received);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [organisation.id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    Promise.all([api.personnes(token, organisation.id), api.postes(token, organisation.id)]).then(([people, postes]) => {
      if (!active) return;
      setData({ people, postes });
      setUserChoice(Object.fromEntries(postes.map((poste) => [poste.id, poste.personne?.id ?? ''])));
      setVacationChoice(Object.fromEntries(postes.map((poste) => [poste.id, poste.en_conge_jusquau ?? ''])));
      setAwaitingSignals((current) => reconcileSignalsAwaited(current, postes));
      setLoading(false);
    }).catch((cause) => { if (active) { setLoadError(errorText(cause)); setLoading(false); } });
    return () => { active = false; };
  }, [token, organisation.id, refresh]);

  // Les états (actif, éteint…) changent tout seuls : la page se met à jour chaque minute.
  useEffect(() => {
    const minuteur = window.setInterval(() => { if (!busyPosteRef.current) setRefresh((value) => value + 1); }, 60_000);
    return () => window.clearInterval(minuteur);
  }, []);

  function updatePoste(updated: Poste) {
    setData((current) => current && { ...current, postes: current.postes.map((poste) => poste.id === updated.id ? updated : poste) });
  }

  async function addPerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const enteredName = name.trim();
    const enteredEmail = email.trim().toLowerCase();
    if (!enteredName || !enteredEmail) { setActionError('Indiquez le nom et l’adresse e-mail.'); return; }
    if (addedEmails.current.has(enteredEmail) || (data && hasEmail(data.people, enteredEmail))) { setActionError('Cette adresse appartient déjà à une personne de l’équipe.'); return; }
    addedEmails.current.add(enteredEmail);
    setBusyPerson(true);
    setActionError('');
    setFeedback('');
    try {
      const created = await api.ajouterPersonne(token, organisation.id, { nom: enteredName, email: enteredEmail, role });
      setData((current) => current && { ...current, people: withCreatedPerson(current.people, created) });
      onPersonAdded?.();
      setName('');
      setEmail('');
      setShowAdd(false);
      setFeedback(`${created.nom} a été ajouté à l'équipe. Aucun lien n'a été envoyé par cet écran.`);
    } catch (cause) { addedEmails.current.delete(enteredEmail); setActionError(errorText(cause)); }
    finally { setBusyPerson(false); }
  }

  async function changeUser(poste: Poste) {
    if (busyPosteRef.current) return;
    const personId = userChoice[poste.id];
    if (!personId || !data?.people.some((person) => person.id === personId && person.role !== 'prestataire')) { setActionError('Choisissez une personne de cette entreprise.'); return; }
    if (personId === poste.personne?.id) return;
    busyPosteRef.current = poste.id;
    setBusyPoste(poste.id);
    setActionError('');
    setFeedback('');
    try {
      const updated = await api.modifierPoste(token, poste.id, { personne_id: personId });
      updatePoste(updated);
      setFeedback(`L'utilisateur de ${poste.nom} a été changé. L'archivage de l'historique reste à confirmer dans le service.`);
    } catch (cause) { setActionError(errorText(cause)); }
    finally { busyPosteRef.current = null; setBusyPoste(null); }
  }

  async function startVacation(poste: Poste) {
    if (busyPosteRef.current) return;
    const date = vacationChoice[poste.id] ?? '';
    if (!validVacationDate(date, todayLocal())) { setActionError('Choisissez une date de fin de congé aujourd’hui ou plus tard.'); return; }
    busyPosteRef.current = poste.id;
    setBusyPoste(poste.id);
    setActionError('');
    setFeedback('');
    try {
      const updated = await api.modifierPoste(token, poste.id, { en_conge_jusquau: date });
      setAwaitingSignals((current) => withoutAwaitedSignal(current, poste.id));
      updatePoste(updated);
      setFeedback(`Congé enregistré pour ${poste.nom} jusqu’au ${date}. La suspension effective des alertes reste à vérifier.`);
    } catch (cause) { setActionError(errorText(cause)); }
    finally { busyPosteRef.current = null; setBusyPoste(null); }
  }

  async function finishVacation(poste: Poste) {
    if (busyPosteRef.current) return;
    busyPosteRef.current = poste.id;
    setBusyPoste(poste.id);
    setActionError('');
    setFeedback('');
    try {
      const updated = await api.modifierPoste(token, poste.id, { en_conge_jusquau: null });
      const since = new Date().toISOString();
      setAwaitingSignals((current) => ({ ...current, [poste.id]: since }));
      updatePoste(updated);
      setVacationChoice((current) => ({ ...current, [poste.id]: '' }));
      setFeedback(`Fin de congé enregistrée pour ${poste.nom}. Attendez un nouveau signal avant de considérer cet ordinateur protégé.`);
    } catch (cause) { setActionError(errorText(cause)); }
    finally { busyPosteRef.current = null; setBusyPoste(null); }
  }

  async function retirePoste() {
    const poste = retireTarget;
    if (!poste || busyPosteRef.current) return;
    busyPosteRef.current = poste.id;
    setBusyPoste(poste.id);
    setRetireError('');
    setFeedback('');
    try {
      const updated = await api.modifierPoste(token, poste.id, { retirer: true });
      setAwaitingSignals((current) => withoutAwaitedSignal(current, poste.id));
      updatePoste(updated);
      retireRef.current?.close();
      setRetireTarget(null);
      setFeedback(`${poste.nom} a été retiré du suivi. La fiche de la personne reste dans l'équipe ; aucun archivage n'est confirmé ici.`);
    } catch (cause) { setRetireError(errorText(cause)); }
    finally { busyPosteRef.current = null; setBusyPoste(null); }
  }

  async function toggleProtection(poste: Poste) {
    if (busyPosteRef.current) return;
    const suspendre = !poste.protection_suspendue;
    busyPosteRef.current = poste.id;
    setBusyPoste(poste.id);
    setActionError('');
    setFeedback('');
    try {
      const updated = await api.modifierPoste(token, poste.id, { protection_suspendue: suspendre });
      updatePoste(updated);
      setFeedback(suspendre
        ? `Aether est suspendu sur ${poste.nom} : les actions des assistants d'IA passent sans vérification. Le disjoncteur reste actif.`
        : `Aether protège de nouveau ${poste.nom}.`);
    } catch (cause) { setActionError(errorText(cause)); }
    finally { busyPosteRef.current = null; setBusyPoste(null); }
  }

  async function prepareLink(personName = '') {
    setBusyLink(true);
    setActionError('');
    setFeedback('');
    setLink(null);
    setLinkTarget('');
    try {
      const prepared = await api.lienInstallation(token, organisation.id);
      setLink(prepared);
      setLinkTarget(personName);
      setFeedback("Le lien d'installation de l'entreprise est préparé. Aucun envoi à une personne n'a été confirmé.");
    } catch (cause) { setActionError(errorText(cause)); }
    finally { setBusyLink(false); }
  }

  async function copy(value: string, expiresAt: string) {
    setActionError('');
    if (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now()) { setActionError('Ce lien ou ce code a expiré. Préparez-en un nouveau.'); return; }
    try { await navigator.clipboard.writeText(value); setFeedback('Copié. Remettez ce code ou ce lien vous-même.'); }
    catch { setActionError('La copie a échoué. Sélectionnez le texte et copiez-le manuellement.'); }
  }

  if (loading && !data) return <p className="settings-loading" role="status">Chargement des ordinateurs…</p>;
  if (!data) return <section className="ae-carte home-error" role="alert"><h2 className="ae-titre">Les ordinateurs sont indisponibles</h2><p>{loadError}</p><button className="ae-bouton ae-bouton--contour" type="button" onClick={() => setRefresh((value) => value + 1)}>Réessayer</button></section>;

  const attention = data.postes.filter((poste) => poste.etat !== 'en_conge' && poste.etat !== 'retire' && posteStatus(poste, awaitingSignals[poste.id]).label !== 'OK');
  const stopped = data.postes.filter((poste) => poste.etat === 'aether_arrete');
  const assignable = data.people.filter((person) => person.role !== 'prestataire');
  const parc = vueParc(data.people, data.postes);

  return <div className="computers-page">
    <header className="computers-intro"><div><h2 className="ae-titre">{attention.length ? `${attention.length} ordinateur${attention.length > 1 ? 's demandent' : ' demande'} votre attention` : data.postes.some((poste) => poste.etat !== 'retire') ? 'Aucun ordinateur ne demande votre attention' : 'Aucun ordinateur suivi'}</h2><p>{data.postes.filter((poste) => poste.etat !== 'retire').length} ordinateurs suivis dans le service. Un nouveau signal confirme le retour après un congé.</p></div><button className="ae-bouton ae-bouton--principal" type="button" onClick={() => setShowAdd((value) => !value)}>{showAdd ? 'Fermer' : 'Ajouter une personne'}</button></header>
    {feedback && <p className="home-feedback" role="status">{feedback}</p>}
    {actionError && <p className="form-message form-message--error" role="alert">{actionError}</p>}
    {loadError && <p className="form-message form-message--error" role="alert">L’actualisation a échoué : {loadError} Les états affichés peuvent être périmés.</p>}
    {loading && <p role="status" className="ae-discret">Actualisation…</p>}

    {showAdd && <section className="ae-carte computers-add" aria-labelledby="add-person-title"><h3 id="add-person-title" className="ae-titre">Ajouter une personne</h3><p>Cette action crée sa fiche. Aucun email ni lien n'est envoyé automatiquement dans cette démo.</p><form className="team-form" onSubmit={(event) => { void addPerson(event); }}><label>Nom<input required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></label><label>Adresse e-mail<input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Rôle<select value={role} onChange={(event) => setRole(event.target.value as 'salarie' | 'associe')}><option value="salarie">Salarié</option><option value="associe">Associé</option></select></label><button className="ae-bouton ae-bouton--principal" type="submit" disabled={busyPerson}>{busyPerson ? 'Ajout…' : 'Ajouter'}</button></form></section>}

    <section className="ae-carte computers-overview" aria-labelledby="overview-title">
      <div className="computers-list__heading"><h3 id="overview-title" className="ae-titre">Vue d'ensemble</h3><span className="ae-discret">Mise à jour chaque minute</span></div>
      <dl className="computers-overview__chiffres">
        <div><dt>Reliés</dt><dd>{parc.relies}</dd></div>
        <div><dt>Actifs</dt><dd>{parc.actifs}</dd></div>
        <div className={parc.inactifs ? 'computers-overview__alerte' : undefined}><dt>Inactifs</dt><dd>{parc.inactifs}</dd></div>
        <div><dt>Pas encore reliés</dt><dd>{parc.pasRelies}</dd></div>
      </dl>
      {parc.lignes.length ? <div className="computers-overview__table"><table>
        <thead><tr><th scope="col">Personne</th><th scope="col">Ordinateur</th><th scope="col">État</th><th scope="col">Claude Code</th><th scope="col">Version</th><th scope="col">Dernières nouvelles</th></tr></thead>
        <tbody>{parc.lignes.map((ligne) => <tr key={ligne.cle}>
          <th scope="row">{ligne.personne}</th>
          <td>{ligne.ordinateur ?? <button className="ae-bouton ae-bouton--discret" type="button" disabled={busyLink} onClick={() => { void prepareLink(ligne.personne); }}>Préparer un lien</button>}</td>
          <td><span className={`ae-statut ${ligne.className}`} title={ligne.detail}>{ligne.libelle}</span></td>
          <td>{ligne.claudeCode === null ? '—' : ligne.claudeCode ? 'Vérifié' : 'Pas branché'}</td>
          <td>{ligne.version ?? '—'}</td>
          <td title={ligne.dernierSignal ? dateLabel(ligne.dernierSignal) : undefined}>{ligne.ordinateur ? depuis(ligne.dernierSignal) : '—'}</td>
        </tr>)}</tbody>
      </table></div> : <p>Personne dans l'équipe pour l'instant.</p>}
    </section>

    {stopped.map((poste) => <section key={poste.id} className="computers-stopped" role="alert"><span className="ae-statut ae-statut--bloque">Aether arrêté</span><div><strong>Aether est arrêté sur {poste.nom}</strong><p>Les actions de cet ordinateur ne sont plus suivies. Vérifiez la situation avec {poste.personne?.nom ?? 'son utilisateur'}.</p></div>{poste.personne?.email && <a className="ae-bouton ae-bouton--contour" href={`mailto:${poste.personne.email}?subject=${encodeURIComponent('Aether est arrêté sur votre ordinateur')}`}>Préparer un email</a>}</section>)}

    <section className="ae-carte computers-list" aria-labelledby="list-title"><div className="computers-list__heading"><h3 id="list-title" className="ae-titre">Ordinateurs de l'entreprise</h3><button className="ae-bouton ae-bouton--discret" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Actualiser</button></div>{data.postes.length ? <div className="computers-cards">{data.postes.map((poste) => {
      const status = posteStatus(poste, awaitingSignals[poste.id]);
      const disabled = busyPoste !== null || loading || poste.etat === 'retire';
      const retirerLabel = poste.systeme.toLowerCase().includes('mac') ? 'Retirer ce Mac' : 'Retirer cet ordinateur';
      return <article className="computers-card" key={poste.id}><div className="computers-card__top"><div><h4>{poste.nom}</h4><p>{poste.personne?.nom ?? 'Utilisateur non attribué'} · {poste.systeme}</p></div><span className={`ae-statut ${status.className}`}>{status.label}</span></div><p className="computers-card__status">{status.detail}</p><p className="computers-card__signal">Dernières nouvelles : {dateLabel(poste.dernier_signal_le)}</p>{poste.etat === 'aether_arrete' && <p className="computers-card__warning">Aether est désactivé sur cet ordinateur. L'alerte au dirigeant n'est pas confirmée dans cette démo.</p>}
        {poste.etat !== 'retire' && <div className="computers-card__actions"><div className="computers-card__action"><label>Utilisateur<select value={userChoice[poste.id] ?? poste.personne?.id ?? ''} disabled={disabled} onChange={(event) => setUserChoice((current) => ({ ...current, [poste.id]: event.target.value }))}><option value="">Choisir une personne</option>{assignable.map((person) => <option value={person.id} key={person.id}>{person.nom}</option>)}</select></label><button className="ae-bouton ae-bouton--contour" type="button" disabled={disabled || !userChoice[poste.id] || userChoice[poste.id] === poste.personne?.id} onClick={() => { void changeUser(poste); }}>Changer d'utilisateur</button></div><div className="computers-card__action">{poste.etat === 'en_conge' ? <button className="ae-bouton ae-bouton--contour" type="button" disabled={disabled} onClick={() => { void finishVacation(poste); }}>Fin du congé</button> : <><label>En congé jusqu'au<input type="date" min={todayLocal()} value={vacationChoice[poste.id] ?? ''} disabled={disabled} onChange={(event) => setVacationChoice((current) => ({ ...current, [poste.id]: event.target.value }))} /></label><button className="ae-bouton ae-bouton--contour" type="button" disabled={disabled || !vacationChoice[poste.id]} onClick={() => { void startVacation(poste); }}>Enregistrer le congé</button></>}</div><div className="computers-card__footer"><button className="ae-bouton ae-bouton--discret" type="button" disabled={disabled} aria-pressed={!!poste.protection_suspendue} title={poste.protection_suspendue ? 'Les actions des assistants d’IA sont de nouveau vérifiées.' : 'Les actions des assistants d’IA passent sans vérification, jusqu’à ce que vous réactiviez Aether.'} onClick={() => { void toggleProtection(poste); }}>{poste.protection_suspendue ? 'Réactiver Aether' : 'Suspendre Aether'}</button><button className="ae-bouton ae-bouton--discret" type="button" disabled={busyLink || disabled} onClick={() => { void prepareLink(poste.personne?.nom ?? ''); }}>Préparer un lien</button><button className="ae-bouton ae-bouton--discret" type="button" disabled={disabled} onClick={() => { setRetireTarget(poste); setRetireError(''); retireRef.current?.showModal(); }}>{retirerLabel}</button></div></div>}
      </article>;
    })}</div> : <p>Aucun ordinateur n'est encore installé.</p>}</section>

    <section className="ae-carte computers-link" aria-labelledby="link-title"><h3 id="link-title" className="ae-titre">Lien d'installation à remettre</h3><p>Le service prépare un lien pour l'entreprise, sans l'envoyer individuellement. Vous pouvez aussi remettre le code au prestataire pour une installation manuelle.</p><button className="ae-bouton ae-bouton--principal" type="button" disabled={busyLink} onClick={() => { void prepareLink(); }}>{busyLink ? 'Préparation…' : 'Préparer un lien'}</button>{link && <div className="computers-link__result"><p>{linkTarget ? `Demande préparée depuis la fiche de ${linkTarget}. ` : ''}Ce lien est partagé par l'entreprise ; sa remise n'est pas confirmée.</p><p>Expiration annoncée : {dateLabel(link.expire_le)}.</p><label>Code d'installation<input readOnly value={link.code_installation} onFocus={(event) => event.target.select()} /></label><button className="ae-bouton ae-bouton--contour" type="button" onClick={() => { void copy(link.code_installation, link.expire_le); }}>Copier le code</button><label>Lien fourni par le service<input readOnly value={link.url} onFocus={(event) => event.target.select()} /></label><button className="ae-bouton ae-bouton--contour" type="button" onClick={() => { void copy(link.url, link.expire_le); }}>Copier le lien</button><small>La page d'installation de ce lien n'est pas encore disponible dans le serveur factice. Aucun envoi n'a été fait.</small></div>}</section>

    <dialog ref={retireRef} className="ae-confirmation" aria-labelledby="retire-title" onClose={() => setRetireTarget(null)}><h2 id="retire-title">Retirer {retireTarget?.nom} du suivi ?</h2><p>Cette action retire uniquement cet ordinateur. La personne reste dans l'équipe. La restauration et l'archivage de l'historique ne sont pas confirmés dans cette démo.</p>{retireError && <p className="form-message form-message--error" role="alert">{retireError}</p>}<div className="ae-confirmation__actions"><button className="ae-bouton ae-bouton--contour" type="button" disabled={!!busyPoste} onClick={() => retireRef.current?.close()}>Annuler</button><button className="ae-bouton ae-bouton--bloquer" type="button" disabled={!!busyPoste} onClick={() => { void retirePoste(); }}>{busyPoste ? 'Retrait…' : 'Retirer cet ordinateur'}</button></div></dialog>
  </div>;
}
