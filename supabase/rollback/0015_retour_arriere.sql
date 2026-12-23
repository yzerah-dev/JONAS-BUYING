-- Retour arrière de 0015 : le changement de designer n'est plus contrôlé par la base (contrôle de l'écran seul)
drop trigger if exists docs_designer_guard on public.docs;
drop function if exists public.docs_designer_guard();
