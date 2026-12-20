// Fonction Supabase (Edge) : gestion des comptes depuis Paramètres, par le Pilote et la Direction.
//   · create   : nouvel utilisateur de l'équipe JONAS (e-mail + mot de passe + rôle) ;
//   · password : nouveau mot de passe pour un compte existant (équipe ou fournisseur) ;
//   · active   : activer / désactiver un compte (accès réellement coupé : table members) ;
//   · role     : changer le rôle d'un compte de l'équipe (le rôle qui compte pour les règles d'accès est celui de members).
// Règles : l'appelant est un membre actif Pilote ou Direction ; la Direction ne crée pas de Pilote et ne touche pas
// à un compte Pilote ; personne ne change son propre rôle ni ne se désactive. Clé secrète fournie par Supabase
// (SUPABASE_SERVICE_ROLE_KEY), dans aucun fichier ; le mot de passe n'est ni stocké ni journalisé.

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ORIGINS = ['https://jonas-buying.vercel.app', 'http://localhost:5173', 'http://localhost:4173'];
const TEAM = ['pilote', 'direction', 'acheteur', 'designer', 'validateur', 'finance', 'logistique'];

function cors(req: Request) {
  const o = req.headers.get('origin') ?? '';
  const ok = ORIGINS.includes(o) || /^https:\/\/jonas-buying-[a-z0-9-]+\.vercel\.app$/.test(o);
  return {
    'Access-Control-Allow-Origin': ok ? o : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

Deno.serve(async (req: Request) => {
  const c = cors(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...c, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: c });
  if (req.method !== 'POST') return json({ error: 'bad_request' }, 405);
  if (!KEY) return json({ error: 'not_configured' }, 503);

  // Appelant : connecté, membre actif, Pilote ou Direction
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'unauthorized' }, 401);
  const who = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${token}` } }).catch(() => null);
  const caller = who?.ok ? ((await who.json()) as { id?: string }) : null;
  if (!caller?.id) return json({ error: 'unauthorized' }, 401);
  const h = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
  const me = await fetch(`${URL_}/rest/v1/members?select=role,active,app_user_id&user_id=eq.${caller.id}`, { headers: h }).catch(() => null);
  const mrow = me?.ok ? ((await me.json()) as { role?: string; active?: boolean; app_user_id?: string }[])[0] : undefined;
  if (!mrow || mrow.active === false) return json({ error: 'forbidden' }, 403);
  // Rôle effectif : accès temporaire en cours (fiche utilisateur, jour inclus, heure de Paris), comme has_perm côté base
  const ud = await fetch(`${URL_}/rest/v1/docs?select=data->tempRole&collection=eq.users&id=eq.${encodeURIComponent(mrow.app_user_id ?? '')}`, { headers: h }).catch(() => null);
  const temp = ud?.ok ? ((await ud.json()) as { tempRole?: { role?: string; until?: string } | null }[])[0]?.tempRole : undefined;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  const myRole = mrow.role && TEAM.includes(mrow.role) && temp?.role && TEAM.includes(temp.role) && (temp.until ?? '') >= today ? temp.role : mrow.role;
  if (myRole !== 'pilote' && myRole !== 'direction') return json({ error: 'forbidden' }, 403);
  const pilote = myRole === 'pilote';

  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(b?.action ?? '');
  const appUserId = String(b?.appUserId ?? '');
  if (!/^[\w.-]{1,80}$/.test(appUserId)) return json({ error: 'bad_request' }, 400);
  const taken = (t: string) => /already|exists|registered/i.test(t);

  // Compte visé (sauf création)
  const m = await fetch(`${URL_}/rest/v1/members?select=user_id,role,active&app_user_id=eq.${encodeURIComponent(appUserId)}`, { headers: h }).catch(() => null);
  if (!m?.ok) return json({ error: 'failed' }, 502);
  const target = ((await m.json()) as { user_id: string; role: string; active: boolean }[])[0];
  if (target && target.role === 'pilote' && !pilote) return json({ error: 'forbidden_pilote' }, 403);
  const self = mrow.app_user_id === appUserId;

  if (action === 'create') {
    const email = String(b?.email ?? '')
      .trim()
      .toLowerCase();
    const password = String(b?.password ?? '');
    const role = String(b?.role ?? '');
    if (target) return json({ error: 'exists' }, 409);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || /@jonas\.example$/.test(email)) return json({ error: 'bad_email' }, 400);
    if (password.length < 10 || password.length > 72) return json({ error: 'bad_password' }, 400);
    if (!TEAM.includes(role) || (role === 'pilote' && !pilote)) return json({ error: 'bad_role' }, 400);
    // Fiche déjà dans l'application (compte sans accès) : seulement une fiche de l'équipe, avec le même rôle
    const d = await fetch(`${URL_}/rest/v1/docs?select=data->>role&collection=eq.users&id=eq.${encodeURIComponent(appUserId)}`, { headers: h }).catch(() => null);
    if (!d?.ok) return json({ error: 'failed' }, 502);
    const doc = ((await d.json()) as { role?: string }[])[0];
    if (doc && doc.role !== role) return json({ error: 'bad_role' }, 400);
    const r = await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers: h, body: JSON.stringify({ email, password, email_confirm: true }) }).catch(() => null);
    if (!r?.ok) {
      const t = (await r?.text().catch(() => '')) ?? '';
      return json({ error: taken(t) ? 'email_taken' : 'failed' }, taken(t) ? 409 : 502);
    }
    const userId = ((await r.json()) as { id: string }).id;
    const up = await fetch(`${URL_}/rest/v1/members`, {
      method: 'POST',
      headers: { ...h, Prefer: 'return=minimal' },
      body: JSON.stringify({ user_id: userId, app_user_id: appUserId, role, supplier_id: null, forwarder: null, active: true }),
    }).catch(() => null);
    if (!up?.ok) return json({ error: 'failed' }, 502);
    return json({ ok: true, email });
  }

  if (!target) return json({ error: 'no_account' }, 404);

  if (action === 'password') {
    const password = String(b?.password ?? '');
    if (password.length < 10 || password.length > 72) return json({ error: 'bad_password' }, 400);
    const r = await fetch(`${URL_}/auth/v1/admin/users/${target.user_id}`, { method: 'PUT', headers: h, body: JSON.stringify({ password }) }).catch(() => null);
    if (!r?.ok) return json({ error: 'failed' }, 502);
    // Identifiant réel de connexion (peut différer de l'e-mail affiché dans l'application)
    const u = (await r.json().catch(() => ({}))) as { email?: string };
    return json({ ok: true, email: u.email ?? '' });
  }
  if (action === 'active') {
    if (self) return json({ error: 'self' }, 400);
    const active = b?.active === true;
    const r = await fetch(`${URL_}/rest/v1/members?app_user_id=eq.${encodeURIComponent(appUserId)}`, {
      method: 'PATCH',
      headers: { ...h, Prefer: 'return=minimal' },
      body: JSON.stringify({ active }),
    }).catch(() => null);
    return r?.ok ? json({ ok: true }) : json({ error: 'failed' }, 502);
  }
  if (action === 'role') {
    const role = String(b?.role ?? '');
    if (self) return json({ error: 'self' }, 400);
    if (!TEAM.includes(target.role) || !TEAM.includes(role) || (role === 'pilote' && !pilote)) return json({ error: 'bad_role' }, 400);
    const r = await fetch(`${URL_}/rest/v1/members?app_user_id=eq.${encodeURIComponent(appUserId)}`, {
      method: 'PATCH',
      headers: { ...h, Prefer: 'return=minimal' },
      body: JSON.stringify({ role }),
    }).catch(() => null);
    return r?.ok ? json({ ok: true }) : json({ error: 'failed' }, 502);
  }
  return json({ error: 'bad_request' }, 400);
});
