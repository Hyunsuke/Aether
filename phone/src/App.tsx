// Page téléphone du dirigeant (issue #21) : là où il décide en un geste.
// Réservée au dirigeant, aux associés et au prestataire connectés. Les réglages et les
// ordinateurs restent sur la console.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { creerApi, ErreurApi, ROLES_DECIDEURS, type Decision, type IA, type Organisation, type Personne, type Reglages } from './api.ts';
import { activerAlertes, etatAlertes, type EtatAlertes } from './alertes.ts';
import { CarteAlerte, CarteIa, LigneDecidee, ToutCouper } from './composants.tsx';

// VITE_API_URL=/ : le service est à la même adresse que la page (Mac mini : aether.hyunsuke.fr/telephone).
const BASE = import.meta.env.VITE_API_URL === '/' ? location.origin : import.meta.env.VITE_API_URL ?? 'http://localhost:4800';
const CLE_SESSION = 'aether.session';
const RAFRAICHIR_MS = 5000;

/** Adresse ouverte par la notification : /decisions/<id> ou /ias/<id> (IA inconnue, #34). */
const objetDemande = (chemin: string) => chemin.match(/\/(?:decisions|ias)\/([\w-]+)/)?.[1] ?? null;
/** Adresse ouverte par la notification « C'est moi » : /connexion/<demande_id> (#21, service : PHONE_URL/connexion/…). */
const connexionDemandee = (chemin: string) => chemin.match(/\/connexion\/([\w-]+)\/?$/)?.[1] ?? null;
/** Adresse ouverte par l'alerte de rafale (#33) : /?tout-couper. */
const toutCouperDemande = (url: string) => /[?&]tout-couper\b/.test(url);

export function App() {
  const [jeton, setJeton] = useState<string | null>(() => localStorage.getItem(CLE_SESSION));
  const api = useMemo(() => creerApi(BASE, () => jeton), [jeton]);
  const [moi, setMoi] = useState<{ personne: Personne; organisation: Organisation } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [connexion, setConnexion] = useState<string | null>(() => connexionDemandee(location.pathname));
  const connexionTraitee = useCallback(() => {
    setConnexion(null);
    history.replaceState(null, '', import.meta.env.BASE_URL);
  }, []);

  const quitter = useCallback(() => {
    localStorage.removeItem(CLE_SESSION);
    setJeton(null);
    setMoi(null);
  }, []);

  useEffect(() => {
    if (!jeton) return;
    api.moi()
      .then((r) => setMoi({ personne: r.personne, organisation: r.organisations[0] }))
      .catch((e: ErreurApi) => (e.statut === 401 ? quitter() : setErreur(e.message)));
  }, [api, jeton, quitter]);

  if (!jeton && connexion) {
    return (
      <Cadre>
        <section className="ae-carte">
          <h1 className="ae-titre">Connexion à confirmer</h1>
          <p className="ae-discret">Ce téléphone n’est pas connecté à Aether : il ne peut pas confirmer cette connexion. Ouvrez l’alerte sur le téléphone où vous recevez d’habitude les demandes.</p>
          <button className="ae-bouton ae-bouton--contour" type="button" onClick={connexionTraitee}>Se connecter sur ce téléphone</button>
        </section>
      </Cadre>
    );
  }
  if (!jeton) return <Connexion onConnecte={(j) => { localStorage.setItem(CLE_SESSION, j); setJeton(j); }} />;
  if (!moi) return <Cadre>{erreur ? <p role="alert">{erreur}</p> : <p className="ae-discret">Chargement…</p>}</Cadre>;
  // « C'est moi » concerne le compte de la personne, quel que soit son rôle.
  if (connexion) return <Cadre><ConfirmerConnexion api={api} demande={connexion} personne={moi.personne} onFini={connexionTraitee} /></Cadre>;
  if (!ROLES_DECIDEURS.includes(moi.personne.role)) {
    return (
      <Cadre>
        <section className="ae-carte">
          <h1 className="ae-titre">Page réservée</h1>
          <p className="ae-discret">Cette page sert au dirigeant et au prestataire pour répondre aux demandes. Votre ordinateur est protégé : rien à faire de votre côté.</p>
          <button className="ae-bouton ae-bouton--contour" type="button" onClick={quitter}>Se déconnecter</button>
        </section>
      </Cadre>
    );
  }
  return <Decisions api={api} personne={moi.personne} organisation={moi.organisation} onQuitter={quitter} />;
}

