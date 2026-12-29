-- 0018 · « Marquer livrée » : proforma passée en « Arrivé » à la main, avec la date de livraison
--
-- Le champ « delivered » (date de livraison, qui, quand) d'une proforma ne change que :
--   - avec le droit « Bookings, départ, réception, ETA » (logistics.booking : Logistique, Direction, Pilote), équipe JONAS ;
--   - ou retiré (statut forcé hors « Arrivé ») avec le droit « Signer les proformas ».
-- Posé : date AAAA-MM-JJ qui existe, pas après aujourd'hui (heure de Paris), statut « arrive ».
-- Rejouable. Retour arrière : supabase/rollback/0018_retour_arriere.sql

create or replace function public.docs_pf_delivered_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  d text;
  day date;
begin
  if tg_op <> 'UPDATE' or new.collection <> 'proformas' or public.my_role() is null then
    return new;
  end if;
  if (new.data -> 'delivered') is not distinct from (old.data -> 'delivered') then
    return new;
  end if;
  if jsonb_typeof(coalesce(new.data -> 'delivered', 'null'::jsonb)) = 'null' then
    -- Retirée : statut forcé par la Direction / le Pilote, ou par la Logistique
    if public.is_team() and (public.has_perm('logistics.booking') or public.has_perm('proforma.sign')) then
      return new;
    end if;
    raise exception 'JONAS BUYING : droit « Bookings, départ, réception, ETA » nécessaire pour changer la livraison (%)', new.id;
  end if;
  if not (public.is_team() and public.has_perm('logistics.booking')) then
    raise exception 'JONAS BUYING : droit « Bookings, départ, réception, ETA » nécessaire pour marquer une proforma livrée (%)', new.id;
  end if;
  d := new.data -> 'delivered' ->> 'on';
  begin
    day := to_date(d, 'YYYY-MM-DD');
  exception when others then
    day := null;
  end;
  if d is null or d !~ '^\d{4}-\d{2}-\d{2}$' or day is null or to_char(day, 'YYYY-MM-DD') <> d then
    raise exception 'JONAS BUYING : date de livraison invalide (%)', new.id;
  end if;
  if day > (now() at time zone 'Europe/Paris')::date then
    raise exception 'JONAS BUYING : la date de livraison ne peut pas être dans le futur (%)', new.id;
  end if;
  if new.data ->> 'status' is distinct from 'arrive' then
    raise exception 'JONAS BUYING : une proforma livrée a le statut « Arrivé » (%)', new.id;
  end if;
  return new;
end $$;

revoke execute on function public.docs_pf_delivered_guard() from public, anon, authenticated;

drop trigger if exists docs_pf_delivered_guard on public.docs;
create trigger docs_pf_delivered_guard
  before update on public.docs
  for each row execute function public.docs_pf_delivered_guard();
