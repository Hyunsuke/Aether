import { useEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import { readPendingCorrections, reconcileCorrections, savePendingCorrections } from './homeState.ts';
import type { Accueil, IA, Statut } from './types.ts';

type Dashboard = { accueil: Accueil; ias: IA[] };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Aether n'a pas pu le faire. Réessayez dans un instant.";
}

function statusLabel(status: Statut): string {
  return status === 'ok' ? 'OK' : status === 'bloque' ? 'Bloqué' : 'À regarder';
}

async function loadDashboard(token: string, organisationId: string, isProvider: boolean): Promise<Dashboard> {
  const [accueil, ias] = await Promise.all([api.accueil(token, organisationId), api.ias(token, organisationId)]);
  if (isProvider) return { accueil, ias };
  // Le serveur devra aussi appliquer cette restriction ; la console ne
  // conserve aucun détail technique pour un compte dirigeant.
  return {
    accueil: { ...accueil, a_regarder: accueil.a_regarder.map((point) => ({ ...point, detail_technique: '', ia: { ...point.ia, details_techniques: [] } })) },
    ias: ias.map((ia) => ({ ...ia, details_techniques: [] })),
  };
}

export function HomePage({ token, organisationId, isProvider, onInstaller }: { token: string; organisationId: string; isProvider: boolean; onInstaller?: () => void }) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [actionError, setActionError] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [corrections, setCorrections] = useState<Set<string>>(() => readPendingCorrections(sessionStorage, organisationId));
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [followupIa, setFollowupIa] = useState<IA | null>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const followupRef = useRef<HTMLDialogElement>(null);

  useEffect(() => { savePendingCorrections(sessionStorage, organisationId, corrections); }, [organisationId, corrections]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    loadDashboard(token, organisationId, isProvider).then((value) => {
      if (!active) return;
      setDashboard(value);
      setCorrections((current) => reconcileCorrections(current, value.ias));
      setLoading(false);
    }).catch((cause) => {
      if (!active) return;
      setLoadError(errorText(cause));
      setLoading(false);
    });
    return () => { active = false; };
  }, [token, organisationId, isProvider, refresh]);

  async function correct(ia: IA) {
    if (busy || corrections.has(ia.id)) return;
    setBusy(true);
    setActionError('');
    setFeedback('');
    try {
      const command = await api.corrigerIa(token, ia.id);
      if (command.etat === 'echec') throw new Error('La correction n’a pas pu être appliquée.');
      if (command.etat === 'en_attente') {
        setCorrections((current) => new Set(current).add(ia.id));
        setFeedback(`Correction demandée pour ${ia.nom}. Son application sur l'ordinateur reste à confirmer.`);
      } else {
        setFeedback(`Correction appliquée pour ${ia.nom}. L'accueil est en cours d'actualisation.`);
        setRefresh((value) => value + 1);
      }
    } catch (cause) { setActionError(errorText(cause)); }
    finally { setBusy(false); }
  }

  async function validate(ia: IA) {
    if (busy || corrections.has(ia.id)) return;
    setBusy(true);
    setActionError('');
    setFeedback('');
    try {
      await api.validerIa(token, ia.id);
      setFeedback(`${ia.nom} a été validée.`);
      setRefresh((value) => value + 1);
    } catch (cause) { setActionError(errorText(cause)); }
    finally { setBusy(false); }
  }

  async function toggleEmergency(open: boolean) {
    setBusy(true);
    setActionError('');
    setConfirmError('');
    setFeedback('');
    try {
      const result = await api.disjoncteur(token, organisationId, open);
      setDashboard((current) => current && { ...current, accueil: { ...current.accueil, disjoncteur_ouvert: result.disjoncteur_ouvert } });
      if (open) confirmRef.current?.close();
      setFeedback(result.disjoncteur_ouvert ? 'La coupure a été demandée pour tous les ordinateurs.' : 'Le rétablissement a été demandé pour tous les ordinateurs.');
      setRefresh((value) => value + 1);
    } catch (cause) {
      if (open) setConfirmError(errorText(cause));
      else setActionError(errorText(cause));
    } finally { setBusy(false); }
  }

  function toggleDetails(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function finishCorrectionFollowup(ia: IA) {
    followupRef.current?.close();
    setFollowupIa(null);
    setCorrections((current) => {
      const next = new Set(current);
      next.delete(ia.id);
      return next;
    });
    setFeedback(`Après vérification sur l'ordinateur, vous pouvez choisir une autre action pour ${ia.nom}.`);
  }

  if (!dashboard && loading) return <p className="home-loading" role="status">Chargement de l'accueil…</p>;
  if (!dashboard) return <section className="ae-carte home-error" role="alert"><h2 className="ae-titre">L'accueil est indisponible</h2><p>{loadError}</p><button className="ae-bouton ae-bouton--contour" type="button" onClick={() => setRefresh((value) => value + 1)}>Réessayer</button></section>;

  const { accueil, ias } = dashboard;
  const counts = {
    ok: ias.filter((ia) => ia.statut === 'ok').length,
    a_regarder: ias.filter((ia) => ia.statut === 'a_regarder').length,
    bloque: ias.filter((ia) => ia.statut === 'bloque').length,
  };

  return <div className="home-page">
    {feedback && <p className="home-feedback" role="status">{feedback}</p>}
    {actionError && <p className="form-message form-message--error" role="alert">{actionError}</p>}
    {loadError && <p className="form-message form-message--error" role="alert">L'actualisation a échoué : {loadError} Les chiffres affichés peuvent être périmés. <button className="ae-lien" type="button" onClick={() => setRefresh((value) => value + 1)}>Réessayer</button></p>}
    {loading && <p className="ae-discret home-refresh" role="status">Actualisation…</p>}

    <section className="home-intro" aria-labelledby="home-title">
      <div><span className="ae-surtitre">Accueil</span><h1 id="home-title" className="ae-titre">{accueil.phrase}</h1><p>{accueil.a_regarder.length ? 'Environ 2 minutes. Le reste est sous contrôle.' : 'Aucun point ne demande votre attention.'}</p></div>
      <div className="home-postes"><strong>{accueil.postes.proteges} / {accueil.postes.prevus}</strong><span>ordinateurs protégés</span><div className="ae-progression" aria-label={`${accueil.postes.proteges} ordinateurs protégés sur ${accueil.postes.prevus}`}><span style={{ width: `${Math.min(100, Math.round(100 * accueil.postes.proteges / Math.max(1, accueil.postes.prevus)))}%` }} /></div></div>
    </section>

    {onInstaller && accueil.postes.proteges === 0 && <section className="ae-carte home-installer" aria-labelledby="home-installer-title">
      <div><h2 id="home-installer-title" className="ae-titre">Installez Aether sur un premier Mac</h2><p>Sur le vôtre : une commande, puis « Se connecter » avec ce compte. Pour les autres : un lien d'invitation à envoyer.</p></div>
      <button className="ae-bouton ae-bouton--principal" type="button" onClick={onInstaller}>Installer Aether</button>
    </section>}

    <div className="home-columns">
      <div className="home-primary">
        {accueil.a_regarder.length > 0 && <section className="home-points" aria-labelledby="points-title">
          <h3 id="points-title" className="home-section-title">À regarder maintenant</h3>
          {accueil.a_regarder.map((point) => <article key={point.ia.id} className="ae-alerte home-alert">
            <div className="ae-alerte__entete"><span className="ae-alerte__pastille" />{point.ia.nom}<span className="ae-statut ae-statut--a-regarder">À regarder</span></div>
            <h4 className="ae-alerte__question">{point.titre}</h4>
            {point.explication && <p className="ae-alerte__conseil">Notre conseil : {point.explication}</p>}
            {corrections.has(point.ia.id) && <div className="home-pending" role="status"><strong>Correction demandée · résultat encore inconnu</strong><p>Aether ne peut pas confirmer ici si la demande a réussi ou échoué. Vérifiez sur l'ordinateur avant de choisir une autre action.</p><div><button className="ae-bouton ae-bouton--discret" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Actualiser</button><button className="ae-bouton ae-bouton--discret" type="button" onClick={() => { setFollowupIa(point.ia); followupRef.current?.showModal(); }}>J'ai vérifié sur l'ordinateur</button></div></div>}
            <div className="home-alert__actions">
              <button className="ae-bouton ae-bouton--principal" type="button" disabled={busy || loading || !point.peut_corriger || corrections.has(point.ia.id)} onClick={() => { void correct(point.ia); }}>Corriger pour moi</button>
              <button className="ae-bouton ae-bouton--contour" type="button" disabled={busy || loading || corrections.has(point.ia.id)} onClick={() => { void validate(point.ia); }}>C'est normal, je valide</button>
              {isProvider && point.detail_technique && <button className="ae-bouton ae-bouton--discret" type="button" aria-expanded={expanded.has(point.ia.id)} aria-controls={`details-${point.ia.id}`} onClick={() => toggleDetails(point.ia.id)}>{expanded.has(point.ia.id) ? 'Masquer le détail' : 'Voir le détail'}</button>}
            </div>
            {isProvider && point.detail_technique && expanded.has(point.ia.id) && <div id={`details-${point.ia.id}`} className="home-technical"><strong>Détail technique</strong><p>{point.detail_technique}</p></div>}
          </article>)}
        </section>}

        <section className="ae-carte home-inventory" aria-labelledby="inventory-title">
          <div className="home-inventory__heading"><div><span className="ae-surtitre">Vue d'ensemble</span><h3 id="inventory-title" className="ae-titre">Les IA de l'entreprise</h3></div><span className="home-inventory__total">{ias.length} trouvée{ias.length > 1 ? 's' : ''}</span></div>
          <div className="home-status-counts"><span className="ae-statut ae-statut--ok">{counts.ok} OK</span><span className="ae-statut ae-statut--a-regarder">{counts.a_regarder} À regarder</span><span className="ae-statut ae-statut--bloque">{counts.bloque} Bloqué</span></div>
          {ias.length === 0 ? <p className="ae-discret">Aucune IA trouvée pour le moment.</p> : <div className="home-ia-list">{ias.map((ia) => <div key={ia.id} className="ae-ligne-ia"><span className="ae-ligne-ia__initiales" aria-hidden="true">{ia.nom.slice(0, 2)}</span><span className="ae-ligne-ia__texte"><span className="ae-ligne-ia__nom">{ia.nom}</span><span className="ae-ligne-ia__resume">{ia.pourquoi}</span></span><span className={`ae-statut ae-statut--${ia.statut === 'a_regarder' ? 'a-regarder' : ia.statut}`}>{statusLabel(ia.statut)}</span></div>)}</div>}
        </section>
      </div>

      <aside className="home-aside" aria-label="Semaine et contact">
        <section className="ae-carte ae-carte--sombre home-week" aria-labelledby="week-title"><span className="home-aside-eyebrow">Cette semaine</span><h3 id="week-title" className="ae-titre">Aether veille</h3><div className="home-week__metrics"><div><strong>{accueil.semaine.actions_verifiees}</strong><span>actions vérifiées</span></div><div><strong>{accueil.semaine.actions_bloquees}</strong><span>actions bloquées</span></div><div><strong>{accueil.semaine.alertes_envoyees}</strong><span>alertes envoyées</span></div></div></section>
        <section className="ae-carte home-contact" aria-labelledby="contact-title"><span className="ae-surtitre">À vos côtés</span><h3 id="contact-title" className="ae-titre">Votre prestataire</h3>{accueil.prestataire ? <><strong>{accueil.prestataire.nom}</strong><a href={`mailto:${accueil.prestataire.email}`}>{accueil.prestataire.email}</a></> : <p>Aucun prestataire renseigné.</p>}</section>
        <section className={`ae-carte home-emergency${accueil.disjoncteur_ouvert ? ' home-emergency--active' : ''}`} aria-labelledby="emergency-title"><span className="ae-surtitre">En cas de doute</span><h3 id="emergency-title" className="ae-titre">{accueil.disjoncteur_ouvert ? 'Tous les assistants sont coupés' : 'Une urgence ?'}</h3><p>{accueil.disjoncteur_ouvert ? 'Vous pouvez rétablir les assistants à tout moment.' : 'Coupez les assistants d’IA de l’entreprise en un geste.'}</p>{accueil.disjoncteur_ouvert ? <button className="ae-bouton ae-bouton--principal" type="button" disabled={busy || loading} onClick={() => { void toggleEmergency(false); }}>Rétablir</button> : <button className="ae-bouton ae-bouton--bloquer" type="button" disabled={busy || loading} onClick={() => { setConfirmError(''); confirmRef.current?.showModal(); }}>Tout couper</button>}</section>
      </aside>
    </div>

    <dialog ref={confirmRef} className="ae-confirmation" aria-labelledby="confirm-title">
      <h2 id="confirm-title">Couper tous les assistants d'IA de l'entreprise ?</h2>
      <p>Les ordinateurs et les emails continuent de marcher. Vous pourrez rétablir à tout moment.</p>
      {confirmError && <p className="form-message form-message--error" role="alert">{confirmError}</p>}
      <div className="ae-confirmation__actions"><button className="ae-bouton ae-bouton--contour" type="button" disabled={busy} onClick={() => confirmRef.current?.close()}>Annuler</button><button className="ae-bouton ae-bouton--bloquer" type="button" disabled={busy} onClick={() => { void toggleEmergency(true); }}>{busy ? 'Coupure…' : 'Oui, tout couper'}</button></div>
    </dialog>
    <dialog ref={followupRef} className="ae-confirmation" aria-labelledby="followup-title" onClose={() => setFollowupIa(null)}>
      <h2 id="followup-title">La correction de {followupIa?.nom} n'est plus en cours ?</h2>
      <p>Ne reprenez la main qu'après avoir vérifié sur l'ordinateur. Aether ne peut pas confirmer le résultat de cette demande dans cet écran.</p>
      <div className="ae-confirmation__actions"><button className="ae-bouton ae-bouton--contour" type="button" onClick={() => followupRef.current?.close()}>Annuler</button><button className="ae-bouton ae-bouton--principal" type="button" disabled={!followupIa} onClick={() => { if (followupIa) finishCorrectionFollowup(followupIa); }}>Oui, j'ai vérifié</button></div>
    </dialog>
  </div>;
}
