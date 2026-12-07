import { useState } from 'react';
import { Copy, KeyRound, Plus, RefreshCw, X } from 'lucide-react';
import { canPortalAccess, currentUser, portalUserId, useAuth, useStore } from '../data/store';
import { remoteConfig, remoteEnabled } from '../data/remote';
import type { Supplier, User } from '../data/types';
import { accessMessage, newPassword, suggestLogin, validLogin } from '../lib/portalAccess';
import { fdate } from '../lib/format';
import { toast } from './ui-shared';

const ERR: Record<string, string> = {
  not_configured: 'Création des accès indisponible : fonction « acces-fournisseur » absente du projet Supabase.',
  login_taken: 'Cet identifiant est déjà pris : choisissez-en un autre.',
  forbidden: 'Réservé au Pilote et à la Direction.',
  unknown_supplier: 'Fournisseur absent de la base partagée.',
  bad_login: 'Identifiant invalide.',
};

/** Crée ou réinitialise le compte dans la base partagée ; démo : rien à créer */
async function createRemote(appUserId: string, supplierId: string, login: string, password: string): Promise<string | null> {
  if (!remoteEnabled()) return null;
  try {
    const { supabase } = await import('../data/supabaseSync');
    const token = (await supabase().auth.getSession()).data.session?.access_token;
    if (!token) return 'Session expirée : reconnectez-vous.';
    // Fonction Supabase « acces-fournisseur » : la clé secrète reste chez Supabase
    const r = await fetch(`${remoteConfig.url}/functions/v1/acces-fournisseur`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: remoteConfig.key, Authorization: `Bearer ${token}` },
      body: JSON.stringify({ appUserId, supplierId, login, password }),
    });
    if (r.ok) return null;
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    return ERR[j.error ?? ''] ?? (r.status === 404 ? ERR.not_configured : 'Accès non créé : réessayez.');
  } catch {
    return 'Accès non créé : réessayez.';
  }
}

/**
 * Accès plateforme du fournisseur : JONAS donne directement un identifiant et un mot de passe
 * (le fournisseur n'a rien à créer). Le mot de passe n'est affiché qu'une fois, avec un message prêt à envoyer.
 */
