import { Fragment, useEffect, useState } from 'react';
import { ApiError, api } from './api.ts';
import { auteurDecision, decisionTexte, nouveauResultat, peutModifierDecision } from './historique-state.ts';
import type { ActionVue, FiltreActions, PageActionsVue, Personne } from './types.ts';

const filtres: { id: FiltreActions; label: string }[] = [
  { id: 'tout', label: 'Tout' },
  { id: 'retenues', label: 'Retenues' },
  { id: 'bloquees', label: 'Bloquées' },
  { id: 'autorisees', label: 'Autorisées' },
];

const agents: Record<ActionVue['agent'], string> = {
  'claude-code': 'Claude Code', cursor: 'Cursor', 'gemini-cli': 'Gemini CLI', codex: 'Codex',
};

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Aether n'a pas pu le faire. Réessayez dans un instant.";
}

function dateHeure(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date indisponible' : date.toLocaleString('fr-FR', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function etatAction(action: ActionVue): { label: string; className: string; explication: string } {
  switch (action.etat) {
    case 'autorisee': return { label: 'OK', className: 'ae-statut--ok', explication: 'Aether a laissé continuer cette action.' };
    case 'en_attente': return { label: 'À regarder', className: 'ae-statut--a-regarder', explication: 'Une décision est encore attendue.' };
    case 'expiree': return { label: 'Bloqué', className: 'ae-statut--bloque', explication: "L'action a été refusée faute de réponse." };
    default: return { label: 'Bloqué', className: 'ae-statut--bloque', explication: "Aether a refusé cette action." };
  }
}

