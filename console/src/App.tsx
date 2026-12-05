import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import logo from '../../ui/logo.svg';
import { api, type Inscription } from './api.ts';
import { closeSession, forgetSessionOnDevice, isAuthError, PENDING_SIGNUP_KEY, readPendingSignup, savePendingSignup, STORAGE_KEY, type PendingSignup } from './session.ts';
import type { AccueilSommaire, Moi, Session } from './types.ts';

type View = 'chargement' | 'connexion' | 'inscription' | 'verification' | 'attente' | 'bienvenue' | 'app' | 'mot-de-passe' | 'session-indisponible';
type Page = 'accueil' | 'historique' | 'equipe' | 'reglages';
type Account = Moi & { token: string };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Aether n'a pas pu le faire. Réessayez dans un instant.";
}

function Brand({ inverse = false }: { inverse?: boolean }) {
  return <div className={`brand${inverse ? ' brand--inverse' : ''}`}>
    <img src={logo} alt="" className="brand__logo" />
    <span>Aether</span>
  </div>;
}

function AuthFrame({ children, title, lead, step }: { children: ReactNode; title: string; lead: string; step?: string }) {
  return <div className="auth-layout">
    <aside className="auth-intro">
      <Brand inverse />
      <div className="auth-intro__body">
        <span className="auth-intro__eyebrow">Une IA bien entourée</span>
        <h1>Gardez la main sur les assistants d'IA de votre entreprise.</h1>
        <p>Aether surveille les assistants d'IA, pas les personnes.</p>
      </div>
      <p className="auth-intro__foot">Un regard clair sur ce qui compte.</p>
    </aside>
    <main className="auth-main">
      <div className="auth-card">
        {step && <p className="auth-step">{step}</p>}
        <h2 className="ae-titre">{title}</h2>
        <p className="auth-lead">{lead}</p>
        {children}
      </div>
    </main>
  </div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="form-field"><span>{label}</span>{children}</label>;
}

function Login({ onLogin, onSignup, onForgot, onVerify, message }: {
  onLogin: (email: string, password: string) => Promise<void>;
  onSignup: () => void;
  onForgot: () => void;
  onVerify?: () => void;
  message: string;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { await onLogin(email.trim(), password); }
    catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  return <AuthFrame title="Ravi de vous revoir" lead="Connectez-vous pour retrouver votre entreprise.">
    <form className="form-stack" onSubmit={submit}>
      <Field label="Adresse e-mail"><input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
      <Field label="Mot de passe"><input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
      <button className="ae-lien auth-forgot" type="button" onClick={onForgot}>Mot de passe oublié ?</button>
      {(error || message) && <p className="form-message form-message--error" role="alert">{error || message}</p>}
      <button className="ae-bouton ae-bouton--principal form-submit" type="submit" disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
    </form>
    {onVerify && <button className="ae-lien auth-back" type="button" onClick={onVerify}>J'ai déjà un code de vérification</button>}
    <p className="auth-switch">Vous découvrez Aether ? <button className="ae-lien" type="button" onClick={onSignup}>Créer mon compte</button></p>
  </AuthFrame>;
}

function Signup({ onSignup, onLogin }: { onSignup: (values: Inscription) => Promise<void>; onLogin: () => void }) {
  const [values, setValues] = useState<Inscription>({ nom: '', email: '', mot_de_passe: '', organisation: { nom: '', metier: 'cabinet_comptable', postes_prevus: 1 } });
  const [postesPrevus, setPostesPrevus] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!values.nom.trim() || !values.organisation.nom.trim() || !Number.isInteger(Number(postesPrevus)) || Number(postesPrevus) < 1) {
      setError('Complétez votre nom, votre entreprise et le nombre d’ordinateurs.');
      return;
    }
    setBusy(true);
    setError('');
    try { await onSignup({ ...values, email: values.email.trim(), nom: values.nom.trim(), organisation: { ...values.organisation, nom: values.organisation.nom.trim(), postes_prevus: Number(postesPrevus) } }); }
    catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  return <AuthFrame step="Étape 1 sur 2" title="Créons votre espace" lead="Quelques informations suffisent pour commencer.">
    <form className="form-stack" onSubmit={submit}>
      <Field label="Votre nom"><input autoComplete="name" required value={values.nom} onChange={(event) => setValues({ ...values, nom: event.target.value })} /></Field>
      <Field label="Adresse e-mail professionnelle"><input type="email" autoComplete="email" required value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} /></Field>
      <Field label="Mot de passe (12 caractères minimum)"><input type="password" autoComplete="new-password" minLength={12} required value={values.mot_de_passe} onChange={(event) => setValues({ ...values, mot_de_passe: event.target.value })} /></Field>
      <div className="form-separator" />
      <Field label="Nom de l'entreprise"><input autoComplete="organization" required value={values.organisation.nom} onChange={(event) => setValues({ ...values, organisation: { ...values.organisation, nom: event.target.value } })} /></Field>
      <Field label="Votre activité"><select value={values.organisation.metier} onChange={(event) => setValues({ ...values, organisation: { ...values.organisation, metier: event.target.value } })}>
        <option value="cabinet_comptable">Cabinet comptable</option>
        <option value="agence_immobiliere">Agence immobilière</option>
        <option value="cabinet_sante">Cabinet de santé</option>
        <option value="artisan_btp">Artisan du bâtiment</option>
        <option value="autre">Autre</option>
      </select></Field>
      <Field label="Combien d'ordinateurs dans l'entreprise ?"><input type="number" min="1" max="10000" inputMode="numeric" required value={postesPrevus} onChange={(event) => setPostesPrevus(event.target.value)} /></Field>
      {error && <p className="form-message form-message--error" role="alert">{error}</p>}
      <button className="ae-bouton ae-bouton--principal form-submit" type="submit" disabled={busy}>{busy ? 'Création…' : 'Créer mon compte'}</button>
    </form>
    <p className="auth-switch">Déjà un compte ? <button className="ae-lien" type="button" onClick={onLogin}>Se connecter</button></p>
  </AuthFrame>;
}

