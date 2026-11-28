// Contrôle commun des fonctions serveur : jeton Supabase valide ET membre actif de JONAS BUYING (table members).
// Les fonctions payantes (Claude, création d'images) sont réservées à l'équipe JONAS ; certaines restent ouvertes aux
// fournisseurs qui s'en servent dans leur portail (traduction de la discussion, lecture de leur proforma).
// Fichier préfixé « _ » : Vercel ne l'expose pas comme fonction.

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'https://ulwsixiywyikyjanbidk.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? 'sb_publishable_b0v4s7AH4nQ31AmeigQ6hA_NaHA3ZHC';

export type Role = 'pilote' | 'direction' | 'acheteur' | 'designer' | 'validateur' | 'finance' | 'logistique' | 'fournisseur' | 'transitaire';

/** Membre connecté, ou réponse d'erreur à renvoyer (401 sans jeton valide, 403 hors des rôles permis ou compte désactivé) */
export async function membre(request: Request, allowed: 'equipe' | 'equipe+fournisseur'): Promise<{ role: Role; userId: string } | Response> {
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const h = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` };
  const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: h }).catch(() => null);
  const user = u?.ok ? ((await u.json()) as { id?: string }) : null;
  if (!user?.id) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const m = await fetch(`${SUPABASE_URL}/rest/v1/members?select=role,active&user_id=eq.${encodeURIComponent(user.id)}`, { headers: h }).catch(() => null);
  const row = m?.ok ? ((await m.json()) as { role?: Role; active?: boolean }[])[0] : undefined;
  if (!row?.role || row.active === false) return Response.json({ error: 'forbidden' }, { status: 403 });
  if (row.role === 'transitaire' || (row.role === 'fournisseur' && allowed === 'equipe')) return Response.json({ error: 'forbidden' }, { status: 403 });
  return { role: row.role, userId: user.id };
}
