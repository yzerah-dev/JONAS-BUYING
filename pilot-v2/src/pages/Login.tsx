/**
 * Connexion : Google Workspace (si configuré), e-mail + mot de passe + code à 6 chiffres (partenaires),
 * et, hors production uniquement, choix d'un profil de démonstration.
 */
import { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { api, ApiError, setBearer } from '../api';
import { useAuth } from '../auth';
import { Avatar, Field } from '../ui';

type DemoUser = { id: string; display_name: string; title: string | null; org_name: string; roles: string[]; roleLabels: string[]; avatar_color: string | null };
const EXTERNAL = ['fournisseur', 'usine', 'agent_sourcing', 'transitaire', 'laboratoire', 'inspecteur', 'prestataire'];

export function LoginPage() {
  const { config, loginDemo, refresh } = useAuth();
  const [demo, setDemo] = useState<DemoUser[] | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (config?.demo) api.get<DemoUser[]>('/auth/demo-users').then(setDemo).catch(() => setDemo([]));
  }, [config?.demo]);

  const wrap = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Connexion impossible.');
    } finally {
      setBusy(false);
    }
  };
  const submitPassword = () =>
    wrap(async () => {
      const r = await api.post<{ mfaRequired: boolean; challenge: string }>('/auth/password', { email, password });
      setChallenge(r.challenge);
    });
  const submitCode = () =>
    wrap(async () => {
      const r = await api.post<{ token: string }>('/auth/totp', { challenge, code });
      if (__PILOT_PREVIEW__) setBearer(r.token);
      await refresh();
    });

  const internal = demo?.filter((u) => !u.roles.some((r) => EXTERNAL.includes(r))) ?? [];
  const external = demo?.filter((u) => u.roles.some((r) => EXTERNAL.includes(r))) ?? [];

  return (
    <div className="login-wrap">
      <aside className="login-side">
        <div className="row" style={{ gap: 12 }}>
          <div className="brand-mark" style={{ width: 44, height: 44, fontSize: 17, fontWeight: 700 }}>JP</div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 700 }}>Jonas Pilot</div>
            <div style={{ color: '#aab2d4' }}>V2 Beta · achats, produits, fournisseurs</div>
          </div>
        </div>
        <h1 style={{ fontSize: 30, maxWidth: 460, lineHeight: 1.2 }}>Une seule fiche par produit, un seul fil par commande, chacun voit ce qui le concerne.</h1>
        <ul className="col" style={{ color: '#c9cfe4', paddingLeft: 18, gap: 6 }}>
          <li>Catalogue rangé dans la classification Jonas (1 124 nœuds V1, inchangés)</li>
          <li>BAT, documents et photos rattachés au bon article</li>
          <li>Fournisseurs et transitaires sur leur propre portail, en français, anglais ou chinois</li>
          <li>Prix et marges visibles uniquement par les personnes autorisées</li>
        </ul>
      </aside>
      <main className="login-main">
        <div>
          <h1>Connexion</h1>
          <p className="muted" style={{ marginTop: 6 }}>
            {config?.env === 'prod' ? 'Espace sécurisé Jonas France.' : `Environnement : ${__PILOT_PREVIEW__ ? 'aperçu dans le navigateur (données fictives)' : config?.env ?? 'inconnu'}`}
          </p>
        </div>
        {error && (
          <div className="alert red" role="alert">
            {error}
          </div>
        )}

        {config?.google && (
          <a className="btn primary" href="/api/auth/google/start" style={{ alignSelf: 'flex-start' }}>
            <ShieldCheck size={16} /> Se connecter avec Google Workspace
          </a>
        )}

        {!__PILOT_PREVIEW__ && (
          <div className="card">
            <div className="card-head">
              <KeyRound size={16} />
              <h2>{challenge ? 'Code de vérification' : 'Partenaires : e-mail et mot de passe'}</h2>
            </div>
            <form
              className="card-body col"
              onSubmit={(e) => {
                e.preventDefault();
                challenge ? submitCode() : submitPassword();
              }}
            >
              {!challenge ? (
                <>
                  <Field label="E-mail">
                    <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
                  </Field>
                  <Field label="Mot de passe">
                    <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                  </Field>
                </>
              ) : (
                <Field label="Code à 6 chiffres de votre application d’authentification">
                  <input className="input" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus required />
                </Field>
              )}
              <button className="btn primary" disabled={busy} style={{ alignSelf: 'flex-start' }}>
                {challenge ? 'Valider le code' : 'Continuer'}
              </button>
            </form>
          </div>
        )}

        {config?.demo && (
          <div className="col" style={{ gap: 14 }}>
            <div>
              <h2>Choisir un profil de démonstration</h2>
              <p className="muted small" style={{ marginTop: 4 }}>
                Profils fictifs (« démo ») : chacun ne voit que ce que son rôle autorise. Ce choix n’existe jamais en production.
              </p>
            </div>
            {!demo ? (
              <div className="muted">Chargement des profils…</div>
            ) : (
              <>
                <h3 className="muted">Équipes Jonas</h3>
                <div className="profile-grid">
                  {internal.map((u) => (
                    <ProfileButton key={u.id} u={u} busy={busy} onPick={() => wrap(() => loginDemo(u.id))} />
                  ))}
                </div>
                <h3 className="muted">Partenaires externes</h3>
                <div className="profile-grid">
                  {external.map((u) => (
                    <ProfileButton key={u.id} u={u} busy={busy} onPick={() => wrap(() => loginDemo(u.id))} />
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function ProfileButton({ u, onPick, busy }: { u: DemoUser; onPick: () => void; busy: boolean }) {
  return (
    <button className="profile" onClick={onPick} disabled={busy} data-testid={`profil-${u.roles[0]}`}>
      <Avatar name={u.display_name} color={u.avatar_color} />
      <div className="col" style={{ gap: 0, minWidth: 0 }}>
        <span className="strong ellipsis">{u.display_name}</span>
        <span className="muted small ellipsis">{u.roleLabels.join(', ')}</span>
        <span className="muted ellipsis" style={{ fontSize: 11.5 }}>{u.title ?? u.org_name}</span>
      </div>
    </button>
  );
}
