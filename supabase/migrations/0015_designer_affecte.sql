-- 0015 · Designer d'un pack : seul qui a le droit « Affecter les packs » (pack.assign) le change
--
-- Le designer d'un produit (pack.designer) se change désormais aussi directement dans la liste Développement.
-- La base refuse le changement à tout compte sans ce droit (rôle de base ou accès temporaire, comme has_perm),
-- y compris fournisseur et transitaire. La création d'un produit (designer choisi à la commande, « À attribuer »…)
-- n'est pas concernée : seule la modification d'un produit existant est contrôlée.
--
-- Rejouable. Retour arrière : supabase/rollback/0015_retour_arriere.sql

create or replace function public.docs_designer_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'UPDATE' or new.collection <> 'products' or public.my_role() is null then
    return new;
  end if;
  if (new.data #> '{pack,designer}') is distinct from (old.data #> '{pack,designer}') and not public.has_perm('pack.assign') then
    raise exception 'JONAS BUYING : droit « Affecter les packs » nécessaire pour changer le designer (%)', new.id;
  end if;
  return new;
end $$;

drop trigger if exists docs_designer_guard on public.docs;
create trigger docs_designer_guard
  before update on public.docs
  for each row execute function public.docs_designer_guard();

-- Fonction de déclencheur : jamais appelée directement
revoke execute on function public.docs_designer_guard() from public, anon, authenticated;