function Cadre(props: { children: React.ReactNode; droite?: React.ReactNode }) {
  return (
    <div className="page">
      <header className="entete">
        <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="ae-logo" />
        <span className="ae-titre marque">Aether</span>
        <span className="entete__droite">{props.droite}</span>
      </header>
      <main>{props.children}</main>
    </div>
  );
}

function Connexion(props: { onConnecte: (jeton: string) => void }) {
  const api = useMemo(() => creerApi(BASE, () => null), []);
  const [email, setEmail] = useState('');
  const [mdp, setMdp] = useState('');
  const [etat, setEtat] = useState<'saisie' | 'attente'>('saisie');
  const [erreur, setErreur] = useState<string | null>(null);
  return (
    <Cadre>
      <form
        className="ae-carte formulaire"
        onSubmit={async (e) => {
          e.preventDefault();
          setErreur(null);
          setEtat('attente');
          try {
            props.onConnecte(await api.connexion(email, mdp));
          } catch (err) {
            setErreur((err as Error).message);
            setEtat('saisie');
          }
        }}
      >
        <h1 className="ae-titre">Répondre aux demandes</h1>
        <p className="ae-discret">Connectez-vous une fois : les alertes arriveront ensuite sur ce téléphone.</p>
        <label>Email<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>Mot de passe<input type="password" autoComplete="current-password" required value={mdp} onChange={(e) => setMdp(e.target.value)} /></label>
        {erreur && <p role="alert" className="erreur">{erreur}</p>}
        <button className="ae-bouton ae-bouton--principal ae-bouton--large" type="submit" disabled={etat === 'attente'}>
          {etat === 'attente' ? 'Confirmez « C’est moi »…' : 'Se connecter'}
        </button>
      </form>
    </Cadre>
  );
}

