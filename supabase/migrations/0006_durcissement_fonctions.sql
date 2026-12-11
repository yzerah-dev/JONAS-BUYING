-- Durcissement (contrôle de sécurité du 11/12/2026, conseiller Supabase)
-- Toutes les règles d'accès (docs, members, fichiers) sont réservées aux utilisateurs connectés :
-- les fonctions d'aide n'ont pas à être appelables sans connexion.

-- 1. Fonctions SECURITY DEFINER : plus d'appel anonyme via /rest/v1/rpc
revoke execute on function public.can_access_file(text) from anon, public;
revoke execute on function public.can_write_doc(text, text, text) from anon, public;
revoke execute on function public.is_team() from anon, public;
revoke execute on function public.my_forwarder() from anon, public;
revoke execute on function public.my_forwarder_slug() from anon, public;
revoke execute on function public.my_member() from anon, public;
revoke execute on function public.my_role() from anon, public;
revoke execute on function public.my_supplier() from anon, public;

-- 2. Fonction d'activation automatique du RLS : utilisée par le déclencheur, jamais par l'application
revoke execute on function public.rls_auto_enable() from anon, authenticated, public;

-- 3. Chemin de recherche figé pour le déclencheur de mise à jour
alter function public.touch_docs() set search_path = public;