function Verification({ email, onVerify, onBack }: { email: string; onVerify: (code: string) => Promise<void>; onBack: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) { setError('Saisissez les six chiffres du code.'); return; }
    setBusy(true);
    setError('');
    try { await onVerify(code); }
    catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  return <AuthFrame step="Étape 2 sur 2" title="Vérifions votre adresse" lead={`Saisissez le code à six chiffres envoyé à ${email}.`}>
    <form className="form-stack" onSubmit={submit}>
      <Field label="Code de vérification"><input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} /></Field>
      {error && <p className="form-message form-message--error" role="alert">{error}</p>}
      <button className="ae-bouton ae-bouton--principal form-submit" type="submit" disabled={busy}>{busy ? 'Vérification…' : 'Vérifier mon adresse'}</button>
    </form>
    <button className="ae-lien auth-back" type="button" onClick={onBack}>Retour à la connexion</button>
  </AuthFrame>;
}

function Waiting({ lieu, onCancel, error }: { lieu: string; onCancel: () => void; error: string }) {
  return <AuthFrame title="Confirmez que c'est bien vous" lead="Une demande « C'est moi » vient d'être envoyée sur votre téléphone.">
    <div className="waiting-panel" role="status" aria-live="polite">
      <span className="waiting-panel__pulse" aria-hidden="true" />
      <div><strong>Nous attendons votre confirmation</strong><span>{lieu}</span></div>
    </div>
    <p className="auth-hint">La page s'ouvrira dès que vous aurez confirmé la connexion.</p>
    {error && <p className="form-message form-message--error" role="alert">{error}</p>}
    <button className="ae-bouton ae-bouton--contour form-submit" type="button" onClick={onCancel}>Annuler</button>
  </AuthFrame>;
}

function Welcome({ name, organisation, postes, demoOrganisation, onContinue }: { name: string; organisation: string; postes: number; demoOrganisation: string; onContinue: () => void }) {
  return <AuthFrame title={`Bienvenue, ${name.split(' ')[0]} !`} lead="Votre espace est prêt.">
    <div className="welcome-summary">
      <span className="ae-surtitre">Votre entreprise</span>
      <strong>{organisation}</strong>
      <p>{postes} ordinateur{postes > 1 ? 's' : ''} à protéger</p>
    </div>
    {organisation !== demoOrganisation && <p className="auth-hint">Cet environnement d'essai présente ensuite les données d'une entreprise fictive.</p>}
    <button className="ae-bouton ae-bouton--principal form-submit" type="button" onClick={onContinue}>Découvrir mon espace</button>
  </AuthFrame>;
}

function Forgot({ onBack }: { onBack: () => void }) {
  return <AuthFrame title="Mot de passe oublié" lead="La récupération de mot de passe n'est pas encore disponible dans cet environnement d'essai.">
    <p className="auth-hint">Contactez votre prestataire pour retrouver l'accès à votre compte.</p>
    <button className="ae-bouton ae-bouton--contour form-submit" type="button" onClick={onBack}>Retour à la connexion</button>
  </AuthFrame>;
}

