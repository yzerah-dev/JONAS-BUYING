-- Retour arrière de 0018 : plus de contrôle serveur sur « delivered » (le champ reste dans les données)
drop trigger if exists docs_pf_delivered_guard on public.docs;
drop function if exists public.docs_pf_delivered_guard();
