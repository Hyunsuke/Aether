// Composants de la page téléphone. Structure d'une alerte (ui/LEXIQUE.md) : la question,
// pourquoi c'est suspect, notre conseil, Bloquer puis Autoriser quand même, ce qui se passe
// sans réponse.

import { useEffect, useRef, useState } from 'react';
import { delaiEcoule, heure, phraseDelai, phraseResultat, prenomDuPoste, revisable, type Decision, type IA, type Reglages } from './api.ts';

export function CarteAlerte(props: {
  d: Decision;
  reglages: Reglages;
  occupe: boolean;
  onDecider: (resultat: 'autorisee' | 'refusee') => void;
}) {
  const { d, reglages } = props;
  const [, rafraichir] = useState(0);
  useEffect(() => {
    const t = setInterval(() => rafraichir((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);
  const ecoule = delaiEcoule(d.cree_le, d.expire_le, reglages.delai_minutes);
  return (
    <article className="ae-alerte" aria-live="polite">
      <div className="ae-alerte__entete">
        <span className="ae-alerte__pastille" />
        Action en attente · {d.poste?.nom ?? 'un ordinateur'}{d.cree_le ? ` · ${heure(d.cree_le)}` : ''}
      </div>
      <h2 className="ae-alerte__question">{d.question}</h2>
      <p className="ae-alerte__pourquoi">{d.pourquoi}</p>
      {d.mot_du_salarie && (
        <blockquote className="mot">
          <span className="ae-discret">{prenomDuPoste(d.poste?.nom ?? '')} a écrit :</span> « {d.mot_du_salarie} »
        </blockquote>
      )}
      <p className="ae-alerte__conseil">{d.conseil === 'autoriser' ? 'Nous vous conseillons d’autoriser.' : 'Nous vous conseillons de bloquer.'}</p>
      <div>
        <div className="ae-progression ae-progression--delai"><span style={{ width: `${Math.round(ecoule * 100)}%` }} /></div>
        <p className="ae-alerte__delai">{phraseDelai(d.expire_le, reglages.sans_reponse)}</p>
      </div>
      <div className="ae-alerte__actions">
        <button className="ae-bouton ae-bouton--bloquer ae-bouton--large" type="button" disabled={props.occupe} onClick={() => props.onDecider('refusee')}>
          Bloquer
        </button>
        <button className="ae-bouton ae-bouton--principal ae-bouton--large" type="button" disabled={props.occupe} onClick={() => props.onDecider('autorisee')}>
          Autoriser quand même
        </button>
      </div>
    </article>
  );
}

export function LigneDecidee(props: { d: Decision; occupe: boolean; onRevenir: (resultat: 'autorisee' | 'refusee') => void }) {
  const { d } = props;
  const statut = d.resultat === 'autorisee' ? 'ok' : 'bloque';
  return (
    <li className="ligne-decidee">
      <span className={`ae-statut ae-statut--${statut === 'ok' ? 'ok' : 'bloque'}`}>{statut === 'ok' ? 'OK' : 'Bloqué'}</span>
      <div>
        <p className="ligne-decidee__question">{d.question}</p>
        <p className="ae-discret petit">{phraseResultat(d)}{d.decidee_le ? ` · ${heure(d.decidee_le)}` : ''}</p>
        {revisable(d) && (
          <button className="ae-bouton ae-bouton--discret" type="button" disabled={props.occupe} onClick={() => props.onRevenir(d.resultat === 'autorisee' ? 'refusee' : 'autorisee')}>
            {d.resultat === 'autorisee' ? 'Finalement, bloquer' : 'Finalement, autoriser'}
          </button>
        )}
      </div>
    </li>
  );
}

/** « Tout couper », avec confirmation (ui/LEXIQUE.md : coupure d'urgence). */
/** `rafale` : ouvert depuis l'alerte « beaucoup de demandes sensibles » (#33), la confirmation s'affiche d'elle-même. */
export function ToutCouper(props: { ouvert: boolean; occupe: boolean; rafale?: boolean; onVu?: () => void; onChanger: (ouvert: boolean) => void }) {
  const dialogue = useRef<HTMLDialogElement>(null);
  // Garde l'explication affichée tant que la confirmation ouverte par l'alerte est visible.
  const [montrerRafale, setMontrerRafale] = useState(false);
  useEffect(() => { if (props.rafale) setMontrerRafale(true); }, [props.rafale]);
  useEffect(() => {
    if (!props.rafale) return;
    if (!props.ouvert && !dialogue.current?.open) dialogue.current?.showModal();
    props.onVu?.();
  }, [props.rafale]);
  if (props.ouvert) {
    return (
      <section className="ae-carte ae-carte--sombre coupure">
        <p className="ae-titre">Tous les assistants d’IA sont coupés</p>
        <p className="ae-discret">Les ordinateurs et les emails continuent de marcher.</p>
        <button className="ae-bouton ae-bouton--principal ae-bouton--large" type="button" disabled={props.occupe} onClick={() => props.onChanger(false)}>
          Rétablir
        </button>
      </section>
    );
  }
  return (
    <>
      <button className="ae-bouton ae-bouton--contour ae-bouton--large" type="button" onClick={() => { setMontrerRafale(false); dialogue.current?.showModal(); }}>
        Tout couper
      </button>
      <dialog className="ae-confirmation" ref={dialogue}>
        <h2>Couper tous les assistants d’IA de l’entreprise ?</h2>
        {montrerRafale && <p>Les assistants d’IA ont fait beaucoup de demandes sensibles en quelques minutes. Aether les bloque déjà ; si vous ne l’expliquez pas, coupez tout.</p>}
        <p>Les ordinateurs et les emails continuent de marcher. Vous pourrez rétablir à tout moment.</p>
        <div className="ae-confirmation__actions">
          <button className="ae-bouton ae-bouton--contour" type="button" onClick={() => dialogue.current?.close()}>Annuler</button>
          <button className="ae-bouton ae-bouton--bloquer" type="button" disabled={props.occupe} onClick={() => { dialogue.current?.close(); props.onChanger(true); }}>
            Tout couper
          </button>
        </div>
      </dialog>
    </>
  );
}

/**
 * IA inconnue sans hooks (#34) : Aether la voit mais ne peut pas vérifier ses actions.
 * « Elle peut rester » ou « La retirer » (l'agent du poste arrête le programme).
 */
export function CarteIa(props: { ia: IA; poste: string; occupe: boolean; onGarder: () => void; onRetirer: () => void }) {
  const { ia } = props;
  return (
    <article className="ae-alerte" aria-live="polite">
      <div className="ae-alerte__entete">
        <span className="ae-alerte__pastille" />
        IA inconnue · {props.poste}
      </div>
      <h2 className="ae-alerte__question">{ia.nom} est apparue sur l’ordinateur de {prenomDuPoste(props.poste)}</h2>
      <p className="ae-alerte__pourquoi">{ia.pourquoi}</p>
      <p className="ae-alerte__conseil">Si personne ne la connaît, retirez-la.</p>
      <div className="ae-alerte__actions">
        <button className="ae-bouton ae-bouton--bloquer ae-bouton--large" type="button" disabled={props.occupe} onClick={props.onRetirer}>
          La retirer
        </button>
        <button className="ae-bouton ae-bouton--contour ae-bouton--large" type="button" disabled={props.occupe} onClick={props.onGarder}>
          Elle peut rester
        </button>
      </div>
    </article>
  );
}
