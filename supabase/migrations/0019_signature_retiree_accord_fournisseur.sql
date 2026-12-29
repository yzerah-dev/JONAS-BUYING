-- 0019 · Signature retirée et accord du fournisseur reçu hors portail
--
-- 1. Retirer la signature d'une proforma (version « signee » qui redevient « a_signer », ou qui disparaît) :
--    droit « Signer les proformas » (Direction, Pilote) et motif d'au moins 5 caractères (versions[].unsigned.reason).
--    Les passages normaux d'une version signée (« annulee » / « remplacee » par une nouvelle version signée) ne sont pas concernés.
-- 2. Avenant de JONAS (changeRequests[].side = 'jonas') accepté ou refusé par l'équipe JONAS : seulement pour le fournisseur,
--    avec le droit « Signer les proformas » et la façon dont son accord a été reçu (forSupplier, 3 caractères minimum).
--    Exception : avenants en attente clos dans l'écriture qui retire la signature (sans objet).
-- Équipe JONAS seulement (fournisseurs : garde-fou 0008 ; clé de service : non concernée). Rejouable.
-- Retour arrière : supabase/rollback/0019_retour_arriere.sql

create or replace function public.docs_pf_unsign_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  unsigning boolean := false;
  ov jsonb;
  nv jsonb;
begin
  if tg_op <> 'UPDATE' or new.collection <> 'proformas' or public.my_role() is null or not public.is_team() then
    return new;
  end if;

  for ov in select x from jsonb_array_elements(case when jsonb_typeof(old.data -> 'versions') = 'array' then old.data -> 'versions' else '[]'::jsonb end) x
            where x ->> 'status' = 'signee' loop
    select x into nv from jsonb_array_elements(case when jsonb_typeof(new.data -> 'versions') = 'array' then new.data -> 'versions' else '[]'::jsonb end) x
      where x ->> 'version' = ov ->> 'version' limit 1;
    if nv is not null and nv ->> 'status' in ('signee', 'annulee', 'remplacee') then
      continue;
    end if;
    if not public.has_perm('proforma.sign') then
      raise exception 'JONAS BUYING : droit « Signer les proformas » nécessaire pour retirer une signature (%)', new.id;
    end if;
    if nv is null or length(trim(coalesce(nv -> 'unsigned' ->> 'reason', ''))) < 5 then
      raise exception 'JONAS BUYING : signature retirée sans motif (5 caractères minimum) (%)', new.id;
    end if;
    unsigning := true;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(new.data -> 'changeRequests') = 'array' then new.data -> 'changeRequests' else '[]'::jsonb end) r
    join jsonb_array_elements(case when jsonb_typeof(old.data -> 'changeRequests') = 'array' then old.data -> 'changeRequests' else '[]'::jsonb end) o
      on o ->> 'id' = r ->> 'id'
    where o ->> 'status' = 'pending' and r ->> 'status' in ('accepted', 'refused') and o ->> 'side' = 'jonas'
      and not (unsigning and r ->> 'status' = 'refused')
      and (not public.has_perm('proforma.sign') or length(trim(coalesce(r ->> 'forSupplier', ''))) < 3)
  ) then
    raise exception 'JONAS BUYING : un avenant de JONAS est décidé par le fournisseur ; pour lui, seulement avec le droit « Signer les proformas » et la façon dont son accord a été reçu (%)', new.id;
  end if;
  return new;
end $$;

revoke execute on function public.docs_pf_unsign_guard() from public, anon, authenticated;

drop trigger if exists docs_pf_unsign_guard on public.docs;
create trigger docs_pf_unsign_guard
  before update on public.docs
  for each row execute function public.docs_pf_unsign_guard();