export function HistoriquePage({ token, organisationId, isProvider, personneId }: { token: string; organisationId: string; isProvider: boolean; personneId: string }) {
  const [filtre, setFiltre] = useState<FiltreActions>('tout');
  const [page, setPage] = useState<(PageActionsVue & { filtre: FiltreActions }) | null>(null);
  const [personnes, setPersonnes] = useState<Personne[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [confirmationId, setConfirmationId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [maintenant, setMaintenant] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setMaintenant(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    api.personnes(token, organisationId).then((liste) => {
      if (active) setPersonnes(liste);
    }).catch(() => {
      // L'historique reste consultable si le service ne fournit pas les noms.
      if (active) setPersonnes([]);
    });
    return () => { active = false; };
  }, [token, organisationId, refresh]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    api.actions(token, organisationId, filtre, isProvider).then((result) => {
      if (!active) return;
      setPage({ ...result, filtre });
      setLoading(false);
    }).catch((cause) => {
      if (!active) return;
      setLoadError(errorText(cause));
      setLoading(false);
    });
    return () => { active = false; };
  }, [token, organisationId, filtre, isProvider, refresh]);

  async function chargerSuite() {
    if (!page?.suivant || page.filtre !== filtre || loadingMore) return;
    setLoadingMore(true);
    setActionError('');
    try {
      const suite = await api.actions(token, organisationId, filtre, isProvider, page.suivant);
      setPage((current) => {
        if (!current || current.filtre !== filtre) return current;
        const ids = new Set(current.actions.map((action) => action.id));
        return { ...current, actions: [...current.actions, ...suite.actions.filter((action) => !ids.has(action.id))], suivant: suite.suivant };
      });
    } catch (cause) { setActionError(errorText(cause)); }
    finally { setLoadingMore(false); }
  }

  async function revenir(action: ActionVue) {
    const decision = action.decision;
    if (!peutModifierDecision(decision, Date.now(), isProvider, personneId) || !decision) return;
    setBusyId(action.id);
    setActionError('');
    setFeedback('');
    try {
      const modifiee = await api.revenirDecision(token, decision.id, nouveauResultat(decision));
      setPage((current) => current && {
        ...current,
        actions: current.actions.map((item) => item.id === action.id ? { ...item, decision: modifiee } : item),
      });
      setConfirmationId(null);
      setFeedback("La décision enregistrée a été modifiée. L'action passée n'a pas été rejouée.");
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 409 || cause.status === 403)) {
        setActionError(cause.status === 403
          ? "Vous n'êtes plus autorisé à modifier cette décision. L'historique est actualisé."
          : "Cette décision ne peut plus être modifiée. Son délai est peut-être écoulé. L'historique est actualisé.");
        setConfirmationId(null);
        setRefresh((value) => value + 1);
      } else setActionError(errorText(cause));
    } finally { setBusyId(null); }
  }

  function changerFiltre(next: FiltreActions) {
    if (next === filtre) return;
    setFiltre(next);
    setActionError('');
    setFeedback('');
    setConfirmationId(null);
    setExpanded(new Set());
  }

  const visible = page?.filtre === filtre ? page : null;
  const annuaire = new Map(personnes.map((personne) => [personne.id, personne]));

  return <section className="history-page" aria-label="Historique des actions">
    <div className="history-intro"><div><span className="ae-surtitre">Suivi des assistants d'IA</span><h2 className="ae-titre">Les actions de votre entreprise</h2><p>Retrouvez ce qu'Aether a vérifié et les décisions prises.</p></div><button className="ae-bouton ae-bouton--contour" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Actualiser</button></div>
    {feedback && <p className="home-feedback" role="status">{feedback}</p>}
    {actionError && <p className="form-message form-message--error" role="alert">{actionError}</p>}
    {loadError && visible && <p className="form-message form-message--error" role="alert">L'actualisation a échoué : {loadError} Les actions affichées peuvent être anciennes.</p>}

    <div className="history-toolbar"><div className="history-filters" role="group" aria-label="Filtrer les actions">{filtres.map((item) => <button key={item.id} type="button" aria-pressed={filtre === item.id} onClick={() => changerFiltre(item.id)}>{item.label}</button>)}</div><span className="ae-discret">Les filtres portent sur l'action passée, même si une décision est ensuite modifiée.</span></div>

    {!visible && loading && <section className="ae-carte home-loading" role="status">Chargement de l'historique…</section>}
    {!visible && !loading && <section className="ae-carte home-error" role="alert"><h3 className="ae-titre">L'historique ne s'affiche pas</h3><p>{loadError}</p><button className="ae-bouton ae-bouton--contour" type="button" onClick={() => setRefresh((value) => value + 1)}>Réessayer</button></section>}
    {visible && <section className="ae-carte history-card" aria-label="Journal des actions">
      <div className="history-card__heading"><h3 className="ae-titre">Journal des actions</h3>{loading && <span role="status">Actualisation…</span>}</div>
      {visible.actions.length === 0 ? <div className="history-empty"><strong>Aucune action dans ce filtre pour l'instant.</strong><p>Les actions vérifiées apparaîtront ici dès qu'un assistant d'IA sera branché à Aether.</p></div> : <div className="history-table-wrap"><table className="history-table"><thead><tr><th scope="col">Heure</th><th scope="col">Qui</th><th scope="col">Action</th><th scope="col">Règle</th><th scope="col">Décision</th></tr></thead><tbody>{visible.actions.map((action) => {
        const etat = etatAction(action);
        // Le service ne renvoie pas Acces.peut_decider : le prestataire ne
        // peut proposer la révision que pour une décision qu'il a prise.
        const peutModifier = peutModifierDecision(action.decision, maintenant, isProvider, personneId);
        const confirmer = confirmationId === action.id && peutModifier;
        const detailsOuverts = isProvider && expanded.has(action.id);
        const decisionDifferente = (action.decision?.resultat === 'autorisee' && action.etat !== 'autorisee')
          || (action.decision?.resultat === 'refusee' && action.etat === 'autorisee');
        return <Fragment key={action.id}><tr className="history-row">
          <td data-label="Heure"><time dateTime={action.cree_le}>{dateHeure(action.cree_le)}</time></td>
          <td data-label="Qui"><strong>{agents[action.agent] ?? "Assistant d'IA"}</strong><small>{action.poste?.nom ?? 'Ordinateur inconnu'}</small></td>
          <td data-label="Action"><span className="history-action">{action.libelle_action}</span><span className={`ae-statut ${etat.className}`}>{etat.label}</span><small>{etat.explication}</small>{isProvider && <button className="ae-lien history-detail-toggle" type="button" aria-expanded={detailsOuverts} onClick={() => setExpanded((current) => { const next = new Set(current); if (next.has(action.id)) next.delete(action.id); else next.add(action.id); return next; })}>{detailsOuverts ? 'Masquer le détail' : 'Voir le détail'}</button>}</td>
          <td data-label="Règle">{action.libelle_regle}</td>
          <td data-label="Décision"><strong>{decisionTexte(action)}</strong>{auteurDecision(action, annuaire) && <small>{auteurDecision(action, annuaire)}</small>}{action.decision?.decidee_le && <small>{dateHeure(action.decision.decidee_le)}</small>}{decisionDifferente && <small>Décision modifiée après coup : l'action passée n'a pas été rejouée.</small>}{peutModifier && <><button className="ae-lien history-revise" type="button" aria-expanded={confirmer} onClick={() => setConfirmationId(confirmer ? null : action.id)}>Revenir sur cette décision</button>{confirmer && <div id={`history-confirm-${action.id}`} className="history-confirm"><p>Changer la décision pour « {nouveauResultat(action.decision!) === 'autorisee' ? 'Autoriser' : 'Bloquer'} » ? L'action passée ne sera pas rejouée.</p><div><button className="ae-bouton ae-bouton--contour" type="button" disabled={busyId === action.id} onClick={() => setConfirmationId(null)}>Annuler</button><button className="ae-bouton ae-bouton--principal" type="button" disabled={busyId === action.id} onClick={() => { void revenir(action); }}>{busyId === action.id ? 'En cours…' : 'Confirmer'}</button></div></div>}</>}</td>
        </tr>{detailsOuverts && action.details && <tr className="history-details-row"><td colSpan={5}><div id={`history-details-${action.id}`} className="history-details"><strong>Détail technique · réservé au prestataire</strong><dl><div><dt>Résumé transmis</dt><dd>{action.details.resume}</dd></div><div><dt>Agent</dt><dd>{action.agent}</dd></div><div><dt>Poste</dt><dd>{action.details.poste_id || '—'}</dd></div><div><dt>Règle</dt><dd>{action.details.regle ?? 'Aucune'}</dd></div><div><dt>Destination</dt><dd>{action.details.destination ?? 'Non renseignée'}</dd></div>{action.details.question && <div><dt>Question</dt><dd>{action.details.question}</dd></div>}{action.details.pourquoi && <div><dt>Motif</dt><dd>{action.details.pourquoi}</dd></div>}</dl></div></td></tr>}</Fragment>;
      })}</tbody></table></div>}
      {visible.suivant && <button className="ae-bouton ae-bouton--contour history-more" type="button" disabled={loadingMore} onClick={() => { void chargerSuite(); }}>{loadingMore ? 'Chargement…' : "Afficher d'autres actions"}</button>}
    </section>}
    <p className="history-privacy">Aether enregistre les actions vérifiées de Claude Code, Cursor, Gemini CLI et Codex. Il n'enregistre jamais le contenu des échanges ni l'historique de navigation. Aucune note ni classement des salariés.</p>
  </section>;
}