export default function PortalAccess({ supplier }: { supplier: Supplier }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const me = currentUser(state);
  const users = state.users.filter((u) => u.role === 'fournisseur' && u.supplierId === supplier.id);
  const taken = state.users.map((u) => u.login ?? '').filter(Boolean);
  const main = supplier.contacts?.[0] ?? supplier.contact;
  const [form, setForm] = useState<{ userId?: string; name: string; email: string; login: string } | null>(null);
  const [shown, setShown] = useState<{ name: string; login: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!canPortalAccess(me)) return null;

  // Contact déjà connu sans mot de passe : on lui donne l'accès au lieu d'en créer un second
  const open = (pick?: User) => {
    const u = pick ?? users.find((x) => !x.login && x.active);
    setForm({
      userId: u?.id,
      name: u?.name ?? main?.name ?? '',
      email: u?.email ?? main?.email ?? '',
      login: u?.login ?? suggestLogin(supplier.shortName || supplier.name, taken),
    });
  };

  async function give(f: { userId?: string; name: string; email: string; login: string }) {
    const login = f.login.trim().toLowerCase();
    const action = { type: 'setPortalAccess' as const, supplierId: supplier.id, userId: f.userId, name: f.name, email: f.email, login };
    if (!validLogin(login)) return toast('Identifiant : 3 à 40 caractères, minuscules, chiffres, point ou tiret, sans espace');
    if (!auth.allowed(action))
      return toast(taken.includes(login) && !users.some((u) => u.id === f.userId && u.login === login) ? ERR.login_taken : 'Accès non créé : vérifiez le nom et l’identifiant');
    const password = newPassword();
    setBusy(true);
    const err = await createRemote(f.userId ?? portalUserId(state, supplier.id), supplier.id, login, password);
    setBusy(false);
    if (err) return toast(err);
    dispatch(action);
    setForm(null);
    setShown({ name: f.name.trim(), login, password });
    toast(f.userId && users.find((u) => u.id === f.userId)?.login ? 'Nouveau mot de passe créé' : 'Accès plateforme créé');
  }

  const copy = async () => {
    if (!shown) return;
    const text = accessMessage(shown.name, shown.login, shown.password, location.origin);
    try {
      await navigator.clipboard.writeText(text);
      toast('Message copié : collez-le dans votre e-mail ou WeChat');
    } catch {
      toast('Copie impossible : sélectionnez le message à la main');
    }
  };

  return (
    <section className="card pad mt pa-card" aria-label="Accès plateforme">
      <div className="card-title">
        <KeyRound size={18} className="green" /> Accès plateforme
        <div className="grow" />
        {!form && (
          <button type="button" className="btn sm primary" onClick={() => open()}>
            <Plus size={14} /> Créer un accès
          </button>
        )}
      </div>
      <p className="small muted">Vous donnez directement au fournisseur un identifiant et un mot de passe : il n’a rien à créer. Il ne voit que ses produits, proformas et conteneurs.</p>

      {shown && (
        <div className="pa-shown" role="status" aria-label="Accès à transmettre">
          <div className="pa-shown-h">
            <b>À transmettre à {shown.name}</b>
            <button type="button" className="icon-btn" aria-label="Fermer" onClick={() => setShown(null)}>
              <X size={16} />
            </button>
          </div>
          <dl>
            <dt>Adresse</dt>
            <dd>{location.origin}</dd>
            <dt>Identifiant</dt>
            <dd className="mono" data-k="login">
              {shown.login}
            </dd>
            <dt>Mot de passe</dt>
            <dd className="mono" data-k="password">
              {shown.password}
            </dd>
          </dl>
          <button type="button" className="btn sm primary" onClick={copy}>
            <Copy size={14} /> Copier le message (FR · EN · 中文)
          </button>
          <small className="muted">Le mot de passe n’est affiché qu’une fois. Perdu : « Nouveau mot de passe ».{remoteEnabled() ? '' : ' Démo : aucun compte réel n’est créé.'}</small>
        </div>
      )}

      {form && (
        <form
          className="pa-form"
          aria-label="Nouvel accès"
          onSubmit={(e) => {
            e.preventDefault();
            void give(form);
          }}
        >
          <label>
            <span>Nom du contact</span>
            <input className="input" aria-label="Nom du contact" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>
            <span>E-mail (facultatif)</span>
            <input className="input" aria-label="E-mail du contact" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label>
            <span>Identifiant de connexion</span>
            <input
              className="input mono"
              aria-label="Identifiant de connexion"
              required
              value={form.login}
              onChange={(e) => setForm({ ...form, login: e.target.value.toLowerCase().replace(/\s/g, '') })}
            />
          </label>
          <div className="pa-form-btns">
            <button type="button" className="btn sm ghost" onClick={() => setForm(null)}>
              Annuler
            </button>
            <button type="submit" className="btn sm primary" disabled={busy}>
              <KeyRound size={14} /> {busy ? 'Création…' : 'Créer l’identifiant et le mot de passe'}
            </button>
          </div>
        </form>
      )}

      {users.length > 0 && (
        <table className="tbl pa-tbl">
          <thead>
            <tr>
              <th>Contact</th>
              <th>Identifiant</th>
              <th>Accès</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <b>{u.name}</b>
                  {u.email && <div className="small muted">{u.email}</div>}
                </td>
                <td className="mono">{u.login ?? u.email ?? '—'}</td>
                <td>
                  {!u.active ? (
                    <span className="pill grey">Désactivé</span>
                  ) : u.login ? (
                    <span className="pill green">Donné le {fdate(u.accessAt?.slice(0, 10) ?? '')}</span>
                  ) : (
                    <span className="pill grey">Aucun mot de passe donné</span>
                  )}
                </td>
                <td className="right">
                  <button type="button" className="btn sm" disabled={busy} onClick={() => (u.login ? void give({ userId: u.id, name: u.name, email: u.email, login: u.login }) : open(u))}>
                    <RefreshCw size={14} /> {u.login ? 'Nouveau mot de passe' : 'Donner un accès'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
