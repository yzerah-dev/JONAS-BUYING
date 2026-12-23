-- 0017 · « Valider les créations auto » : droit précis, sans le droit « Modifier les proformas »
--
-- Le droit « proforma.autovalidate » (donné en plus à une personne, ex. la Logistique) permet seulement de valider une
-- proforma créée automatiquement : retirer la mention « · création auto – à valider » de l'intitulé, rien d'autre dans
-- l'intitulé, et noter qui / quand (autoValidated), une seule fois. Tout autre changement d'intitulé reste réservé à
-- « Modifier les proformas » (acheteur, pilote), comme en 0016. Ces deux droits ne valent que pour l'équipe JONAS.
--
-- Rejouable. Retour arrière : supabase/rollback/0017_retour_arriere.sql (revient à la règle 0016)

create or replace function public.docs_pf_title_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  mark constant text := '\s*·?\s*création auto\s*[–-]\s*à valider\s*$';
begin
  if tg_op <> 'UPDATE' or new.collection <> 'proformas' or public.my_role() is null then
    return new;
  end if;
  if (new.data -> 'title') is not distinct from (old.data -> 'title') and (new.data -> 'autoValidated') is not distinct from (old.data -> 'autoValidated') then
    return new;
  end if;
  -- Équipe JONAS seulement (un droit inscrit sur un compte fournisseur ou transitaire ne compte pas)
  if public.is_team() and public.has_perm('proforma.edit') then
    return new;
  end if;
  -- Validation d'une création auto, et rien de plus
  if public.is_team() and public.has_perm('proforma.autovalidate')
     and coalesce(old.data ->> 'title', '') ~* mark
     and coalesce(new.data ->> 'title', '') = regexp_replace(regexp_replace(old.data ->> 'title', mark, '', 'i'), '^\s+|\s+$', '', 'g')
     and jsonb_typeof(new.data -> 'autoValidated') = 'object'
     and (old.data -> 'autoValidated') is null then
    return new;
  end if;
  raise exception 'JONAS BUYING : droit « Modifier les proformas » nécessaire pour changer l''intitulé (%)', new.id;
end $$;

drop trigger if exists docs_pf_title_guard on public.docs;
create trigger docs_pf_title_guard
  before update on public.docs
  for each row execute function public.docs_pf_title_guard();

revoke execute on function public.docs_pf_title_guard() from public, anon, authenticated;