function Decisions(props: { api: ReturnType<typeof creerApi>; personne: Personne; organisation: Organisation; onQuitter: () => void }) {
  const { api, organisation } = props;
  const [enAttente, setEnAttente] = useState<Decision[] | null>(null);
  const [recentes, setRecentes] = useState<Decision[]>([]);
  const [reglages, setReglages] = useState<Reglages>({ delai_minutes: 15, sans_reponse: 'bloquer' });
  const [coupe, setCoupe] = useState(organisation.disjoncteur_ouvert);
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [alertes, setAlertes] = useState<EtatAlertes | null>(null);
  const [focus, setFocus] = useState<string | null>(() => objetDemande(location.pathname));
  const [ias, setIas] = useState<IA[]>([]);
  const [nomsPostes, setNomsPostes] = useState<Record<string, string>>({});
  const postesConnus = useRef<Record<string, string>>({});
  const [rafale, setRafale] = useState(() => toutCouperDemande(location.search));

  const charger = useCallback(async () => {
    try {
      const [a, r, acc, i] = await Promise.all([api.decisions(organisation.id, 'en_attente'), api.decisions(organisation.id, 'recentes'), api.accueil(organisation.id), api.ias(organisation.id, 'a_regarder')]);
      // Les IA qui ont une correction (Ollama ouvert au réseau…) se règlent depuis la console.
      const inconnues = i.filter((x) => !x.correction);
      if (inconnues.some((x) => !(x.poste_id in postesConnus.current))) {
        postesConnus.current = Object.fromEntries((await api.postes(organisation.id)).map((p) => [p.id, p.nom]));
        setNomsPostes(postesConnus.current);
      }
      setIas(inconnues);
      setEnAttente(a);
      setRecentes(r);
      setCoupe(acc.disjoncteur_ouvert);
    } catch (e) {
      setMessage((e as Error).message);
    }
  }, [api, organisation.id]);

  useEffect(() => {
    charger();
    api.reglages(organisation.id).then(setReglages).catch(() => {});
    etatAlertes().then(setAlertes).catch(() => setAlertes('impossible'));
    const t = setInterval(() => document.visibilityState === 'visible' && charger(), RAFRAICHIR_MS);
    const visible = () => document.visibilityState === 'visible' && charger();
    document.addEventListener('visibilitychange', visible);
    // Le service worker signale qu'une notification a été touchée alors que la page était ouverte.
    const surMessage = (e: MessageEvent) => {
      // « C'est moi » touché alors que la page était ouverte : elle passe sur la confirmation.
      if (e.data?.type === 'ouvrir' && connexionDemandee(new URL(String(e.data.url), location.origin).pathname)) { location.assign(String(e.data.url)); return; }
      if (e.data?.type === 'ouvrir') { setRafale(toutCouperDemande(String(e.data.url))); setFocus(objetDemande(String(e.data.url))); charger(); }
    };
    navigator.serviceWorker?.addEventListener('message', surMessage);
    // Un rechargement de la page ne doit pas rouvrir la confirmation.
    if (toutCouperDemande(location.search)) history.replaceState(null, '', location.pathname);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', visible); navigator.serviceWorker?.removeEventListener('message', surMessage); };
  }, [api, charger, organisation.id]);

  async function agir(f: () => Promise<unknown>, apres: string) {
    setOccupe(true);
    setMessage(null);
    try {
      await f();
      setMessage(apres);
    } catch (e) {
      setMessage(e instanceof ErreurApi && e.statut === 409 ? 'Trop tard : cette demande a déjà été traitée, ou le délai est passé.' : (e as Error).message);
    } finally {
      setOccupe(false);
      await charger();
    }
  }

  // La décision ouverte depuis une notification passe en premier.
  const liste = enAttente ? [...enAttente].sort((a, b) => Number(b.id === focus) - Number(a.id === focus)) : null;
  const iasTriees = [...ias].sort((a, b) => Number(b.id === focus) - Number(a.id === focus));
  const carteIas = iasTriees.length > 0 && (
    <>
      <p className="ae-surtitre">{iasTriees.length === 1 ? 'Une IA inconnue à regarder' : `${iasTriees.length} IA inconnues à regarder`}</p>
      {iasTriees.map((ia) => (
        <CarteIa
          key={ia.id}
          ia={ia}
          poste={nomsPostes[ia.poste_id] ?? 'un ordinateur'}
          occupe={occupe}
          onGarder={() => agir(() => api.garderIa(ia.id), `${ia.nom} peut rester. Aether ne la signalera plus.`)}
          onRetirer={() => agir(() => api.retirerIa(ia.id), `${ia.nom} va être arrêtée sur l’ordinateur.`)}
        />
      ))}
    </>
  );
  // Une IA ouverte depuis sa notification passe avant les demandes.
  const iaDAbord = ias.some((x) => x.id === focus);

  return (
    <Cadre droite={<button className="ae-bouton ae-bouton--discret" type="button" onClick={props.onQuitter}>Se déconnecter</button>}>
      {message && <p className="ae-carte message" role="status">{message}</p>}

      {iaDAbord && carteIas}

      {liste === null ? (
        <p className="ae-discret">Chargement…</p>
      ) : liste.length === 0 && ias.length === 0 ? (
        <section className="ae-carte calme">
          <span className="ae-statut ae-statut--ok">OK</span>
          <h1 className="ae-titre">Rien à décider</h1>
          <p className="ae-discret">Aether vérifie chaque action avant qu’elle parte. Vous serez prévenu ici dès qu’une action demande votre accord.</p>
        </section>
      ) : liste.length === 0 ? null : (
        <>
          <p className="ae-surtitre">{liste.length === 1 ? 'Une action attend votre accord' : `${liste.length} actions attendent votre accord`}</p>
          {liste.map((d) => (
            <CarteAlerte
              key={d.id}
              d={d}
              reglages={reglages}
              occupe={occupe}
              onDecider={(resultat) => agir(() => api.decider(d.id, resultat), resultat === 'refusee' ? 'Bloqué. L’action n’est pas partie.' : 'Autorisé. Le salarié peut relancer l’action.')}
            />
          ))}
        </>
      )}

      {!iaDAbord && carteIas}

      {alertes && alertes !== 'actives' && <RecevoirAlertes etat={alertes} onActiver={async () => {
        try { setAlertes(await activerAlertes(api)); } catch { setMessage('Les alertes n’ont pas pu être activées sur ce téléphone.'); }
      }} />}

      <ToutCouper ouvert={coupe} occupe={occupe} rafale={rafale} onVu={() => setRafale(false)} onChanger={(ouvert) => agir(() => api.disjoncteur(organisation.id, ouvert), ouvert ? 'Tous les assistants d’IA sont coupés.' : 'Les assistants d’IA sont rétablis.')} />

      {recentes.length > 0 && (
        <section className="ae-carte">
          <h2 className="ae-titre petit-titre">Dernières décisions</h2>
          <ul className="decidees">
            {recentes.slice(0, 10).map((d) => (
              <LigneDecidee key={d.id} d={d} occupe={occupe} onRevenir={(resultat) => agir(() => api.revenir(d.id, resultat), 'Décision changée. L’action n’est pas rejouée.')} />
            ))}
          </ul>
        </section>
      )}
    </Cadre>
  );
}