function SessionUnavailable({ error, onRetry, onLogout, onForget }: { error: string; onRetry: () => void; onLogout: () => Promise<void>; onForget: () => void }) {
  const [logoutError, setLogoutError] = useState('');
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    setLogoutError('');
    try { await onLogout(); }
    catch (cause) { setLogoutError(errorText(cause)); setBusy(false); }
  }

  return <AuthFrame title="Votre espace est momentanément indisponible" lead="Votre session est conservée. Réessayez dans un instant.">
    {error && <p className="form-message form-message--error" role="alert">{error}</p>}
    {logoutError && <p className="form-message form-message--error" role="alert">La déconnexion n'a pas été confirmée. {logoutError} Vous pouvez réessayer ou quitter cet appareil. Si vous quittez maintenant, l'accès local sera effacé, mais la session en ligne peut rester active. <button className="ae-lien" type="button" onClick={onForget}>Quitter cet appareil</button></p>}
    <div className="recovery-actions">
      <button className="ae-bouton ae-bouton--principal" type="button" onClick={onRetry}>Réessayer</button>
      <button className="ae-bouton ae-bouton--contour" type="button" disabled={busy} onClick={() => { void logout(); }}>{busy ? 'Déconnexion…' : 'Se déconnecter'}</button>
    </div>
  </AuthFrame>;
}

function HomeSummary({ token, organisationId }: { token: string; organisationId: string }) {
  const [summary, setSummary] = useState<AccueilSommaire | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    api.accueil(token, organisationId).then((value) => { if (active) setSummary(value); }).catch((cause) => { if (active) setError(errorText(cause)); });
    return () => { active = false; };
  }, [token, organisationId, retry]);

  if (error) return <div className="ae-carte"><p role="alert">{error}</p><button className="ae-bouton ae-bouton--contour" type="button" onClick={() => { setError(''); setRetry(retry + 1); }}>Réessayer</button></div>;
  if (!summary) return <p role="status">Chargement de l'accueil…</p>;
  return <div className="overview-grid">
    <article className="ae-carte overview-highlight"><span className="ae-surtitre">À garder en vue</span><h2 className="ae-titre">{summary.phrase}</h2><p>Retrouvez ici ce qui mérite votre attention.</p></article>
    <article className="ae-carte ae-carte--sombre overview-count"><span className="ae-discret">Ordinateurs protégés</span><strong>{summary.postes.proteges} / {summary.postes.prevus}</strong><div className="ae-progression"><span style={{ width: `${Math.min(100, Math.round(100 * summary.postes.proteges / Math.max(1, summary.postes.prevus)))}%` }} /></div></article>
  </div>;
}

