import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { STORAGE_KEY, StoreContext, load, reducer, syncDevStatus, type Action, type State } from './store';
import { processMailEvents } from '../lib/mail/outbox';
import { applyRemoteChange, diffState, docData, fromDocs, remoteEnabled, type Collection, type Doc } from './remote';
import { same, SyncLedger } from './syncMerge';
import { currentMember, lightPolling, loadDocs, pollLight, pushDocs, seesPrices, setLightWrites, subscribeDocs, supabase } from './supabaseSync';
import { toast } from '../components/ui-shared';
import { registerSaves } from '../lib/newVersion';

/** Noms des champs surveillés, pour le message de modification simultanée */
const FIELD_LABEL: Record<string, string> = {
  lines: 'produits, quantités ou prix',
  etd: 'date de départ',
  eta: 'date d’arrivée',
  status: 'statut',
  versions: 'proforma / signature',
  booking: 'booking',
  depositPaid: 'acompte payé',
  balancePaid: 'solde payé',
  depositAmount: 'montant de l’acompte',
  balanceDue: 'échéance du solde',
  changeRequests: 'demandes de modification',
  cancelled: 'annulation',
  currency: 'devise',
  allocations: 'contenu du conteneur',
  etdPlanned: 'départ prévu',
  etdReal: 'départ réel',
  etaPlanned: 'arrivée prévue',
  etaRevised: 'arrivée révisée',
  bookingNo: 'n° de booking',
  number: 'n° de conteneur',
  loading: 'date de chargement',
  type: 'type de conteneur',
};
import { authMessage, cleanAuthUrl, LINK_FAILED, readAuthReturn } from '../lib/authReturn';
import { loginEmail } from '../lib/portalAccess';

// Lu au chargement, avant que le client Supabase n'échange le code et ne nettoie l'adresse
const authReturn = readAuthReturn(typeof location === 'undefined' ? '' : location.href);
/** Demande « mot de passe oublié » faite depuis ce navigateur : au retour du lien, choisir un nouveau mot de passe */
const RESET_KEY = 'jonas-buying-reset';
const resetPending = () => {
  try {
    return !!localStorage.getItem(RESET_KEY);
  } catch {
    return false;
  }
};
const clearReset = () => {
  try {
    localStorage.removeItem(RESET_KEY);
  } catch {
    /* rien */
  }
};

/**
 * Fournit l'état de l'application.
 * Mode démo (par défaut) : sauvegardé dans le navigateur.
 * Mode partagé (Supabase configuré) : comptes réels, base commune, modifications en temps réel.
 */
export function StoreProvider({ children }: { children: ReactNode }) {
  return remoteEnabled() ? <RemoteStoreProvider>{children}</RemoteStoreProvider> : <LocalStoreProvider>{children}</LocalStoreProvider>;
}

function LocalStoreProvider({ children }: { children: ReactNode }) {
  const [state, rawDispatch] = useReducer(reducer, undefined, load);
  // E-mails fournisseurs (démo : préparés, non envoyés) ; pas pour un changement d'utilisateur ou une remise à zéro
  const prev = useRef(state);
  const skip = useRef(false);
  const dispatch = useCallback((a: Action) => {
    if (a.type === 'reset' || a.type === 'login') skip.current = true;
    rawDispatch(a);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* stockage indisponible : l'application reste utilisable */
    }
    if (prev.current !== state && !skip.current) processMailEvents(prev.current, state, { remote: false, log: (m) => rawDispatch({ type: 'logSupplierMail', ...m }) });
    skip.current = false;
    prev.current = state;
  }, [state]);
  return <StoreContext.Provider value={{ state, dispatch }}>{children}</StoreContext.Provider>;
}

// ---------------------------------------------------------------------------
// Mode partagé

type Change = { collection: Collection; id: string; data: unknown | null };
type Internal = Action | { type: '__replace'; state: State } | { type: '__remote'; change: Change; apply: unknown | null };

