-- Retour arrière de 0016 : l'intitulé d'une proforma n'est plus contrôlé par la base (contrôle de l'écran seul)
drop trigger if exists docs_pf_title_guard on public.docs;
drop function if exists public.docs_pf_title_guard();