function AppShell({ account, onLogout, onForget }: { account: Account; onLogout: () => Promise<void>; onForget: () => void }) {
  const [page, setPage] = useState<Page>('accueil');
  const [organisationId, setOrganisationId] = useState(account.organisations[0]?.id ?? '');
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const organisation = account.organisations.find((item) => item.id === organisationId) ?? account.organisations[0];
  const isProvider = account.personne.role === 'prestataire';
  const pages: { id: Page; label: string }[] = isProvider ? [
    { id: 'accueil', label: 'Accueil' }, { id: 'historique', label: 'Historique' },
  ] : [
    { id: 'accueil', label: 'Accueil' }, { id: 'historique', label: 'Historique' }, { id: 'equipe', label: 'Équipe' }, { id: 'reglages', label: 'Réglages' },
  ];
  const titles: Record<Page, string> = { accueil: 'Votre entreprise en un regard', historique: 'Historique', equipe: 'Équipe', reglages: 'Réglages' };

  async function requestLogout() {
    setLogoutBusy(true);
    setLogoutError('');
    try { await onLogout(); }
    catch (cause) { setLogoutError(errorText(cause)); setLogoutBusy(false); }
  }

  const organisationPicker = account.organisations.length > 1 ? <label className="organisation-picker">Entreprise suivie
    <select value={organisation?.id} onChange={(event) => setOrganisationId(event.target.value)}>
      {account.organisations.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
    </select>
  </label> : null;

  return <div className="app-layout">
    <aside className="app-sidebar">
      <Brand inverse />
      <div className="app-sidebar__org">{organisationPicker ?? <><span>Entreprise</span><strong>{organisation?.nom ?? 'Votre entreprise'}</strong></>}</div>
      <nav className="app-nav" aria-label="Navigation principale">{pages.map((item) => <button key={item.id} type="button" className={page === item.id ? 'app-nav__item app-nav__item--active' : 'app-nav__item'} aria-current={page === item.id ? 'page' : undefined} onClick={() => setPage(item.id)}>{item.label}</button>)}</nav>
      <div className="app-sidebar__bottom"><span>{account.personne.nom}</span><small>{isProvider ? 'Espace prestataire' : 'Espace dirigeant'}</small><button type="button" disabled={logoutBusy} onClick={() => { void requestLogout(); }}>{logoutBusy ? 'Déconnexion…' : 'Se déconnecter'}</button></div>
    </aside>
    <div className="app-main">
      <header className="app-mobile-header"><Brand /><span>{organisation?.nom}</span><button type="button" disabled={logoutBusy} onClick={() => { void requestLogout(); }}>{logoutBusy ? 'En cours…' : 'Déconnexion'}</button></header>
      <nav className="app-mobile-nav" aria-label="Navigation mobile">{pages.map((item) => <button key={item.id} type="button" aria-current={page === item.id ? 'page' : undefined} onClick={() => setPage(item.id)}>{item.label}</button>)}</nav>
      <main className="app-content">
        {logoutError && <p className="form-message form-message--error" role="alert">La déconnexion n'a pas été confirmée. Votre session reste ouverte sur cet appareil. {logoutError} <button type="button" className="ae-lien" onClick={() => { void requestLogout(); }}>Réessayer</button> ou <button type="button" className="ae-lien" onClick={onForget}>Quitter cet appareil</button>. En quittant, l'accès local sera effacé, mais la session en ligne peut rester active.</p>}
        <div className="app-mobile-picker">{organisationPicker}</div>
        <div className="app-content__heading"><div><span className="ae-surtitre">{isProvider ? 'Vue prestataire' : 'Votre console'}</span><h1 className="ae-titre">{titles[page]}</h1></div><span className="app-user">{account.personne.nom}</span></div>
        {isProvider && <p className="provider-note">Vous voyez uniquement les informations nécessaires au suivi de cette entreprise.</p>}
        {page === 'accueil' && organisation && <HomeSummary key={organisation.id} token={account.token} organisationId={organisation.id} />}
        {page === 'historique' && <section className="ae-carte placeholder"><h2 className="ae-titre">Les actions de vos assistants d'IA</h2><p>Retrouvez ici les actions vérifiées et les décisions prises.</p></section>}
        {page === 'equipe' && !isProvider && <section className="ae-carte placeholder"><h2 className="ae-titre">Votre équipe</h2><p>Suivez bientôt l'installation d'Aether et l'information des salariés.</p></section>}
        {page === 'reglages' && !isProvider && <section className="ae-carte placeholder"><h2 className="ae-titre">Vos préférences</h2><p>Choisissez bientôt qui reçoit les demandes et à quel moment.</p></section>}
      </main>
    </div>
  </div>;
}

export default function App() {
  const [view, setView] = useState<View>('chargement');
  const [account, setAccount] = useState<Account | null>(null);
  const [loginMessage, setLoginMessage] = useState('');
  const [sessionError, setSessionError] = useState('');
  const [sessionRetry, setSessionRetry] = useState(0);
  const [pending, setPending] = useState<{ id: string; lieu: string } | null>(null);
  const [waitingError, setWaitingError] = useState('');
  const [signup, setSignup] = useState<PendingSignup | null>(() => readPendingSignup(sessionStorage));

  const finishSession = useCallback(async (session: Session, welcome: boolean) => {
    sessionStorage.setItem(STORAGE_KEY, session.jeton);
    try {
      const me = await api.moi(session.jeton);
      if (!me.organisations.length) throw new Error("Aucune entreprise n'est accessible avec ce compte.");
      setAccount({ ...me, token: session.jeton });
      if (!welcome) { sessionStorage.removeItem(PENDING_SIGNUP_KEY); setSignup(null); }
      setView(welcome ? 'bienvenue' : 'app');
    } catch (cause) {
      if (isAuthError(cause)) {
        sessionStorage.removeItem(STORAGE_KEY);
        setLoginMessage('La session n’a pas pu être ouverte. Réessayez.');
        setView('connexion');
      } else {
        setSessionError(errorText(cause));
        setView('session-indisponible');
      }
    }
  }, []);

  useEffect(() => {
    const savedSignup = readPendingSignup(sessionStorage);
    setSignup(savedSignup);
    const token = sessionStorage.getItem(STORAGE_KEY);
    if (!token) { setView(savedSignup ? 'verification' : 'connexion'); return; }
    let active = true;
    api.moi(token).then((me) => {
      if (!active) return;
      if (!me.organisations.length) throw new Error('Aucune entreprise accessible');
      setAccount({ ...me, token });
      if (savedSignup?.email === me.personne.email) setView('bienvenue');
      else { sessionStorage.removeItem(PENDING_SIGNUP_KEY); setSignup(null); setView('app'); }
    }).catch((cause) => {
      if (!active) return;
      if (isAuthError(cause)) {
        sessionStorage.removeItem(STORAGE_KEY);
        setView(savedSignup ? 'verification' : 'connexion');
      } else {
        setSessionError(errorText(cause));
        setView('session-indisponible');
      }
    });
    return () => { active = false; };
  }, [sessionRetry]);

  useEffect(() => {
    if (!pending) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await api.attendreConnexion(pending.id);
        if (!active) return;
        if (result.etat === 'ouverte') {
          await finishSession(result, false);
          if (active) setPending(null);
        } else if (result.etat === 'refusee' || result.etat === 'expiree') {
          setPending(null);
          setLoginMessage(result.etat === 'refusee' ? 'La connexion a été refusée.' : 'La demande de connexion a expiré. Réessayez.');
          setView('connexion');
        } else timer = setTimeout(poll, 2000);
      } catch (cause) {
        if (active) { setWaitingError(errorText(cause)); timer = setTimeout(poll, 2000); }
      }
    };
    timer = setTimeout(poll, 2000);
    return () => { active = false; clearTimeout(timer); };
  }, [pending, finishSession]);

  async function login(email: string, password: string) {
    setLoginMessage('');
    const result = await api.connecter(email, password);
    if (result.etat === 'ouverte') await finishSession(result, false);
    else { setWaitingError(''); setPending({ id: result.demande_id, lieu: result.lieu }); setView('attente'); }
  }

  async function register(values: Inscription) {
    await api.inscrire(values);
    setSignup(savePendingSignup(sessionStorage, values));
    setView('verification');
  }

  async function verify(code: string) {
    if (!signup) throw new Error('Recommencez votre inscription.');
    const session = await api.verifier(signup.email, code);
    await finishSession(session, true);
  }

  async function logout() {
    await closeSession(sessionStorage, api.deconnecter);
    setAccount(null);
    setSignup(null);
    setView('connexion');
  }

  function forgetLocalSession() {
    forgetSessionOnDevice(sessionStorage);
    setAccount(null);
    setSignup(null);
    setPending(null);
    setLoginMessage("L'accès a été effacé de cet appareil. La session en ligne n'a pas pu être fermée et peut rester active.");
    setView('connexion');
  }

  if (view === 'chargement') return <div className="loading-screen" role="status"><Brand />Ouverture de votre espace…</div>;
  if (view === 'inscription') return <Signup onSignup={register} onLogin={() => setView('connexion')} />;
  if (view === 'verification' && signup) return <Verification email={signup.email} onVerify={verify} onBack={() => setView('connexion')} />;
  if (view === 'attente' && pending) return <Waiting lieu={pending.lieu} error={waitingError} onCancel={() => { setPending(null); setView('connexion'); }} />;
  if (view === 'mot-de-passe') return <Forgot onBack={() => setView('connexion')} />;
  if (view === 'session-indisponible') return <SessionUnavailable error={sessionError} onRetry={() => { setSessionError(''); setView('chargement'); setSessionRetry((value) => value + 1); }} onLogout={logout} onForget={forgetLocalSession} />;
  if (view === 'bienvenue' && account && signup) return <Welcome name={account.personne.nom} organisation={signup.organisation.nom} postes={signup.organisation.postes_prevus} demoOrganisation={account.organisations[0].nom} onContinue={() => { sessionStorage.removeItem(PENDING_SIGNUP_KEY); setSignup(null); setView('app'); }} />;
  if (view === 'app' && account) return <AppShell account={account} onLogout={logout} onForget={forgetLocalSession} />;
  return <Login onLogin={login} message={loginMessage} onSignup={() => setView('inscription')} onForgot={() => setView('mot-de-passe')} onVerify={signup ? () => setView('verification') : undefined} />;
}
