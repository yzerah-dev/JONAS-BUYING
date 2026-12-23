-- 0016 · Intitulé d'une proforma : seul qui a le droit « Modifier les proformas » (proforma.edit : acheteur, pilote) le change
--
-- L'intitulé (title) se modifie depuis la fiche de la proforma, et « Valider la création auto » retire la mention
-- « · création auto – à valider » en notant qui et quand (autoValidated). La base refuse ces deux changements à tout
-- compte sans ce droit (rôle de base, accès temporaire ou droit donné en plus, comme has_perm), fournisseur et
-- transitaire compris. La création d'une proforma (intitulé choisi à la création) n'est pas concernée.
--
-- Rejouable. Retour arrière : supabase/rollback/0016_retour_arriere.sql

create or replace function public.docs_pf_title_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'UPDATE' or new.collection <> 'proformas' or public.my_role() is null then
    return new;
  end if;
  if ((new.data -> 'title') is distinct from (old.data -> 'title') or (new.data -> 'autoValidated') is distinct from (old.data -> 'autoValidated'))
     and not public.has_perm('proforma.edit') then
    raise exception 'JONAS BUYING : droit « Modifier les proformas » nécessaire pour changer l''intitulé (%)', new.id;
  end if;
  return new;
end $$;

drop trigger if exists docs_pf_title_guard on public.docs;
create trigger docs_pf_title_guard
  before update on public.docs
  for each row execute function public.docs_pf_title_guard();

-- Fonction de déclencheur : jamais appelée directement
revoke execute on function public.docs_pf_title_guard() from public, anon, authenticated;
