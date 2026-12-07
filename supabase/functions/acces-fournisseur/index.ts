// Fonction Supabase (Edge) : accès plateforme donné par JONAS à un fournisseur (identifiant + mot de passe).
// Réservée au Pilote et à la Direction (jeton de l'utilisateur vérifié, table members). Le compte créé est
// toujours un compte « fournisseur » rattaché à son fournisseur : les règles d'accès (RLS) ne lui montrent
// que ses produits, proformas et conteneurs. La clé secrète est fournie par Supabase à la fonction
// (SUPABASE_SERVICE_ROLE_KEY) : elle n'est dans aucun fichier. Le mot de passe n'est ni stocké ni journalisé.

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const LOGIN_DOMAIN = 'portail.jonas-france.com';
const ORIGINS = ['https://jonas-buying.vercel.app', 'http://localhost:5173', 'http://localhost:4173'];

function cors(req: Request) {
  const o = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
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
  const me = await fetch(`${URL_}/rest/v1/members?select=role,active&user_id=eq.${caller.id}`, { headers: h }).catch(() => null);
  const mrow = me?.ok ? ((await me.json()) as { role?: string; active?: boolean }[])[0] : undefined;
  if (!mrow || mrow.active === false || (mrow.role !== 'pilote' && mrow.role !== 'direction')) return json({ error: 'forbidden' }, 403);

  const b = (await req.json().catch(() => null)) as { appUserId?: unknown; supplierId?: unknown; login?: unknown; password?: unknown } | null;
  const appUserId = String(b?.appUserId ?? '');
  const supplierId = String(b?.supplierId ?? '');
  const login = String(b?.login ?? '').trim().toLowerCase();
  const password = String(b?.password ?? '');
  if (!/^sup-[\w.-]{1,80}$/.test(appUserId) || !/^[\w.-]{1,80}$/.test(supplierId) || password.length < 10 || password.length > 72) return json({ error: 'bad_request' }, 400);
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(login) && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(login)) return json({ error: 'bad_login' }, 400);
  const email = login.includes('@') ? login : `${login}@${LOGIN_DOMAIN}`;

  // Le fournisseur doit exister dans la base partagée
  const sup = await fetch(`${URL_}/rest/v1/docs?select=id&collection=eq.suppliers&id=eq.${encodeURIComponent(supplierId)}`, { headers: h }).catch(() => null);
  if (!sup?.ok || !((await sup.json()) as unknown[]).length) return json({ error: 'unknown_supplier' }, 400);

  // Compte déjà relié à cet utilisateur : nouveau mot de passe (et nouvel identifiant si changé)
  const m = await fetch(`${URL_}/rest/v1/members?select=user_id,role,supplier_id&app_user_id=eq.${encodeURIComponent(appUserId)}`, { headers: h }).catch(() => null);
  if (!m?.ok) return json({ error: 'failed' }, 502);
  const row = ((await m.json()) as { user_id: string; role: string; supplier_id: string | null }[])[0];
  if (row && (row.role !== 'fournisseur' || row.supplier_id !== supplierId)) return json({ error: 'forbidden' }, 403);

  let userId = row?.user_id;
  const taken = (t: string) => /already|exists|registered/i.test(t);
  if (userId) {
    const r = await fetch(`${URL_}/auth/v1/admin/users/${userId}`, { method: 'PUT', headers: h, body: JSON.stringify({ email, password, email_confirm: true }) }).catch(() => null);
    if (!r?.ok) {
      const t = (await r?.text().catch(() => '')) ?? '';
      return json({ error: taken(t) ? 'login_taken' : 'failed' }, taken(t) ? 409 : 502);
    }
  } else {
    const r = await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers: h, body: JSON.stringify({ email, password, email_confirm: true }) }).catch(() => null);
    if (!r?.ok) {
      const t = (await r?.text().catch(() => '')) ?? '';
      return json({ error: taken(t) ? 'login_taken' : 'failed' }, taken(t) ? 409 : 502);
    }
    userId = ((await r.json()) as { id: string }).id;
  }
  const up = await fetch(`${URL_}/rest/v1/members?on_conflict=user_id`, {
    method: 'POST',
    headers: { ...h, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ user_id: userId, app_user_id: appUserId, role: 'fournisseur', supplier_id: supplierId, forwarder: null, active: true }),
  }).catch(() => null);
  if (!up?.ok) return json({ error: 'failed' }, 502);
  return json({ ok: true, created: !row });
});
