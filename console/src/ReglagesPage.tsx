import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from './api.ts';
import { PostesPage } from './PostesPage.tsx';
import { settingsEqual, validateReglages } from './reglages-state.ts';
import type { Organisation, Personne, Regle, Reglages, Role } from './types.ts';

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Aether n'a pas pu le faire. Réessayez dans un instant.";
}

function Preferences({ token, organisation, peopleVersion }: { token: string; organisation: Organisation; peopleVersion: number }) {
  const [saved, setSaved] = useState<Reglages | null>(null);
  const [draft, setDraft] = useState<Reglages | null>(null);
  const [rules, setRules] = useState<Regle[]>([]);
  const [people, setPeople] = useState<Personne[]>([]);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const confirmRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    Promise.all([api.reglages(token, organisation.id), api.regles(), api.personnes(token, organisation.id)]).then(([values, catalogue, persons]) => {
      if (!active) return;
      setSaved(values);
      setDraft(values);
      setRules(catalogue);
      setPeople(persons);
      setLoading(false);
    }).catch((cause) => { if (active) { setLoadError(errorText(cause)); setLoading(false); } });
    return () => { active = false; };
  }, [token, organisation.id, refresh]);

  useEffect(() => {
    if (!peopleVersion) return;
    let active = true;
    api.personnes(token, organisation.id).then((persons) => { if (active) setPeople(persons); }).catch((cause) => { if (active) setLoadError(`La liste des destinataires n’a pas pu être actualisée : ${errorText(cause)}`); });
    return () => { active = false; };
  }, [token, organisation.id, peopleVersion]);

  function update(patch: Partial<Reglages>) {
    setDraft((current) => current && { ...current, ...patch });
    setSaveError('');
    setFeedback('');
  }

  function toggleRule(rule: string) {
    if (!draft) return;
    update({ toujours_bloque: draft.toujours_bloque.includes(rule) ? draft.toujours_bloque.filter((item) => item !== rule) : [...draft.toujours_bloque, rule] });
  }

  function toggleRecipient(id: string) {
    if (!draft) return;
    update({ destinataires_rapport: draft.destinataires_rapport.includes(id) ? draft.destinataires_rapport.filter((item) => item !== id) : [...draft.destinataires_rapport, id] });
  }

  async function save() {
    if (!draft) return;
    confirmRef.current?.close();
    setBusy(true);
    setSaveError('');
    setFeedback('');
    let accepted: Reglages;
    try { accepted = await api.sauverReglages(token, organisation.id, draft); }
    catch (cause) { setSaveError(errorText(cause)); setBusy(false); return; }
    setSaved(accepted);
    setDraft(accepted);
    try {
      const verified = await api.reglages(token, organisation.id);
      setSaved(verified);
      setDraft(verified);
      setFeedback('Réglages enregistrés et relus dans le service.');
    } catch (cause) {
      setFeedback(`Enregistrement accepté. La relecture n'a pas abouti : ${errorText(cause)}`);
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const problem = validateReglages(draft, rules, people);
    if (problem) { setSaveError(problem); return; }
    if (saved?.sans_reponse !== 'laisser_passer' && draft.sans_reponse === 'laisser_passer') confirmRef.current?.showModal();
    else void save();
  }

  if (loading && !draft) return <p className="settings-loading" role="status">Chargement des réglages…</p>;
  if (!draft || !saved) return <section className="ae-carte home-error" role="alert"><h2 className="ae-titre">Les réglages sont indisponibles</h2><p>{loadError}</p><button className="ae-bouton ae-bouton--contour" type="button" onClick={() => setRefresh((value) => value + 1)}>Réessayer</button></section>;

  const recipients = people.filter((person) => person.role !== 'salarie');
  const provider = people.find((person) => person.role === 'prestataire');
  const configurableRules = rules.filter((rule) => rule.reglable);
  const dirty = !settingsEqual(saved, draft);

  return <form className="settings-form" onSubmit={submit}>
    <div className="settings-intro"><div><span className="ae-surtitre">Vos choix</span><h2 className="ae-titre">Comment Aether vous dérange</h2><p>Définissez les préférences de décision et de rapport de votre équipe.</p></div><button className="ae-bouton ae-bouton--principal" type="submit" disabled={busy || !dirty}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button></div>
    <p className="settings-demo-note">Ces choix sont enregistrés dans le service d’essai. Leur effet sur les décisions et l’envoi de rappels, d’alertes ou de rapports ne sont pas encore vérifiables ici.</p>
    {feedback && <p className="home-feedback" role="status">{feedback}</p>}
    {saveError && <p className="form-message form-message--error" role="alert">{saveError}</p>}
    {loadError && <p className="form-message form-message--error" role="alert">La relecture a échoué : {loadError}</p>}
    <fieldset className="settings-fields" disabled={busy}>
      <section className="ae-carte settings-section" aria-labelledby="who-title"><div><h3 id="who-title" className="ae-titre">Qui décide ?</h3><p>Personnes prévues pour répondre aux demandes sensibles.</p></div><div className="settings-choice-grid">
        <label className="settings-choice"><input type="radio" name="qui_decide" value="dirigeant" checked={draft.qui_decide === 'dirigeant'} onChange={() => update({ qui_decide: 'dirigeant' })} /><strong>La direction</strong><span>Les demandes sont prévues pour la direction.</span></label>
        <label className="settings-choice"><input type="radio" name="qui_decide" value="prestataire" checked={draft.qui_decide === 'prestataire'} disabled={!provider} onChange={() => update({ qui_decide: 'prestataire' })} /><strong>Mon prestataire</strong><span>{provider?.nom ?? 'Ajoutez un prestataire dans Équipe'}</span></label>
        <label className="settings-choice"><input type="radio" name="qui_decide" value="premier" checked={draft.qui_decide === 'premier'} disabled={!provider} onChange={() => update({ qui_decide: 'premier' })} /><strong>Les deux</strong><span>Le premier qui répond est prévu pour décider.</span></label>
      </div></section>

      <section className="ae-carte settings-section" aria-labelledby="delay-title"><div><h3 id="delay-title" className="ae-titre">Combien de temps pour répondre ?</h3><p>Délai choisi pour le circuit de décision. Un rappel à mi-délai est prévu par la maquette.</p></div><div className="settings-inline-choices" role="group" aria-label="Délai de réponse">{([5, 15, 30] as const).map((minutes) => <label key={minutes}><input type="radio" name="delai" value={minutes} checked={draft.delai_minutes === minutes} onChange={() => update({ delai_minutes: minutes })} />{minutes} minutes</label>)}</div></section>

      <section className="ae-carte settings-section" aria-labelledby="no-answer-title"><div><h3 id="no-answer-title" className="ae-titre">Si personne ne répond</h3><p>Choisissez ce qui se passe quand le délai arrive à son terme.</p></div><div className="settings-inline-choices" role="group" aria-label="Sans réponse"><label><input type="radio" name="sans_reponse" value="bloquer" checked={draft.sans_reponse === 'bloquer'} onChange={() => update({ sans_reponse: 'bloquer' })} />Bloquer · recommandé</label><label><input type="radio" name="sans_reponse" value="laisser_passer" checked={draft.sans_reponse === 'laisser_passer'} onChange={() => update({ sans_reponse: 'laisser_passer' })} />Laisser passer</label></div>{draft.sans_reponse === 'laisser_passer' && <p className="settings-warning">Une action déjà refusée par l'assistant ne repart pas seule. La personne devra refaire sa demande.</p>}</section>

      <section className="ae-carte settings-section" aria-labelledby="quiet-title"><div className="settings-section-heading"><div><h3 id="quiet-title" className="ae-titre">Heures calmes</h3><p>Plage choisie pour limiter les interruptions. L’envoi réel des alertes reste à vérifier.</p></div><button className="ae-interrupteur" type="button" role="switch" aria-label="Activer les heures calmes" aria-checked={!!draft.heures_calmes} onClick={() => update({ heures_calmes: draft.heures_calmes ? null : { debut: '19:00', fin: '08:00', week_end: true } })} /></div>{draft.heures_calmes && <div className="settings-time"><label>De <input type="time" required value={draft.heures_calmes.debut} onChange={(event) => update({ heures_calmes: { ...draft.heures_calmes!, debut: event.target.value } })} /></label><label>à <input type="time" required value={draft.heures_calmes.fin} onChange={(event) => update({ heures_calmes: { ...draft.heures_calmes!, fin: event.target.value } })} /></label><label className="settings-check"><input type="checkbox" checked={draft.heures_calmes.week_end} onChange={(event) => update({ heures_calmes: { ...draft.heures_calmes!, week_end: event.target.checked } })} />Et le week-end</label></div>}</section>

      <section className="ae-carte settings-section" aria-labelledby="rules-title"><div><h3 id="rules-title" className="ae-titre">Actions toujours bloquées</h3><p>Choisissez les protections réglables. Leur application aux actions reste à confirmer dans cette démo.</p></div><div className="settings-check-list">{configurableRules.map((rule) => <label key={rule.cle}><input type="checkbox" checked={draft.toujours_bloque.includes(rule.cle)} onChange={() => toggleRule(rule.cle)} /><span>{rule.libelle}</span></label>)}</div></section>

      <section className="ae-carte settings-section" aria-labelledby="report-title"><div><h3 id="report-title" className="ae-titre">Rapport du lundi</h3><p>Choisissez les destinataires prévus pour le résumé de la semaine.</p></div><div className="settings-check-list">{recipients.map((person) => <label key={person.id}><input type="checkbox" checked={draft.destinataires_rapport.includes(person.id)} onChange={() => toggleRecipient(person.id)} /><span>{person.nom} <small>· {person.role === 'prestataire' ? 'prestataire' : person.role === 'associe' ? 'associé' : 'direction'}</small></span></label>)}</div><p className="settings-hint">Pour ajouter un associé, créez sa fiche dans l’onglet Ordinateurs, puis actualisez ces préférences.</p></section>
    </fieldset>
    <div className="settings-footer"><button className="ae-bouton ae-bouton--contour" type="button" disabled={!dirty || busy} onClick={() => { setDraft(saved); setSaveError(''); }}>Annuler les modifications</button><button className="ae-bouton ae-bouton--principal" type="submit" disabled={busy || !dirty}>{busy ? 'Enregistrement…' : 'Enregistrer les réglages'}</button></div>
    <dialog ref={confirmRef} className="ae-confirmation" aria-labelledby="allow-title"><h2 id="allow-title">Laisser passer sans réponse ?</h2><p>Une action déjà refusée ne sera pas rejouée automatiquement. La personne devra la redemander. Confirmez ce choix seulement si vous acceptez qu'une demande non tranchée puisse être laissée passer à l'avenir.</p><div className="ae-confirmation__actions"><button className="ae-bouton ae-bouton--contour" type="button" onClick={() => confirmRef.current?.close()}>Annuler</button><button className="ae-bouton ae-bouton--principal" type="button" onClick={() => { void save(); }}>Confirmer et enregistrer</button></div></dialog>
  </form>;
}

export function ReglagesPage({ token, organisation, role }: { token: string; organisation: Organisation; role: Role }) {
  const [tab, setTab] = useState<'preferences' | 'ordinateurs'>('preferences');
  const [peopleVersion, setPeopleVersion] = useState(0);
  if (role !== 'dirigeant' && role !== 'associe') return <p role="alert">Ces réglages sont réservés à la direction.</p>;
  return <div className="settings-page"><div className="settings-tabs" role="tablist" aria-label="Réglages et ordinateurs"><button id="preferences-tab" type="button" role="tab" aria-controls="preferences-panel" aria-selected={tab === 'preferences'} onClick={() => setTab('preferences')}>Préférences</button><button id="ordinateurs-tab" type="button" role="tab" aria-controls="ordinateurs-panel" aria-selected={tab === 'ordinateurs'} onClick={() => setTab('ordinateurs')}>Ordinateurs</button></div><div id="preferences-panel" role="tabpanel" aria-labelledby="preferences-tab" hidden={tab !== 'preferences'}><Preferences token={token} organisation={organisation} peopleVersion={peopleVersion} /></div><div id="ordinateurs-panel" role="tabpanel" aria-labelledby="ordinateurs-tab" hidden={tab !== 'ordinateurs'}><PostesPage token={token} organisation={organisation} onPersonAdded={() => setPeopleVersion((value) => value + 1)} /></div></div>;
}