/** États chargés depuis la base (chargement complet) : à ne pas renvoyer au serveur */
const fromServer = new WeakSet<State>();
/**
 * Changements reçus en temps réel depuis le dernier envoi : appliqués aussi à la base de comparaison, pour n'envoyer
 * que les changements locaux (une action locale traitée dans le même rendu qu'un écho n'est plus perdue).
 */
const remoteLog: { collection: Collection; id: string; data: unknown | null }[] = [];
/** Ce que ce navigateur a envoyé / reçu, document par document : échos ignorés, modifications fusionnées */
const ledger = new SyncLedger();

function remoteReducer(s: State, a: Internal): State {
  if (a.type === '__replace') {
    fromServer.add(a.state);
    return a.state;
  }
  if (a.type === '__remote') {
    // Base de comparaison : la version du serveur ; état local : la version fusionnée avec nos changements
    remoteLog.push(a.change);
    return applyRemoteChange(s, { ...a.change, data: a.apply });
  }
  // En base partagée : pas de remise à zéro ni de changement d'utilisateur (vraie connexion)
  if (a.type === 'reset' || a.type === 'login') return s;
  return reducer(s, a);
}

function RemoteStoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(remoteReducer, undefined, load);
  const [phase, setPhase] = useState<'checking' | 'auth' | 'loading' | 'ready' | 'nomember' | 'error' | 'newpw'>('checking');
  const [error, setError] = useState('');
  const synced = useRef<State | null>(null);
  const latest = useRef(state);
  latest.current = state;
  const queue = useRef<Promise<void>>(Promise.resolve());
  const retry = useRef<{ upserts: (Doc & { prev?: unknown })[]; deletes: { collection: Collection; id: string }[] }>({ upserts: [], deletes: [] });
  // Nouvelle version en ligne : avant de recharger, on attend les enregistrements en cours ; une modification pas encore partie l'empêche
  useEffect(() => registerSaves(() => ({ pending: queue.current, unsent: retry.current.upserts.length + retry.current.deletes.length > 0 })), []);

  // Connexion puis chargement de la base visible par cet utilisateur
  const started = useRef(false);
  const start = async () => {
    // getSession et l'événement SIGNED_IN arrivent tous deux au retour du lien : un seul chargement
    if (started.current) return;
    started.current = true;
    setError('');
    setPhase('loading');
    try {
      const member = await currentMember();
      if (!member) return setPhase('nomember');
      // Équipe sans accès Finance : la base ne lui envoie pas les prix ; elle enregistre par la base « sans prix »
      setLightWrites((await seesPrices()) === false && member.role !== 'fournisseur' && member.role !== 'transitaire');
      const docs = await loadDocs();
      ledger.reset(docs.map((d) => ({ key: `${d.collection}|${d.id}`, data: d.data })));
      const base = load();
      const next = syncDevStatus({ ...fromDocs(docs, base), currentUserId: member.app_user_id });
      synced.current = next;
      dispatch({ type: '__replace', state: next });
      setPhase('ready');
    } catch (e) {
      started.current = false; // nouvelle tentative possible
      setError((e as Error).message);
      setPhase('error');
    }
  };
  useEffect(() => {
    // getSession attend la fin de l'échange du code (?code=…) par le client
    supabase()
      .auth.getSession()
      .then(({ data }) => {
        if (authReturn.hadCode || authReturn.error) history.replaceState(history.state, '', cleanAuthUrl(location.href));
        if (data.session && authReturn.hadCode && resetPending()) return setPhase('newpw');
        if (data.session) return start();
        if (authReturn.hadCode || authReturn.error) setError(LINK_FAILED);
        setPhase('auth');
      });
    const { data: sub } = supabase().auth.onAuthStateChange((ev) => {
      if (ev === 'PASSWORD_RECOVERY' || (ev === 'SIGNED_IN' && authReturn.hadCode && resetPending())) return setPhase('newpw');
      if (ev === 'SIGNED_IN') start();
      if (ev === 'SIGNED_OUT') {
        started.current = false;
        setPhase('auth');
      }
    });
    return () => sub.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Temps réel : modifications des autres utilisateurs
  useEffect(() => {
    if (phase !== 'ready') return;
    return subscribeDocs((change) => {
      // Écho d'un de nos envois déjà dépassé : ignoré ; sinon fusion avec nos changements pas encore envoyés
      const r = ledger.received(`${change.collection}|${change.id}`, change.data, docData(latest.current, change.collection, change.id));
      if (r) dispatch({ type: '__remote', change, apply: r.apply as unknown | null });
    });
  }, [phase]);

  // Documents reçus sans prix : le temps réel ne les envoie pas (sauf suppressions) — relevés toutes les 30 s et au retour sur l'onglet
  useEffect(() => {
    if (phase !== 'ready' || !lightPolling()) return;
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        for (const change of await pollLight()) {
          const local = docData(latest.current, change.collection, change.id);
          if (same(local, change.data)) continue;
          const r = ledger.received(`${change.collection}|${change.id}`, change.data, local);
          if (r) dispatch({ type: '__remote', change, apply: r.apply as unknown | null });
        }
      } catch {
        /* coupure passagère : prochaine relève */
      } finally {
        busy = false;
      }
    };
    const t = setInterval(tick, 30_000);
    const onFocus = () => void tick();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [phase]);

  // Après chaque action locale : on envoie seulement ce qui a changé, dans l'ordre
  useEffect(() => {
    if (phase !== 'ready' || !synced.current) return;
    if (fromServer.has(state)) {
      synced.current = state;
      remoteLog.length = 0;
      return;
    }
    let base = synced.current;
    for (const c of remoteLog.splice(0)) base = applyRemoteChange(base, c);
    const diff = diffState(base, state);
    // Version commune de chaque document modifié : sert à fusionner avec la version en base à l'envoi
    const withPrev = diff.upserts.map((u) => ({ ...u, prev: docData(base, u.collection, u.id) }));
    if (diff.upserts.length || diff.deletes.length) processMailEvents(base, state, { remote: true, log: (m) => dispatch({ type: 'logSupplierMail', ...m }) });
    synced.current = state;
    // Envois en échec pour une raison passagère (réseau) : renvoyés avec le prochain changement
    const upserts = [...retry.current.upserts.filter((r) => !diff.upserts.some((u) => u.collection === r.collection && u.id === r.id)), ...withPrev];
    const deletes = [...retry.current.deletes, ...diff.deletes];
    retry.current = { upserts: [], deletes: [] };
    if (!upserts.length && !deletes.length) return;
    queue.current = queue.current
      .then(() =>
        pushDocs(
          upserts,
          deletes,
          (key, sent, local) => ledger.sent(key, sent, local),
          // Deux personnes sur la même commande : la seconde est prévenue, sa modification des champs engageants n'est pas gardée
          (c) =>
            toast(
              `${c.id} a été modifiée en même temps par quelqu’un d’autre : votre changement (${c.fields.map((f) => FIELD_LABEL[f] ?? f).join(', ')}) n’a pas été enregistré. La version enregistrée est affichée, vérifiez puis recommencez si besoin.`,
            ),
        ),
      )
      .catch((e) => {
        const err = e as { message?: string; code?: string };
        // Refus de la base (droits, garde-fou) : définitif ; coupure réseau : on garde pour un nouvel essai
        if (!err.code) retry.current = { upserts: [...retry.current.upserts, ...upserts], deletes: [...retry.current.deletes, ...deletes] };
        setError(`Enregistrement refusé : ${err.message ?? 'erreur'}`);
      });
  }, [state, phase]);

  if (phase === 'newpw')
    return (
      <NewPasswordScreen
        onDone={() => {
          clearReset();
          start();
        }}
      />
    );
  if (phase !== 'ready') return <AuthScreen phase={phase} error={error} />;
  return (
    <StoreContext.Provider value={{ state, dispatch: dispatch as (a: Action) => void }}>
      {error && (
        <div className="sync-error" role="alert">
          {error} <button onClick={() => setError('')}>×</button>
        </div>
      )}
      {children}
    </StoreContext.Provider>
  );
}

