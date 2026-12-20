// Comptes réels (base partagée) gérés depuis Paramètres par le Pilote et la Direction : fonction Supabase « acces-equipe ».
// Démo (pas de base partagée) : rien à faire, l'application seule est mise à jour.
import { remoteConfig, remoteEnabled } from '../data/remote';

const ERR: Record<string, string> = {
  forbidden: 'Réservé au Pilote et à la Direction.',
  forbidden_pilote: 'Seul le Pilote peut modifier un compte Pilote.',
  email_taken: 'Cet e-mail a déjà un compte.',
  exists: 'Cet utilisateur a déjà un compte.',
  bad_email: 'E-mail invalide (les adresses @jonas.example sont refusées).',
  bad_password: 'Mot de passe trop court (10 caractères minimum).',
  bad_role: 'Rôle non autorisé.',
  no_account: 'Ce compte n’existe pas encore dans la base : créez-le d’abord.',
  self: 'Vous ne pouvez pas modifier votre propre compte ici.',
  not_configured: 'Gestion des comptes pas encore activée sur le serveur.',
};

export type TeamAction =
  | { action: 'create'; appUserId: string; email: string; password: string; role: string }
  | { action: 'password'; appUserId: string; password: string }
  | { action: 'active'; appUserId: string; active: boolean }
  | { action: 'role'; appUserId: string; role: string };

/** null si c'est fait (ou en démo), sinon le message d'erreur à afficher. `out.email` : identifiant réel de connexion renvoyé par le serveur */
export async function teamAccess(body: TeamAction, out?: { email?: string }): Promise<string | null> {
  if (!remoteEnabled()) return null;
  try {
    const { supabase } = await import('../data/supabaseSync');
    const token = (await supabase().auth.getSession()).data.session?.access_token;
    if (!token) return 'Session expirée : reconnectez-vous.';
    const r = await fetch(`${remoteConfig.url}/functions/v1/acces-equipe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: remoteConfig.key, Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const j = (await r.json().catch(() => ({}))) as { error?: string; email?: string };
    if (r.ok) {
      if (out && j.email) out.email = j.email;
      return null;
    }
    return ERR[j.error ?? ''] ?? (r.status === 404 ? ERR.not_configured : 'Opération non faite : réessayez.');
  } catch {
    return 'Opération non faite : réessayez.';
  }
}
