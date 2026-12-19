-- JONAS BUYING · retour arrière de 0009 (à n'exécuter qu'en cas de problème, AVEC la version précédente de l'application)
-- Remet les champs réservés dans les documents produits / conteneurs, supprime la collection « private »
-- et retire les deux déclencheurs de 0009.

drop trigger if exists docs_private_split on public.docs;
drop trigger if exists docs_rights_guard on public.docs;

update public.docs d
set data = d.data || p.data
from public.docs p
where p.collection = 'private' and p.id = d.collection || ':' || d.id and d.collection in ('products', 'containers');

delete from public.docs where collection = 'private';
alter table public.docs drop constraint if exists docs_collection_check;
alter table public.docs add constraint docs_collection_check
  check (collection in ('suppliers','brands','products','proformas','containers','users','journal','settings'));

drop function if exists public.docs_private_split();
drop function if exists public.docs_rights_guard();
drop function if exists public.private_keys(text);
drop function if exists public.has_perm(text);