/** Écran de connexion (e-mail + mot de passe, ou lien de connexion par e-mail) */
function AuthScreen({ phase, error }: { phase: string; error: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    // Identifiant donné par JONAS (sans « @ ») : connexion par mot de passe seulement
    if (!email.includes('@') && !password) return setMsg('Saisissez le mot de passe donné par JONAS.');
    const { error: err } = password
      ? await supabase().auth.signInWithPassword({ email: loginEmail(email), password })
      : await supabase().auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + '/' } });
    setMsg(err ? authMessage(err, !!password) : password ? '' : 'Lien de connexion envoyé : ouvrez votre e-mail, dans ce même navigateur.');
  };
  /** Mot de passe oublié : e-mail avec un lien pour en choisir un nouveau */
  const forgot = async () => {
    setMsg('');
    if (email.trim() && !email.includes('@')) return setMsg('Identifiant donné par JONAS : demandez un nouveau mot de passe à votre contact JONAS.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setMsg('Saisissez d’abord votre e-mail, puis cliquez sur « Mot de passe oublié ? ».');
    try {
      localStorage.setItem(RESET_KEY, email);
    } catch {
      /* le lien connectera quand même ; le mot de passe pourra être choisi depuis le menu */
    }
    const { error: err } = await supabase().auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/' });
    setMsg(err ? authMessage(err, false) : 'E-mail envoyé : ouvrez le lien dans ce même navigateur pour choisir un nouveau mot de passe.');
  };
  return (
    <div className="auth-screen">
      <form className="card pad auth-card" onSubmit={signIn}>
        <div className="logo">
          <span className="logo-mark">J</span> JONAS BUYING
        </div>
        {phase === 'checking' || phase === 'loading' ? (
          <p className="muted">Chargement…</p>
        ) : phase === 'nomember' ? (
          <>
            <p>Ce compte n’est rattaché à aucun utilisateur JONAS BUYING. Demandez l’accès au Pilote.</p>
            <button type="button" className="btn" onClick={() => supabase().auth.signOut()}>
              Se déconnecter
            </button>
          </>
        ) : (
          <>
            {phase === 'error' && <p className="red small">Base inaccessible : {error}</p>}
            {phase === 'auth' && error && !msg && <p className="red small">{error}</p>}
            <label htmlFor="auth-email">
              E-mail ou identifiant
              <input id="auth-email" className="input" type="text" required autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label htmlFor="auth-pw">
              Mot de passe <span className="muted small">(vide : lien de connexion par e-mail)</span>
              <input id="auth-pw" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <button type="submit" className="btn primary">
              Se connecter
            </button>
            <button type="button" className="btn ghost sm auth-forgot" onClick={forgot}>
              Mot de passe oublié ?
            </button>
            {msg && <p className="small">{msg}</p>}
          </>
        )}
      </form>
    </div>
  );
}

/** Retour du lien « mot de passe oublié » : choisir le nouveau mot de passe avant d'entrer */
function NewPasswordScreen({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) return setMsg('8 caractères minimum.');
    if (pw !== pw2) return setMsg('Les deux mots de passe ne sont pas identiques.');
    setBusy(true);
    const { error } = await supabase().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg(`Mot de passe non enregistré : ${error.message}`);
    onDone();
  };
  return (
    <div className="auth-screen">
      <form className="card pad auth-card" onSubmit={submit} aria-label="Nouveau mot de passe">
        <div className="logo">
          <span className="logo-mark">J</span> JONAS BUYING
        </div>
        <p className="bold">Choisissez votre nouveau mot de passe</p>
        <label htmlFor="np-pw1">
          Nouveau mot de passe <span className="muted small">(8 caractères minimum)</span>
          <input id="np-pw1" className="input" type="password" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)} />
        </label>
        <label htmlFor="np-pw2">
          Confirmer le mot de passe
          <input id="np-pw2" className="input" type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} />
        </label>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer et entrer
        </button>
        {msg && <p className="red small">{msg}</p>}
      </form>
    </div>
  );
}
