// Fonction serveur Vercel : accès plateforme donné par JONAS à un fournisseur (identifiant + mot de passe).
// Réservée au Pilote et à la Direction (jeton Supabase vérifié, table members). Le compte créé est
// toujours un compte « fournisseur » rattaché à son fournisseur : les règles d'accès (RLS) ne lui
// montrent que ses produits, proformas et conteneurs.
// Clé : SUPABASE_SERVICE_ROLE_KEY (projet Vercel, jamais dans le code). Le mot de passe n'est ni stocké ni journalisé.
import { membre } from './_membre.js';

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'https://ulwsixiywyikyjanbidk.supabase.co';
const LOGIN_DOMAIN = 'portail.jonas-france.com';

export async function POST(request: Request): Promise<Response> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return Response.json({ error: 'not_configured' }, { status: 503 });
  const who = await membre(request, 'equipe');
  if (who instanceof Response) return who;
  if (who.role !== 'pilote' && who.role !== 'direction') return Response.json({ error: 'forbidden' }, { status: 403 });

  const b = (await request.json().catch(() => null)) as { appUserId?: unknown; supplierId?: unknown; login?: unknown; password?: unknown } | null;
  const appUserId = String(b?.appUserId ?? '');
  const supplierId = String(b?.supplierId ?? '');
  const login = String(b?.login ?? '')
    .trim()
    .toLowerCase();
  const password = String(b?.password ?? '');
  if (!/^sup-[\w.-]{1,80}$/.test(appUserId) || !/^[\w.-]{1,80}$/.test(supplierId) || password.length < 10 || password.length > 72) return Response.json({ error: 'bad_request' }, { status: 400 });
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(login) && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(login)) return Response.json({ error: 'bad_login' }, { status: 400 });
  const email = login.includes('@') ? login : `${login}@${LOGIN_DOMAIN}`;
  const h = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

  // Le fournisseur doit exister dans la base partagée
  const sup = await fetch(`${SUPABASE_URL}/rest/v1/docs?select=id&collection=eq.suppliers&id=eq.${encodeURIComponent(supplierId)}`, { headers: h }).catch(() => null);
  if (!sup?.ok || !((await sup.json()) as unknown[]).length) return Response.json({ error: 'unknown_supplier' }, { status: 400 });

  // Compte déjà relié à cet utilisateur : nouveau mot de passe (et nouvel identifiant si changé)
  const m = await fetch(`${SUPABASE_URL}/rest/v1/members?select=user_id,role,supplier_id&app_user_id=eq.${encodeURIComponent(appUserId)}`, { headers: h }).catch(() => null);
  if (!m?.ok) return Response.json({ error: 'failed' }, { status: 502 });
  const row = ((await m.json()) as { user_id: string; role: string; supplier_id: string | null }[])[0];
  if (row && (row.role !== 'fournisseur' || row.supplier_id !== supplierId)) return Response.json({ error: 'forbidden' }, { status: 403 });

  let userId = row?.user_id;
  if (userId) {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, { method: 'PUT', headers: h, body: JSON.stringify({ email, password, email_confirm: true }) }).catch(() => null);
    if (!r?.ok) return Response.json({ error: (await r?.text().catch(() => ''))?.includes('already') ? 'login_taken' : 'failed' }, { status: r?.status === 422 ? 409 : 502 });
  } else {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, { method: 'POST', headers: h, body: JSON.stringify({ email, password, email_confirm: true }) }).catch(() => null);
    if (!r?.ok) {
      const t = (await r?.text().catch(() => '')) ?? '';
      return Response.json({ error: /already|exists|registered/i.test(t) ? 'login_taken' : 'failed' }, { status: /already|exists|registered/i.test(t) ? 409 : 502 });
    }
    userId = ((await r.json()) as { id: string }).id;
  }
  const up = await fetch(`${SUPABASE_URL}/rest/v1/members?on_conflict=user_id`, {
    method: 'POST',
    headers: { ...h, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ user_id: userId, app_user_id: appUserId, role: 'fournisseur', supplier_id: supplierId, forwarder: null, active: true }),
  }).catch(() => null);
  if (!up?.ok) return Response.json({ error: 'failed' }, { status: 502 });
  return Response.json({ ok: true, created: !row });
}