/** « C'est moi » : une connexion à ce compte a été demandée sur un autre appareil (#21). */
function ConfirmerConnexion(props: { api: ReturnType<typeof creerApi>; demande: string; personne: Personne; onFini: () => void }) {
  const [etat, setEtat] = useState<'question' | 'envoi' | 'acceptee' | 'refusee' | 'expiree'>('question');
  const [erreur, setErreur] = useState<string | null>(null);

  async function repondre(accepter: boolean) {
    setEtat('envoi');
    setErreur(null);
    try {
      await props.api.confirmerConnexion(props.demande, accepter);
      setEtat(accepter ? 'acceptee' : 'refusee');
    } catch (e) {
      if (e instanceof ErreurApi && e.statut === 404) setEtat('expiree');
      else { setErreur((e as Error).message); setEtat('question'); }
    }
  }

  if (etat === 'acceptee' || etat === 'refusee' || etat === 'expiree') {
    const texte = {
      acceptee: 'C’est confirmé. Vous pouvez revenir sur l’autre appareil : la connexion s’ouvre.',
      refusee: 'Connexion refusée : personne n’est entré dans votre compte. Si vous ne savez pas qui a essayé, changez votre mot de passe.',
      expiree: 'Cette demande a expiré ou a déjà reçu une réponse. Si c’est vous, relancez la connexion sur l’autre appareil.',
    }[etat];
    return (
      <section className="ae-carte">
        {etat === 'acceptee' && <span className="ae-statut ae-statut--ok">OK</span>}
        <h1 className="ae-titre">{etat === 'refusee' ? 'Connexion refusée' : etat === 'expiree' ? 'Demande expirée' : 'Connexion confirmée'}</h1>
        <p className="ae-discret" role="status">{texte}</p>
        <button className="ae-bouton ae-bouton--contour" type="button" onClick={props.onFini}>Voir les demandes</button>
      </section>
    );
  }

  return (
    <section className="ae-carte">
      <h1 className="ae-titre">Est-ce bien vous ?</h1>
      <p>Quelqu’un vient de saisir le mot de passe de {props.personne.email} pour ouvrir Aether sur un autre appareil.</p>
      <p className="ae-discret">Si ce n’est pas vous, refusez : la connexion ne s’ouvrira pas.</p>
      {erreur && <p role="alert" className="erreur">{erreur}</p>}
      <div className="ae-alerte__actions">
        <button className="ae-bouton ae-bouton--bloquer ae-bouton--large" type="button" disabled={etat === 'envoi'} onClick={() => repondre(false)}>
          Ce n’est pas moi
        </button>
        <button className="ae-bouton ae-bouton--principal ae-bouton--large" type="button" disabled={etat === 'envoi'} onClick={() => repondre(true)}>
          C’est moi
        </button>
      </div>
    </section>
  );
}

function RecevoirAlertes(props: { etat: EtatAlertes; onActiver: () => void }) {
  if (props.etat === 'ecran_accueil') {
    return (
      <section className="ae-carte">
        <h2 className="ae-titre petit-titre">Recevoir les alertes</h2>
        <p className="ae-discret">Sur iPhone : touchez Partager, puis « Sur l’écran d’accueil ». Ouvrez ensuite Aether depuis l’icône.</p>
      </section>
    );
  }
  if (props.etat === 'impossible' || props.etat === 'refusees') {
    return (
      <p className="ae-discret petit">
        {props.etat === 'refusees' ? 'Les alertes sont refusées dans les réglages du téléphone.' : 'Ce navigateur ne reçoit pas les alertes.'} Gardez cette page ouverte, ou utilisez l’application ntfy.
      </p>
    );
  }
  return (
    <button className="ae-bouton ae-bouton--principal ae-bouton--large" type="button" onClick={props.onActiver}>
      Recevoir les alertes sur ce téléphone
    </button>
  );
}
